"""
Transactional Service Layer for Smart Lab Resource Management System.

Enforces cross-table invariants, inventory allocation bounds, tracking mode rules,
and state transitions using atomic database transactions and row-level locking.
"""

from decimal import Decimal
from datetime import timedelta
from django.core.exceptions import ValidationError
from django.db import models, transaction
from django.db.models import F, Q, Sum
from django.utils import timezone

from .models import (
    AuditLog,
    BorrowRequest,
    BulkReservation,
    Component,
    DamageReport,
    EquipmentReservation,
    EquipmentUnit,
    Fine,
    Inspection,
    InventoryTransaction,
    LabStock,
    Loan,
    LoanEquipment,
    LoanItem,
    RequestItem,
    WaitlistEntry,
)


def calculate_bulk_availability(lab_stock: LabStock) -> int:
    """
    Computes real-time available stock quantity for a bulk component at a lab.
    Formula: total_quantity - unavailable_quantity - sum(active_reservations) - sum(active_outstanding_loans)
    Must be called inside transaction with select_for_update() on lab_stock.
    """
    active_reservations_qty = (
        BulkReservation.objects.filter(lab_stock=lab_stock, status=BulkReservation.Status.ACTIVE)
        .aggregate(sum_qty=Sum("quantity"))["sum_qty"]
        or 0
    )

    active_loans_qty = (
        LoanItem.objects.filter(
            request_item__borrow_request__lab=lab_stock.lab,
            request_item__component=lab_stock.component,
            return_status__in=[
                LoanItem.ReturnStatus.NOT_RETURNED,
                LoanItem.ReturnStatus.PARTIALLY_RETURNED,
            ],
        ).aggregate(
            sum_outstanding=Sum(
                F("quantity_issued") - F("quantity_returned") - F("quantity_lost")
            )
        )["sum_outstanding"]
        or 0
    )

    available = lab_stock.total_quantity - lab_stock.unavailable_quantity - active_reservations_qty - active_loans_qty
    return max(0, available)


@transaction.atomic
def reserve_bulk_stock(request_item: RequestItem, created_by, duration_days: int = 2) -> BulkReservation:
    """
    Reserves bulk stock for an approved RequestItem.
    Enforces:
    1. Component tracking mode must be BULK.
    2. RequestItem component matches LabStock component.
    3. Available stock >= requested quantity.
    """
    component = request_item.component
    if component.tracking_mode != Component.TrackingMode.BULK:
        raise ValidationError(f"Component '{component.name}' is individually tracked; use equipment unit reservations.")

    lab = request_item.borrow_request.lab
    lab_stock = LabStock.objects.select_for_update().get(lab=lab, component=component)

    available_qty = calculate_bulk_availability(lab_stock)
    required_qty = request_item.approved_quantity or request_item.requested_quantity

    if available_qty < required_qty:
        raise ValidationError(
            f"Insufficient available bulk stock for '{component.name}'. "
            f"Required: {required_qty}, Available: {available_qty}."
        )

    expires_at = timezone.now() + timedelta(days=duration_days)

    reservation, created = BulkReservation.objects.update_or_create(
        request_item=request_item,
        status=BulkReservation.Status.ACTIVE,
        defaults={
            "lab_stock": lab_stock,
            "quantity": required_qty,
            "created_by": created_by,
            "expires_at": expires_at,
        },
    )
    return reservation


