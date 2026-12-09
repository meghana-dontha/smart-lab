from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q


class TimeStampedModel(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class User(AbstractUser):
    class Role(models.TextChoices):
        STUDENT = "STUDENT", "Student"
        FACULTY = "FACULTY", "Faculty"
        ADMIN = "ADMIN", "Lab administrator"

    role = models.CharField(max_length=10, choices=Role.choices, default=Role.STUDENT)
    institutional_id = models.CharField(max_length=40, unique=True, null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["institutional_id"],
                condition=Q(institutional_id__isnull=False) & ~Q(institutional_id=""),
                name="uniq_user_institutional_id_nonempty",
            )
        ]

    def clean(self):
        super().clean()
        if self.institutional_id == "":
            self.institutional_id = None

    def save(self, *args, **kwargs):
        if self.institutional_id == "":
            self.institutional_id = None
        super().save(*args, **kwargs)


class Lab(TimeStampedModel):
    name = models.CharField(max_length=120, unique=True)
    location = models.CharField(max_length=255, blank=True)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.name


class Component(TimeStampedModel):
    class TrackingMode(models.TextChoices):
        BULK = "BULK", "Bulk quantity"
        INDIVIDUAL = "INDIVIDUAL", "Individually tracked equipment"

    name = models.CharField(max_length=160)
    sku = models.CharField(max_length=80, unique=True)
    description = models.TextField(blank=True)
    category = models.CharField(max_length=100, blank=True)
    tracking_mode = models.CharField(max_length=12, choices=TrackingMode.choices)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return f"{self.name} ({self.sku})"


class BorrowingPolicy(TimeStampedModel):
    name = models.CharField(max_length=120, unique=True)
    role = models.CharField(max_length=10, choices=User.Role.choices)
    max_loan_days = models.PositiveSmallIntegerField(validators=[MinValueValidator(1)])
    max_quantity_per_request = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    max_renewals = models.PositiveSmallIntegerField(default=0)
    overdue_grace_hours = models.PositiveSmallIntegerField(default=0)
    overdue_fine_per_day = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    max_overdue_fine = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(max_loan_days__gte=1), name="policy_loan_days_positive"),
            models.CheckConstraint(condition=Q(max_quantity_per_request__gte=1), name="policy_max_qty_positive"),
            models.CheckConstraint(condition=Q(overdue_fine_per_day__gte=0), name="policy_fine_nonnegative"),
            models.CheckConstraint(condition=Q(max_overdue_fine__isnull=True) | Q(max_overdue_fine__gte=0), name="policy_fine_cap_nonnegative"),
            models.UniqueConstraint(
                fields=["role"],
                condition=Q(is_active=True),
                name="uniq_active_policy_per_role",
            ),
        ]

    def __str__(self):
        return f"{self.name} ({self.role})"


class LabStock(TimeStampedModel):
    lab = models.ForeignKey(Lab, on_delete=models.PROTECT, related_name="stock_records")
    component = models.ForeignKey(Component, on_delete=models.PROTECT, related_name="lab_stock")
    total_quantity = models.PositiveIntegerField(default=0)
    unavailable_quantity = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["lab", "component"], name="uniq_lab_component_stock"),
            models.CheckConstraint(condition=Q(unavailable_quantity__lte=models.F("total_quantity")), name="stock_unavailable_lte_total"),
        ]

    def __str__(self):
        return f"{self.lab.name} - {self.component.name}: {self.total_quantity} total"


