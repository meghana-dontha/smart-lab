from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from inventory.models import (
    BulkReservation,
    DamageReport,
    EquipmentReservation,
    EquipmentUnit,
    LoanEquipment,
    MaintenanceRecord,
)
from inventory.services import calculate_bulk_availability, evaluate_waitlist


class Command(BaseCommand):
    help = "Expires active reservations whose expiration timestamp has passed, releasing stock and evaluating waitlists."

    def handle(self, *args, **options):
        now = timezone.now()
        affected_pairs = set()
        expired_bulk_count = 0
        expired_eq_count = 0

        with transaction.atomic():
            # 1. Expire active BulkReservations
            active_bulk_res = list(
                BulkReservation.objects.select_for_update().filter(
                    status=BulkReservation.Status.ACTIVE,
                    expires_at__lt=now,
                )
            )

            for res in active_bulk_res:
                res.status = BulkReservation.Status.EXPIRED
                res.released_at = now
                res.save(update_fields=["status", "released_at", "updated_at"])
                expired_bulk_count += 1
                # Only evaluate waitlist if genuinely available bulk stock exists after release
                if calculate_bulk_availability(res.lab_stock) > 0:
                    affected_pairs.add((res.lab_stock.component, res.lab_stock.lab))

            # 2. Expire active EquipmentReservations
            active_eq_res = list(
                EquipmentReservation.objects.select_for_update().filter(
                    status=EquipmentReservation.Status.ACTIVE,
                    expires_at__lt=now,
                )
            )

            for res in active_eq_res:
                res.status = EquipmentReservation.Status.EXPIRED
                res.released_at = now
                res.save(update_fields=["status", "released_at", "updated_at"])
                expired_eq_count += 1

                unit = res.equipment_unit
                locked_unit = EquipmentUnit.objects.select_for_update().get(pk=unit.pk)

                unit_became_available = False
                # Only transition reserved units to AVAILABLE if no other active reservation, outstanding loan,
                # or damage/maintenance condition requires it to remain unavailable
                if locked_unit.status == EquipmentUnit.Status.RESERVED:
                    has_other_res = EquipmentReservation.objects.filter(
                        equipment_unit=locked_unit,
                        status=EquipmentReservation.Status.ACTIVE,
                    ).exclude(pk=res.pk).exists()
                    has_active_loan = LoanEquipment.objects.filter(
                        equipment_unit=locked_unit,
                        returned_at__isnull=True,
                    ).exists()
                    has_open_maintenance = MaintenanceRecord.objects.filter(
                        equipment_unit=locked_unit,
                        status__in=[MaintenanceRecord.Status.OPEN, MaintenanceRecord.Status.IN_PROGRESS],
                    ).exists()
                    has_damage = DamageReport.objects.filter(
                        equipment_unit=locked_unit,
                        status__in=[
                            DamageReport.Status.REPORTED,
                            DamageReport.Status.UNDER_REVIEW,
                            DamageReport.Status.CONFIRMED,
                        ],
                    ).exists()

                    if (
                        not has_other_res
                        and not has_active_loan
                        and not has_open_maintenance
                        and not has_damage
                    ):
                        locked_unit.status = EquipmentUnit.Status.AVAILABLE
                        locked_unit.save(update_fields=["status", "updated_at"])
                        unit_became_available = True

                # Waitlist evaluation runs only when genuinely available equipment has been released
                if unit_became_available:
                    affected_pairs.add((locked_unit.component, locked_unit.lab))

            # 3. Evaluate waitlists for affected (component, lab) pairs
            waitlist_eval_count = 0
            for component, lab in affected_pairs:
                offered = evaluate_waitlist(component=component, lab=lab)
                waitlist_eval_count += len(offered)

        self.stdout.write(
            self.style.SUCCESS(
                f"Successfully expired {expired_bulk_count} bulk reservation(s) and "
                f"{expired_eq_count} equipment reservation(s). "
                f"Offered {waitlist_eval_count} waitlist entry(ies)."
            )
        )