@transaction.atomic
def reserve_equipment_units(request_item: RequestItem, units: list, created_by, duration_days: int = 2) -> list:
    """
    Reserves specific physical equipment units for an approved RequestItem.
    Enforces:
    1. Component tracking mode must be INDIVIDUAL.
    2. Units belong to the same lab and component as the request item.
    3. Units are currently AVAILABLE with no active reservations.
    4. Exactly the required quantity of unique units is provided.
    """
    component = request_item.component
    if component.tracking_mode != Component.TrackingMode.INDIVIDUAL:
        raise ValidationError(f"Component '{component.name}' is bulk-tracked; use bulk stock reservations.")

    lab = request_item.borrow_request.lab
    required_qty = request_item.approved_quantity or request_item.requested_quantity

    unit_pks = [u.pk for u in units]
    if len(unit_pks) != len(set(unit_pks)):
        raise ValidationError("Duplicate equipment units provided for reservation.")

    if len(units) != required_qty:
        raise ValidationError(
            f"Expected {required_qty} units for reservation of '{component.name}', provided {len(units)}."
        )

    reservations = []
    expires_at = timezone.now() + timedelta(days=duration_days)

    for unit in units:
        locked_unit = EquipmentUnit.objects.select_for_update().get(pk=unit.pk)

        if locked_unit.component_id != component.id or locked_unit.lab_id != lab.id:
            raise ValidationError(f"Unit '{locked_unit.asset_tag}' does not match request lab/component.")

        if locked_unit.status != EquipmentUnit.Status.AVAILABLE:
            raise ValidationError(f"Unit '{locked_unit.asset_tag}' is not available (status: {locked_unit.status}).")

        if EquipmentReservation.objects.filter(equipment_unit=locked_unit, status=EquipmentReservation.Status.ACTIVE).exists():
            raise ValidationError(f"Unit '{locked_unit.asset_tag}' already has an active reservation.")

        res = EquipmentReservation.objects.create(
            request_item=request_item,
            equipment_unit=locked_unit,
            status=EquipmentReservation.Status.ACTIVE,
            created_by=created_by,
            expires_at=expires_at,
        )

        locked_unit.status = EquipmentUnit.Status.RESERVED
        locked_unit.save(update_fields=["status", "updated_at"])
        reservations.append(res)

    return reservations


@transaction.atomic
def issue_loan(borrow_request: BorrowRequest, issued_by, issue_note: str = "") -> Loan:
    """
    Fulfills a BorrowRequest by issuing a Loan.
    Consumes active bulk/equipment reservations so inventory is never double-counted.
    """
    if borrow_request.status not in [BorrowRequest.Status.APPROVED, BorrowRequest.Status.PARTIALLY_APPROVED]:
        raise ValidationError(f"Cannot issue loan for request in status '{borrow_request.status}'.")

    if Loan.objects.filter(borrow_request=borrow_request).exists():
        raise ValidationError("A loan has already been issued for this borrowing request.")

    now = timezone.now()
    loan = Loan.objects.create(
        borrow_request=borrow_request,
        issued_by=issued_by,
        issued_at=now,
        status=Loan.Status.OPEN,
        issue_note=issue_note,
    )

    for item in borrow_request.items.filter(status__in=[RequestItem.Status.APPROVED, RequestItem.Status.PARTIALLY_FULFILLED]):
        qty_to_issue = item.approved_quantity
        if qty_to_issue <= 0:
            continue

        due_at = now + timedelta(days=borrow_request.policy_max_loan_days)

        loan_item, _ = LoanItem.objects.get_or_create(
            request_item=item,
            defaults={
                "quantity_issued": qty_to_issue,
                "due_at": due_at,
                "return_status": LoanItem.ReturnStatus.NOT_RETURNED,
            },
        )

        component = item.component
        if component.tracking_mode == Component.TrackingMode.BULK:
            BulkReservation.objects.filter(request_item=item, status=BulkReservation.Status.ACTIVE).update(
                status=BulkReservation.Status.CONVERTED,
                converted_at=now,
            )

            lab_stock = LabStock.objects.get(lab=borrow_request.lab, component=component)
            InventoryTransaction.objects.create(
                lab_stock=lab_stock,
                transaction_type=InventoryTransaction.TransactionType.ISSUE,
                quantity_delta=-qty_to_issue,
                reason=f"Issued for Loan#{loan.id} (REQ#{borrow_request.id})",
                performed_by=issued_by,
                related_loan_item=loan_item,
            )

        else:
            active_res = EquipmentReservation.objects.filter(request_item=item, status=EquipmentReservation.Status.ACTIVE)
            for res in active_res:
                unit = res.equipment_unit
                unit.status = EquipmentUnit.Status.ON_LOAN
                unit.save(update_fields=["status", "updated_at"])

                LoanEquipment.objects.create(
                    loan_item=loan_item,
                    equipment_unit=unit,
                    assigned_at=now,
                    condition_on_issue="Good",
                )

                res.status = EquipmentReservation.Status.CONVERTED
                res.converted_at = now
                res.save(update_fields=["status", "converted_at", "updated_at"])

        item.status = RequestItem.Status.ISSUED
        item.save(update_fields=["status", "updated_at"])

    borrow_request.status = BorrowRequest.Status.FULFILLED
    borrow_request.save(update_fields=["status", "updated_at"])
    return loan