class EquipmentUnit(TimeStampedModel):
    class Status(models.TextChoices):
        AVAILABLE = "AVAILABLE", "Available"
        RESERVED = "RESERVED", "Reserved"
        ON_LOAN = "ON_LOAN", "On loan"
        MAINTENANCE = "MAINTENANCE", "Maintenance"
        DAMAGED = "DAMAGED", "Damaged"
        RETIRED = "RETIRED", "Retired"

    component = models.ForeignKey(Component, on_delete=models.PROTECT, related_name="equipment_units")
    lab = models.ForeignKey(Lab, on_delete=models.PROTECT, related_name="equipment_units")
    asset_tag = models.CharField(max_length=100, unique=True)
    serial_number = models.CharField(max_length=160, unique=True, null=True, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.AVAILABLE)
    condition_notes = models.TextField(blank=True)

    class Meta:
        indexes = [models.Index(fields=["lab", "component", "status"])]
        constraints = [
            models.UniqueConstraint(
                fields=["serial_number"],
                condition=Q(serial_number__isnull=False) & ~Q(serial_number=""),
                name="uniq_equipment_serial_number_nonempty",
            )
        ]

    def clean(self):
        super().clean()
        if self.serial_number == "":
            self.serial_number = None

    def save(self, *args, **kwargs):
        if self.serial_number == "":
            self.serial_number = None
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.asset_tag} ({self.component.name})"


class Course(TimeStampedModel):
    code = models.CharField(max_length=40, unique=True)
    name = models.CharField(max_length=160)

    def __str__(self):
        return f"{self.code} - {self.name}"


class LabSession(TimeStampedModel):
    course = models.ForeignKey(Course, on_delete=models.PROTECT, related_name="lab_sessions")
    lab = models.ForeignKey(Lab, on_delete=models.PROTECT, related_name="sessions")
    faculty = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="lab_sessions")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    expected_students = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(ends_at__gt=models.F("starts_at")), name="session_end_after_start")
        ]
        indexes = [models.Index(fields=["lab", "starts_at"])]

    def __str__(self):
        return f"{self.course.code} at {self.lab.name} ({self.starts_at.strftime('%Y-%m-%d %H:%M')})"


class PriorityRule(TimeStampedModel):
    code = models.CharField(max_length=40, unique=True)
    description = models.CharField(max_length=255)
    priority_level = models.PositiveSmallIntegerField()
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["priority_level", "code"]

    def __str__(self):
        return f"P{self.priority_level}: {self.code}"


class BorrowRequest(TimeStampedModel):
    class Status(models.TextChoices):
        SUBMITTED = "SUBMITTED", "Submitted"
        UNDER_REVIEW = "UNDER_REVIEW", "Under review"
        PARTIALLY_APPROVED = "PARTIALLY_APPROVED", "Partially approved"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"
        CANCELLED = "CANCELLED", "Cancelled"
        FULFILLED = "FULFILLED", "Fulfilled"

    class Purpose(models.TextChoices):
        LAB_PRACTICAL = "LAB_PRACTICAL", "Scheduled lab practical"
        RESEARCH = "RESEARCH", "Research/project work"
        COURSEWORK = "COURSEWORK", "Coursework/practice"
        TEACHING = "TEACHING", "Faculty teaching/demo"
        OTHER = "OTHER", "Other academic requirement"

    requester = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="borrow_requests")
    lab = models.ForeignKey(Lab, on_delete=models.PROTECT, related_name="borrow_requests")
    policy = models.ForeignKey(BorrowingPolicy, on_delete=models.PROTECT, related_name="requests")
    lab_session = models.ForeignKey(LabSession, on_delete=models.SET_NULL, null=True, blank=True, related_name="borrow_requests")
    purpose = models.CharField(max_length=20, choices=Purpose.choices)
    purpose_description = models.TextField(blank=True)
    needed_by = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.SUBMITTED)
    submitted_at = models.DateTimeField(auto_now_add=True)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="reviewed_borrow_requests")
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_note = models.TextField(blank=True)
    priority_level_snapshot = models.PositiveSmallIntegerField(default=100)
    priority_reason = models.CharField(max_length=255, blank=True)
    priority_override_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="priority_overrides")
    priority_override_reason = models.TextField(blank=True)
    policy_max_loan_days = models.PositiveSmallIntegerField()
    policy_max_quantity = models.PositiveIntegerField()
    policy_max_renewals = models.PositiveSmallIntegerField(default=0)
    policy_overdue_grace_hours = models.PositiveSmallIntegerField(default=0)
    policy_overdue_fine_per_day = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    policy_max_overdue_fine = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    is_deleted = models.BooleanField(default=False, help_text="Soft deletion flag to preserve historical request audit trails.")

    class Meta:
        ordering = ["-submitted_at"]
        indexes = [
            models.Index(fields=["requester", "status"]),
            models.Index(fields=["lab", "status", "submitted_at"]),
        ]
        constraints = [
            models.CheckConstraint(condition=Q(policy_max_loan_days__gte=1), name="request_policy_days_positive"),
            models.CheckConstraint(condition=Q(policy_max_quantity__gte=1), name="request_policy_qty_positive"),
        ]

    def __str__(self):
        return f"REQ#{self.id} by {self.requester} [{self.status}]"