def assess_overdue_fine(loan_item: LoanItem, assessed_by, return_time=None) -> Fine | None:
    """
    Assesses an overdue fine for a returned LoanItem if returned after due date and grace period.
    Enforces deterministic idempotency key to prevent duplicate charges.
    """
    now = return_time or timezone.now()
    borrow_request = loan_item.request_item.borrow_request
    grace_hours = borrow_request.policy_overdue_grace_hours
    grace_delta = timedelta(hours=grace_hours)

    if now <= loan_item.due_at + grace_delta:
        return None

    fine_per_day = borrow_request.policy_overdue_fine_per_day
    if fine_per_day <= Decimal("0.00"):
        return None

    overdue_seconds = (now - (loan_item.due_at + grace_delta)).total_seconds()
    import math
    overdue_days = max(1, math.ceil(overdue_seconds / 86400))

    amount = Decimal(str(overdue_days)) * fine_per_day
    max_fine = borrow_request.policy_max_overdue_fine
    if max_fine is not None and amount > max_fine:
        amount = max_fine

    idempotency_key = f"overdue:{loan_item.id}:{loan_item.due_at.strftime('%Y%m%d%H%M%S')}"

    fine, _ = Fine.objects.get_or_create(
        idempotency_key=idempotency_key,
        defaults={
            "loan_item": loan_item,
            "fine_type": Fine.FineType.OVERDUE,
            "amount": amount,
            "status": Fine.Status.OPEN,
            "reason": f"Returned {overdue_days} day(s) past due date and grace period.",
            "assessed_by": assessed_by,
            "billing_period_start": loan_item.due_at,
            "billing_period_end": now,
        },
    )
    return fine


@transaction.atomic
def process_return(
    loan_item: LoanItem,
    quantity_returned: int,
    quantity_damaged: int,
    quantity_lost: int,
    performed_by,
    returned_units: list = None,
    return_note: str = "",
    damaged_units: list = None,
    lost_units: list = None,
) -> LoanItem:
    """
    Processes item return, damage, or loss with row-level locks and transactional integrity.
    Updates inventory records, equipment unit statuses, and triggers waitlist re-evaluation.
    """
    # Acquire row-level lock on the loan item to prevent race conditions during concurrent returns
    loan_item = LoanItem.objects.select_for_update().get(pk=loan_item.pk)

    if quantity_returned < 0 or quantity_damaged < 0 or quantity_lost < 0:
        raise ValidationError("Returned, damaged, and lost quantities must be non-negative.")

    outstanding = loan_item.quantity_issued - loan_item.quantity_returned - loan_item.quantity_lost
    if quantity_returned + quantity_lost > outstanding:
        raise ValidationError("Returned + lost quantity exceeds outstanding issued balance.")

    if quantity_damaged > quantity_returned:
        raise ValidationError("Quantity damaged cannot exceed total quantity returned.")

    now = timezone.now()
    loan_item.quantity_returned += quantity_returned
    loan_item.quantity_damaged += quantity_damaged
    loan_item.quantity_lost += quantity_lost
    loan_item.last_returned_at = now
    if return_note:
        loan_item.return_note = (loan_item.return_note + "\n" + return_note).strip()

    total_accounted = loan_item.quantity_returned + loan_item.quantity_lost
    if total_accounted >= loan_item.quantity_issued:
        if loan_item.quantity_lost == loan_item.quantity_issued:
            loan_item.return_status = LoanItem.ReturnStatus.LOST
        elif loan_item.quantity_damaged == loan_item.quantity_issued:
            loan_item.return_status = LoanItem.ReturnStatus.DAMAGED
        else:
            loan_item.return_status = LoanItem.ReturnStatus.RETURNED
    else:
        loan_item.return_status = LoanItem.ReturnStatus.PARTIALLY_RETURNED

    loan_item.save()

    component = loan_item.component
    lab = loan_item.request_item.borrow_request.lab

    if component.tracking_mode == Component.TrackingMode.BULK:
        lab_stock = LabStock.objects.select_for_update().get(lab=lab, component=component)
        if quantity_returned > 0:
            good_returned = quantity_returned - quantity_damaged
            if good_returned > 0:
                InventoryTransaction.objects.create(
                    lab_stock=lab_stock,
                    transaction_type=InventoryTransaction.TransactionType.RETURN,
                    quantity_delta=good_returned,
                    reason=f"Return for LoanItem#{loan_item.id}",
                    performed_by=performed_by,
                    related_loan_item=loan_item,
                )
            if quantity_damaged > 0:
                lab_stock.unavailable_quantity += quantity_damaged
                lab_stock.save(update_fields=["unavailable_quantity", "updated_at"])
                InventoryTransaction.objects.create(
                    lab_stock=lab_stock,
                    transaction_type=InventoryTransaction.TransactionType.DAMAGE,
                    quantity_delta=quantity_damaged,
                    reason=f"Damaged return for LoanItem#{loan_item.id}",
                    performed_by=performed_by,
                    related_loan_item=loan_item,
                )
                damage_desc = f"Returned with {quantity_damaged} damaged unit(s)."
                if return_note:
                    damage_desc = f"{damage_desc} Note: {return_note.strip()}"
                DamageReport.objects.create(
                    loan_item=loan_item,
                    reported_by=performed_by,
                    description=damage_desc.strip(),
                    status=DamageReport.Status.REPORTED,
                )
                Inspection.objects.create(
                    loan_item=loan_item,
                    inspected_by=performed_by,
                    stage=Inspection.Stage.RETURN,
                    condition="Damaged",
                    notes=damage_desc.strip(),
                )
    else:
        if returned_units:
            damaged_set = set(damaged_units or [])
            if not damaged_set and quantity_damaged > 0:
                damaged_set = set(returned_units[:quantity_damaged])

            for unit in returned_units:
                locked_unit = EquipmentUnit.objects.select_for_update().get(pk=unit.pk)
                assignment = LoanEquipment.objects.filter(
                    loan_item=loan_item, equipment_unit=locked_unit, returned_at__isnull=True
                ).first()
                is_unit_damaged = locked_unit in damaged_set
                if assignment:
                    assignment.returned_at = now
                    assignment.condition_on_return = "Damaged" if is_unit_damaged else "Good"
                    assignment.save(update_fields=["returned_at", "condition_on_return", "updated_at"])

                if is_unit_damaged:
                    locked_unit.status = EquipmentUnit.Status.DAMAGED
                    unit_damage_desc = f"Equipment unit {locked_unit.asset_tag} returned damaged."
                    if return_note:
                        unit_damage_desc = f"{unit_damage_desc} Note: {return_note.strip()}"
                    DamageReport.objects.create(
                        loan_item=loan_item,
                        reported_by=performed_by,
                        description=unit_damage_desc.strip(),
                        status=DamageReport.Status.REPORTED,
                    )
                    Inspection.objects.create(
                        loan_item=loan_item,
                        inspected_by=performed_by,
                        stage=Inspection.Stage.RETURN,
                        condition="Damaged",
                        notes=unit_damage_desc.strip(),
                    )
                else:
                    locked_unit.status = EquipmentUnit.Status.AVAILABLE
                locked_unit.save(update_fields=["status", "updated_at"])

        if lost_units:
            for unit in lost_units:
                locked_unit = EquipmentUnit.objects.select_for_update().get(pk=unit.pk)
                assignment = LoanEquipment.objects.filter(
                    loan_item=loan_item, equipment_unit=locked_unit, returned_at__isnull=True
                ).first()
                if assignment:
                    assignment.returned_at = now
                    assignment.condition_on_return = "Lost"
                    assignment.save(update_fields=["returned_at", "condition_on_return", "updated_at"])
                locked_unit.status = EquipmentUnit.Status.RETIRED
                locked_unit.save(update_fields=["status", "updated_at"])

    # Assess overdue fine if return date is overdue
    assess_overdue_fine(loan_item, assessed_by=performed_by, return_time=now)

    # Evaluate waitlist for genuinely freed stock/units
    evaluate_waitlist(component=component, lab=lab)

    # Check if parent Loan is fully returned
    parent_loan = loan_item.request_item.borrow_request.loan
    all_returned = True
    any_returned = False
    for req_item in parent_loan.borrow_request.items.all():
        if hasattr(req_item, "loan_item"):
            item_status = req_item.loan_item.return_status
            if item_status in [
                LoanItem.ReturnStatus.PARTIALLY_RETURNED,
                LoanItem.ReturnStatus.RETURNED,
                LoanItem.ReturnStatus.LOST,
                LoanItem.ReturnStatus.DAMAGED,
            ]:
                any_returned = True
            if item_status not in [
                LoanItem.ReturnStatus.RETURNED,
                LoanItem.ReturnStatus.LOST,
                LoanItem.ReturnStatus.DAMAGED,
            ]:
                all_returned = False

    if all_returned:
        parent_loan.status = Loan.Status.RETURNED
    elif any_returned:
        parent_loan.status = Loan.Status.PARTIALLY_RETURNED
    parent_loan.save(update_fields=["status", "updated_at"])

    return loan_item