class RequestItem(TimeStampedModel):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"
        WAITLISTED = "WAITLISTED", "Waitlisted"
        CANCELLED = "CANCELLED", "Cancelled"
        ISSUED = "ISSUED", "Issued"
        PARTIALLY_FULFILLED = "PARTIALLY_FULFILLED", "Partially fulfilled"

    borrow_request = models.ForeignKey(BorrowRequest, on_delete=models.PROTECT, related_name="items")
    component = models.ForeignKey(Component, on_delete=models.PROTECT, related_name="request_items")
    requested_quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    approved_quantity = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.PENDING)
    decision_note = models.TextField(blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(requested_quantity__gte=1), name="request_qty_gte_one"),
            models.CheckConstraint(condition=Q(approved_quantity__lte=models.F("requested_quantity")), name="approved_lte_requested"),
            models.UniqueConstraint(fields=["borrow_request", "component"], name="uniq_request_component"),
        ]
        indexes = [models.Index(fields=["component", "status"])]

    def __str__(self):
        return f"Item#{self.id}: {self.component.name} (req: {self.requested_quantity}, app: {self.approved_quantity})"


class WaitlistEntry(TimeStampedModel):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        OFFERED = "OFFERED", "Offer made"
        FULFILLED = "FULFILLED", "Fulfilled"
        CANCELLED = "CANCELLED", "Cancelled"
        EXPIRED = "EXPIRED", "Expired"

    request_item = models.ForeignKey(RequestItem, on_delete=models.PROTECT, related_name="waitlist_entries")
    priority_level_snapshot = models.PositiveSmallIntegerField(default=100)
    priority_reason_snapshot = models.CharField(max_length=255, blank=True)
    joined_at = models.DateTimeField(auto_now_add=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.ACTIVE)
    offered_quantity = models.PositiveIntegerField(default=0)
    reservation_expires_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["priority_level_snapshot", "joined_at"]
        indexes = [models.Index(fields=["status", "priority_level_snapshot", "joined_at"])]
        constraints = [
            models.UniqueConstraint(fields=["request_item"], condition=Q(status__in=["ACTIVE", "OFFERED"]), name="uniq_active_waitlist_per_item")
        ]


class Loan(TimeStampedModel):
    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        PARTIALLY_RETURNED = "PARTIALLY_RETURNED", "Partially returned"
        RETURNED = "RETURNED", "Returned"
        OVERDUE = "OVERDUE", "Overdue"
        CANCELLED = "CANCELLED", "Cancelled"

    borrow_request = models.OneToOneField(BorrowRequest, on_delete=models.PROTECT, related_name="loan")
    issued_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="issued_loans")
    issued_at = models.DateTimeField()
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN)
    issue_note = models.TextField(blank=True)

    def __str__(self):
        return f"Loan#{self.id} for REQ#{self.borrow_request_id} [{self.status}]"