def evaluate_waitlist(component: Component, lab) -> list:
    """
    Evaluates active waitlist queue for a component at a lab, allocating available stock to waitlisted requesters in priority order.
    """
    entries = WaitlistEntry.objects.filter(
        request_item__component=component,
        request_item__borrow_request__lab=lab,
        status=WaitlistEntry.Status.ACTIVE,
    ).order_by("priority_level_snapshot", "joined_at")

    offered_entries = []

    if component.tracking_mode == Component.TrackingMode.BULK:
        try:
            lab_stock = LabStock.objects.get(lab=lab, component=component)
            avail_qty = calculate_bulk_availability(lab_stock)
        except LabStock.DoesNotExist:
            return offered_entries

        for entry in entries:
            req_qty = entry.request_item.requested_quantity
            if avail_qty >= req_qty and avail_qty > 0:
                entry.status = WaitlistEntry.Status.OFFERED
                entry.offered_quantity = req_qty
                entry.reservation_expires_at = timezone.now() + timedelta(hours=48)
                entry.save()
                offered_entries.append(entry)
                avail_qty -= req_qty
    else:
        avail_units = EquipmentUnit.objects.filter(lab=lab, component=component, status=EquipmentUnit.Status.AVAILABLE)
        avail_count = avail_units.count()

        for entry in entries:
            req_qty = entry.request_item.requested_quantity
            if avail_count >= req_qty and avail_count > 0:
                entry.status = WaitlistEntry.Status.OFFERED
                entry.offered_quantity = req_qty
                entry.reservation_expires_at = timezone.now() + timedelta(hours=48)
                entry.save()
                offered_entries.append(entry)
                avail_count -= req_qty

    return offered_entries


@transaction.atomic
def adjust_lab_stock(
    lab_stock: LabStock,
    quantity_delta: int,
    transaction_type: str,
    reason: str,
    performed_by,
) -> tuple[LabStock, InventoryTransaction]:
    """
    Transactionally adjusts a bulk LabStock's total quantity with row-level locking
    and records an immutable InventoryTransaction audit entry.
    Enforces:
    1. delta cannot be zero.
    2. transaction_type must be a valid TransactionType (RECEIPT, ADJUSTMENT, WRITE_OFF).
    3. new total_quantity cannot be negative or lower than unavailable_quantity.
    4. If reducing stock (delta < 0), reduction cannot exceed real-time available stock
       (i.e., cannot remove stock committed to active reservations or outstanding loans).
    """
    if quantity_delta == 0:
        raise ValidationError("Stock adjustment delta must be non-zero.")

    if not reason or not reason.strip():
        raise ValidationError("A reason must be provided for stock adjustments.")

    valid_types = [
        InventoryTransaction.TransactionType.RECEIPT,
        InventoryTransaction.TransactionType.ADJUSTMENT,
        InventoryTransaction.TransactionType.WRITE_OFF,
    ]
    if transaction_type not in valid_types:
        raise ValidationError(
            f"Invalid transaction type '{transaction_type}'. Allowed types: {valid_types}."
        )

    # Acquire exclusive row-level lock on the LabStock record
    locked_stock = LabStock.objects.select_for_update().get(pk=lab_stock.pk)

    new_total = locked_stock.total_quantity + quantity_delta
    if new_total < 0:
        raise ValidationError(
            f"Adjustment would result in negative total quantity ({new_total}). Current: {locked_stock.total_quantity}."
        )

    if new_total < locked_stock.unavailable_quantity:
        raise ValidationError(
            f"Total quantity ({new_total}) cannot be less than unavailable quantity ({locked_stock.unavailable_quantity})."
        )

    if quantity_delta < 0:
        avail = calculate_bulk_availability(locked_stock)
        needed_reduction = abs(quantity_delta)
        if avail < needed_reduction:
            raise ValidationError(
                f"Cannot reduce stock by {needed_reduction}. Only {avail} units are available (rest are reserved or on loan)."
            )

    locked_stock.total_quantity = new_total
    locked_stock.save(update_fields=["total_quantity", "updated_at"])

    tx = InventoryTransaction.objects.create(
        lab_stock=locked_stock,
        transaction_type=transaction_type,
        quantity_delta=quantity_delta,
        reason=reason.strip(),
        performed_by=performed_by,
    )

    return locked_stock, tx


@transaction.atomic
def retire_equipment_unit(
    equipment_unit: EquipmentUnit,
    reason: str,
    performed_by,
) -> tuple[EquipmentUnit, InventoryTransaction]:
    """
    Transactionally retires an equipment unit, ensuring it is not currently on loan or reserved,
    and logs an InventoryTransaction write-off.
    """
    locked_unit = EquipmentUnit.objects.select_for_update().get(pk=equipment_unit.pk)
    if locked_unit.status in [EquipmentUnit.Status.ON_LOAN, EquipmentUnit.Status.RESERVED]:
        raise ValidationError(f"Cannot retire equipment unit while in status '{locked_unit.status}'.")

    locked_unit.status = EquipmentUnit.Status.RETIRED
    if reason:
        notes = locked_unit.condition_notes or ""
        locked_unit.condition_notes = f"{notes}\n[Retired]: {reason}".strip()
    locked_unit.save(update_fields=["status", "condition_notes", "updated_at"])

    tx = InventoryTransaction.objects.create(
        equipment_unit=locked_unit,
        transaction_type=InventoryTransaction.TransactionType.WRITE_OFF,
        quantity_delta=-1,
        reason=reason or "Equipment unit retired",
        performed_by=performed_by,
    )
    return locked_unit, tx


@transaction.atomic
def assess_damage_fine(
    damage_report: DamageReport,
    amount,
    reason: str,
    assessed_by,
) -> Fine:
    """
    Explicitly assesses a damage fine against a DamageReport with audit logging and duplicate prevention.
    Row locks the damage report and ensures idempotency and valid attribution.
    """
    amount_dec = Decimal(str(amount))
    if amount_dec < Decimal("0.00"):
        raise ValidationError("Damage fine amount must be non-negative.")

    if not reason or not reason.strip():
        raise ValidationError("A clear reason must be provided for assessing a damage fine.")

    # Exclusive lock on the damage report
    damage_report = DamageReport.objects.select_for_update().get(pk=damage_report.pk)

    if damage_report.status == DamageReport.Status.DISMISSED:
        raise ValidationError("Cannot assess a fine on a dismissed damage report.")

    # Idempotency key per damage report
    idempotency_key = f"DAMAGE-REPORT-{damage_report.id}"
    if Fine.objects.filter(idempotency_key=idempotency_key).exists():
        raise ValidationError(f"A damage fine has already been assessed for DamageReport #{damage_report.id}.")

    # Resolve associated loan_item
    loan_item = damage_report.loan_item
    if not loan_item and damage_report.equipment_unit:
        assignment = LoanEquipment.objects.filter(
            equipment_unit=damage_report.equipment_unit
        ).order_by("-assigned_at").first()
        if assignment:
            loan_item = assignment.loan_item

    if not loan_item:
        raise ValidationError("Cannot assess damage fine: no associated loan item found for this damage report.")

    # Check if a damage fine is already open or paid for this exact loan item
    if Fine.objects.filter(loan_item=loan_item, fine_type=Fine.FineType.DAMAGE, idempotency_key=idempotency_key).exists():
        raise ValidationError(f"A damage fine already exists for LoanItem #{loan_item.id}.")

    # Create the Fine record
    fine = Fine.objects.create(
        loan_item=loan_item,
        fine_type=Fine.FineType.DAMAGE,
        amount=amount_dec,
        status=Fine.Status.OPEN,
        reason=reason.strip(),
        assessed_by=assessed_by,
        idempotency_key=idempotency_key,
    )

    # Update the DamageReport
    now = timezone.now()
    damage_report.status = DamageReport.Status.CONFIRMED
    damage_report.resolved_by = assessed_by
    damage_report.resolved_at = now
    damage_report.resolution_note = f"Assessed damage fine #{fine.id} of ₹{amount_dec}. Reason: {reason.strip()}"
    damage_report.save(update_fields=["status", "resolved_by", "resolved_at", "resolution_note", "updated_at"])

    # Audit Log entry
    AuditLog.objects.create(
        actor=assessed_by,
        action="ASSESS_DAMAGE_FINE",
        entity_type="Fine",
        entity_id=str(fine.id),
        after_data={
            "fine_id": fine.id,
            "amount": str(amount_dec),
            "reason": reason.strip(),
            "damage_report_id": damage_report.id,
            "loan_item_id": loan_item.id,
            "recipient": fine.recipient.username,
        },
        reason=reason.strip(),
    )

    return fine