class LoanItem(TimeStampedModel):
    class ReturnStatus(models.TextChoices):
        NOT_RETURNED = "NOT_RETURNED", "Not returned"
        PARTIALLY_RETURNED = "PARTIALLY_RETURNED", "Partially returned"
        RETURNED = "RETURNED", "Returned"
        LOST = "LOST", "Lost"
        DAMAGED = "DAMAGED", "Damaged"

    request_item = models.OneToOneField(RequestItem, on_delete=models.PROTECT, related_name="loan_item")
    quantity_issued = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    quantity_returned = models.PositiveIntegerField(default=0, help_text="Includes returned damaged units.")
    quantity_damaged = models.PositiveIntegerField(default=0, help_text="Subset of quantity_returned.")
    quantity_lost = models.PositiveIntegerField(default=0)
    due_at = models.DateTimeField()
    renewal_count = models.PositiveSmallIntegerField(default=0)
    return_status = models.CharField(max_length=20, choices=ReturnStatus.choices, default=ReturnStatus.NOT_RETURNED)
    last_returned_at = models.DateTimeField(null=True, blank=True)
    return_note = models.TextField(blank=True)

    @property
    def component(self):
        """Derive component directly from the request item relationship to eliminate data redundancy."""
        return self.request_item.component

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(quantity_issued__gte=1), name="loan_issued_gte_one"),
            models.CheckConstraint(condition=Q(quantity_returned__lte=models.F("quantity_issued")), name="returned_lte_issued"),
            models.CheckConstraint(condition=Q(quantity_damaged__lte=models.F("quantity_returned")), name="damaged_lte_returned"),
            models.CheckConstraint(condition=Q(quantity_lost__gte=0), name="lost_nonnegative"),
            models.CheckConstraint(
                condition=Q(quantity_returned__lte=models.F("quantity_issued") - models.F("quantity_lost")),
                name="returned_plus_lost_lte_issued",
            ),
        ]
        indexes = [models.Index(fields=["due_at", "return_status"])]

    def __str__(self):
        return f"LoanItem#{self.id}: {self.component.name} (issued: {self.quantity_issued}, ret: {self.quantity_returned})"


class BulkReservation(TimeStampedModel):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        CONVERTED = "CONVERTED", "Converted to loan"
        RELEASED = "RELEASED", "Released"
        CANCELLED = "CANCELLED", "Cancelled"
        EXPIRED = "EXPIRED", "Expired"

    request_item = models.ForeignKey(RequestItem, on_delete=models.PROTECT, related_name="bulk_reservations")
    lab_stock = models.ForeignKey(LabStock, on_delete=models.PROTECT, related_name="reservations")
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.ACTIVE)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="bulk_reservations_created")
    expires_at = models.DateTimeField()
    converted_at = models.DateTimeField(null=True, blank=True)
    released_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["lab_stock", "status", "expires_at"]), models.Index(fields=["request_item", "status"])]
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gte=1), name="bulk_reservation_qty_positive"),
            models.UniqueConstraint(
                fields=["request_item"],
                condition=Q(status="ACTIVE"),
                name="uniq_active_bulk_reservation_per_item",
            ),
        ]


class EquipmentReservation(TimeStampedModel):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        CONVERTED = "CONVERTED", "Converted to loan"
        RELEASED = "RELEASED", "Released"
        CANCELLED = "CANCELLED", "Cancelled"
        EXPIRED = "EXPIRED", "Expired"

    request_item = models.ForeignKey(RequestItem, on_delete=models.PROTECT, related_name="equipment_reservations")
    equipment_unit = models.ForeignKey(EquipmentUnit, on_delete=models.PROTECT, related_name="reservations")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.ACTIVE)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="equipment_reservations_created")
    expires_at = models.DateTimeField()
    converted_at = models.DateTimeField(null=True, blank=True)
    released_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["equipment_unit", "status", "expires_at"])]
        constraints = [
            models.UniqueConstraint(fields=["equipment_unit"], condition=Q(status="ACTIVE"), name="uniq_active_equipment_reservation")
        ]


class LoanEquipment(TimeStampedModel):
    loan_item = models.ForeignKey(LoanItem, on_delete=models.PROTECT, related_name="equipment_assignments")
    equipment_unit = models.ForeignKey(EquipmentUnit, on_delete=models.PROTECT, related_name="loan_assignments")
    assigned_at = models.DateTimeField()
    returned_at = models.DateTimeField(null=True, blank=True)
    condition_on_issue = models.CharField(max_length=40, blank=True)
    condition_on_return = models.CharField(max_length=40, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["equipment_unit"], condition=Q(returned_at__isnull=True), name="uniq_active_equipment_loan"),
        ]
        indexes = [models.Index(fields=["loan_item", "returned_at"])]


class InventoryTransaction(TimeStampedModel):
    class TransactionType(models.TextChoices):
        RECEIPT = "RECEIPT", "Receipt/purchase"
        ADJUSTMENT = "ADJUSTMENT", "Stock adjustment"
        WRITE_OFF = "WRITE_OFF", "Write-off"
        TRANSFER_IN = "TRANSFER_IN", "Transfer in"
        TRANSFER_OUT = "TRANSFER_OUT", "Transfer out"
        RETURN = "RETURN", "Return to stock"
        DAMAGE = "DAMAGE", "Damage recorded"
        ISSUE = "ISSUE", "Issue movement"

    lab_stock = models.ForeignKey(LabStock, on_delete=models.PROTECT, null=True, blank=True, related_name="transactions")
    equipment_unit = models.ForeignKey(EquipmentUnit, on_delete=models.PROTECT, null=True, blank=True, related_name="transactions")
    transaction_type = models.CharField(max_length=16, choices=TransactionType.choices)
    quantity_delta = models.IntegerField()
    reason = models.TextField()
    performed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="inventory_transactions")
    related_loan_item = models.ForeignKey(LoanItem, on_delete=models.PROTECT, null=True, blank=True, related_name="inventory_transactions")
    occurred_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(Q(lab_stock__isnull=False, equipment_unit__isnull=True) | Q(lab_stock__isnull=True, equipment_unit__isnull=False)),
                name="inventory_tx_exactly_one_target",
            ),
            models.CheckConstraint(condition=~Q(quantity_delta=0), name="inventory_tx_nonzero_delta"),
        ]
        indexes = [models.Index(fields=["occurred_at", "transaction_type"])]


class Inspection(TimeStampedModel):
    class Stage(models.TextChoices):
        CHECKOUT = "CHECKOUT", "Checkout"
        RETURN = "RETURN", "Return"
        MAINTENANCE = "MAINTENANCE", "Maintenance"

    loan_item = models.ForeignKey(LoanItem, on_delete=models.PROTECT, null=True, blank=True, related_name="inspections")
    equipment_unit = models.ForeignKey(EquipmentUnit, on_delete=models.PROTECT, null=True, blank=True, related_name="inspections")
    inspected_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="inspections")
    stage = models.CharField(max_length=12, choices=Stage.choices)
    condition = models.CharField(max_length=40)
    notes = models.TextField(blank=True)
    inspected_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(Q(loan_item__isnull=False, equipment_unit__isnull=True) | Q(loan_item__isnull=True, equipment_unit__isnull=False)),
                name="inspection_exactly_one_target",
            )
        ]


class DamageReport(TimeStampedModel):
    class Status(models.TextChoices):
        REPORTED = "REPORTED", "Reported"
        UNDER_REVIEW = "UNDER_REVIEW", "Under review"
        CONFIRMED = "CONFIRMED", "Confirmed"
        DISMISSED = "DISMISSED", "Dismissed"

    loan_item = models.ForeignKey(LoanItem, on_delete=models.PROTECT, null=True, blank=True, related_name="damage_reports")
    equipment_unit = models.ForeignKey(EquipmentUnit, on_delete=models.PROTECT, null=True, blank=True, related_name="damage_reports")
    reported_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="damage_reports")
    description = models.TextField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.REPORTED)
    resolution_note = models.TextField(blank=True)
    resolved_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="resolved_damage_reports")
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(Q(loan_item__isnull=False, equipment_unit__isnull=True) | Q(loan_item__isnull=True, equipment_unit__isnull=False)),
                name="damage_report_exactly_one_target",
            )
        ]


class Fine(TimeStampedModel):
    class FineType(models.TextChoices):
        OVERDUE = "OVERDUE", "Overdue"
        DAMAGE = "DAMAGE", "Damage"
        LOSS = "LOSS", "Loss"
        OTHER = "OTHER", "Other"

    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        DISPUTED = "DISPUTED", "Disputed"
        WAIVED = "WAIVED", "Waived"
        PAID = "PAID", "Paid"

    loan_item = models.ForeignKey(LoanItem, on_delete=models.PROTECT, related_name="fines")
    fine_type = models.CharField(max_length=12, choices=FineType.choices)
    amount = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(0)])
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    reason = models.TextField()
    assessed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="assessed_fines")
    billing_period_start = models.DateTimeField(null=True, blank=True)
    billing_period_end = models.DateTimeField(null=True, blank=True)
    idempotency_key = models.CharField(max_length=120, unique=True)
    assessed_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    @property
    def recipient(self):
        """Derive fine recipient directly from the underlying loan item and borrow request."""
        return self.loan_item.request_item.borrow_request.requester

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(amount__gte=0), name="fine_amount_nonnegative"),
            models.CheckConstraint(
                condition=Q(billing_period_end__isnull=True) | Q(billing_period_start__isnull=True) | Q(billing_period_end__gt=models.F("billing_period_start")),
                name="fine_period_end_after_start",
            ),
        ]


class Dispute(TimeStampedModel):
    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        UNDER_REVIEW = "UNDER_REVIEW", "Under review"
        UPHELD = "UPHELD", "Upheld"
        REJECTED = "REJECTED", "Rejected"
        WITHDRAWN = "WITHDRAWN", "Withdrawn"

    fine = models.ForeignKey(Fine, on_delete=models.PROTECT, related_name="disputes")
    raised_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="disputes")
    description = models.TextField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.OPEN)
    resolved_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True, blank=True, related_name="resolved_disputes")
    resolution_note = models.TextField(blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)


class Notification(TimeStampedModel):
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    title = models.CharField(max_length=160)
    message = models.TextField()
    category = models.CharField(max_length=40)
    read_at = models.DateTimeField(null=True, blank=True)
    related_request = models.ForeignKey(BorrowRequest, on_delete=models.SET_NULL, null=True, blank=True, related_name="notifications")
    related_loan = models.ForeignKey(Loan, on_delete=models.SET_NULL, null=True, blank=True, related_name="notifications")


class AuditLog(models.Model):
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="audit_events")
    action = models.CharField(max_length=100)
    entity_type = models.CharField(max_length=100)
    entity_id = models.CharField(max_length=64)
    before_data = models.JSONField(null=True, blank=True)
    after_data = models.JSONField(null=True, blank=True)
    reason = models.TextField(blank=True)
    occurred_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["entity_type", "entity_id"]), models.Index(fields=["occurred_at"])]


class MaintenanceRecord(TimeStampedModel):
    class Status(models.TextChoices):
        OPEN = "OPEN", "Open"
        IN_PROGRESS = "IN_PROGRESS", "In progress"
        COMPLETED = "COMPLETED", "Completed"
        CANCELLED = "CANCELLED", "Cancelled"

    equipment_unit = models.ForeignKey(EquipmentUnit, on_delete=models.PROTECT, null=True, blank=True, related_name="maintenance_records")
    lab_stock = models.ForeignKey(LabStock, on_delete=models.PROTECT, null=True, blank=True, related_name="maintenance_records")
    reported_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="maintenance_reports")
    description = models.TextField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.OPEN)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    resolution_note = models.TextField(blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(Q(equipment_unit__isnull=False, lab_stock__isnull=True) | Q(equipment_unit__isnull=True, lab_stock__isnull=False)),
                name="maintenance_exactly_one_target",
            ),
            models.CheckConstraint(
                condition=Q(completed_at__isnull=True) | Q(started_at__isnull=True) | Q(completed_at__gte=models.F("started_at")),
                name="maintenance_completion_after_start",
            ),
        ]
