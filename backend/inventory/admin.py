from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from .models import (
    AuditLog,
    BorrowingPolicy,
    BorrowRequest,
    BulkReservation,
    Component,
    Course,
    DamageReport,
    Dispute,
    EquipmentReservation,
    EquipmentUnit,
    Fine,
    Inspection,
    InventoryTransaction,
    Lab,
    LabSession,
    LabStock,
    Loan,
    LoanEquipment,
    LoanItem,
    MaintenanceRecord,
    Notification,
    PriorityRule,
    RequestItem,
    User,
    WaitlistEntry,
)


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = ("username", "email", "role", "institutional_id", "is_staff", "is_active")
    list_filter = ("role", "is_staff", "is_active")
    search_fields = ("username", "email", "institutional_id", "first_name", "last_name")
    fieldsets = BaseUserAdmin.fieldsets + (
        ("Resource Management Role", {"fields": ("role", "institutional_id")}),
    )


@admin.register(Lab)
class LabAdmin(admin.ModelAdmin):
    list_display = ("name", "location", "is_active", "created_at")
    list_filter = ("is_active",)
    search_fields = ("name", "location")


@admin.register(Component)
class ComponentAdmin(admin.ModelAdmin):
    list_display = ("name", "sku", "category", "tracking_mode", "is_active")
    list_filter = ("tracking_mode", "is_active", "category")
    search_fields = ("name", "sku", "category")


@admin.register(BorrowingPolicy)
class BorrowingPolicyAdmin(admin.ModelAdmin):
    list_display = ("name", "role", "max_loan_days", "max_quantity_per_request", "overdue_fine_per_day", "is_active")
    list_filter = ("role", "is_active")
    search_fields = ("name",)


@admin.register(LabStock)
class LabStockAdmin(admin.ModelAdmin):
    list_display = ("lab", "component", "total_quantity", "unavailable_quantity")
    list_filter = ("lab", "component__category")
    search_fields = ("lab__name", "component__name", "component__sku")


@admin.register(EquipmentUnit)
class EquipmentUnitAdmin(admin.ModelAdmin):
    list_display = ("asset_tag", "component", "lab", "serial_number", "status")
    list_filter = ("status", "lab", "component__category")
    search_fields = ("asset_tag", "serial_number", "component__name")


@admin.register(Course)
class CourseAdmin(admin.ModelAdmin):
    list_display = ("code", "name")
    search_fields = ("code", "name")


@admin.register(LabSession)
class LabSessionAdmin(admin.ModelAdmin):
    list_display = ("course", "lab", "faculty", "starts_at", "ends_at", "expected_students")
    list_filter = ("lab", "course")
    search_fields = ("course__code", "lab__name", "faculty__username")


@admin.register(PriorityRule)
class PriorityRuleAdmin(admin.ModelAdmin):
    list_display = ("code", "priority_level", "description", "is_active")
    list_filter = ("is_active",)
    search_fields = ("code", "description")


class RequestItemInline(admin.TabularInline):
    model = RequestItem
    extra = 0


@admin.register(BorrowRequest)
class BorrowRequestAdmin(admin.ModelAdmin):
    list_display = ("id", "requester", "lab", "purpose", "status", "submitted_at", "is_deleted")
    list_filter = ("status", "purpose", "lab", "is_deleted")
    search_fields = ("requester__username", "lab__name", "purpose_description")
    inlines = [RequestItemInline]


@admin.register(RequestItem)
class RequestItemAdmin(admin.ModelAdmin):
    list_display = ("id", "borrow_request", "component", "requested_quantity", "approved_quantity", "status")
    list_filter = ("status", "component__category")
    search_fields = ("component__name", "borrow_request__requester__username")


@admin.register(WaitlistEntry)
class WaitlistEntryAdmin(admin.ModelAdmin):
    list_display = ("id", "request_item", "priority_level_snapshot", "status", "offered_quantity", "joined_at", "reservation_expires_at")
    list_filter = ("status",)
    search_fields = ("request_item__component__name",)


class LoanItemInline(admin.TabularInline):
    model = LoanItem
    extra = 0


@admin.register(Loan)
class LoanAdmin(admin.ModelAdmin):
    list_display = ("id", "borrow_request", "issued_by", "issued_at", "status")
    list_filter = ("status",)
    search_fields = ("borrow_request__requester__username", "issued_by__username")


@admin.register(LoanItem)
class LoanItemAdmin(admin.ModelAdmin):
    list_display = ("id", "request_item", "quantity_issued", "quantity_returned", "quantity_damaged", "quantity_lost", "return_status", "due_at")
    list_filter = ("return_status",)
    search_fields = ("request_item__component__name",)


@admin.register(BulkReservation)
class BulkReservationAdmin(admin.ModelAdmin):
    list_display = ("id", "request_item", "lab_stock", "quantity", "status", "expires_at")
    list_filter = ("status",)


@admin.register(EquipmentReservation)
class EquipmentReservationAdmin(admin.ModelAdmin):
    list_display = ("id", "request_item", "equipment_unit", "status", "expires_at")
    list_filter = ("status",)


@admin.register(LoanEquipment)
class LoanEquipmentAdmin(admin.ModelAdmin):
    list_display = ("id", "loan_item", "equipment_unit", "assigned_at", "returned_at")
    list_filter = ("returned_at",)


@admin.register(InventoryTransaction)
class InventoryTransactionAdmin(admin.ModelAdmin):
    list_display = ("id", "transaction_type", "lab_stock", "equipment_unit", "quantity_delta", "performed_by", "occurred_at")
    list_filter = ("transaction_type",)
    search_fields = ("reason", "performed_by__username")


@admin.register(Inspection)
class InspectionAdmin(admin.ModelAdmin):
    list_display = ("id", "stage", "loan_item", "equipment_unit", "inspected_by", "condition", "inspected_at")
    list_filter = ("stage", "condition")


@admin.register(DamageReport)
class DamageReportAdmin(admin.ModelAdmin):
    list_display = ("id", "status", "loan_item", "equipment_unit", "reported_by", "resolved_by")
    list_filter = ("status",)


@admin.register(Fine)
class FineAdmin(admin.ModelAdmin):
    list_display = ("id", "loan_item", "fine_type", "amount", "status", "idempotency_key", "assessed_at")
    list_filter = ("fine_type", "status")
    search_fields = ("idempotency_key", "reason")


@admin.register(Dispute)
class DisputeAdmin(admin.ModelAdmin):
    list_display = ("id", "fine", "raised_by", "status", "resolved_by")
    list_filter = ("status",)


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = ("id", "recipient", "title", "category", "read_at", "created_at")
    list_filter = ("category", "read_at")
    search_fields = ("title", "message", "recipient__username")


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("id", "actor", "action", "entity_type", "entity_id", "occurred_at")
    list_filter = ("action", "entity_type")
    search_fields = ("actor__username", "entity_id", "reason")


@admin.register(MaintenanceRecord)
class MaintenanceRecordAdmin(admin.ModelAdmin):
    list_display = ("id", "status", "equipment_unit", "lab_stock", "reported_by", "started_at", "completed_at")
    list_filter = ("status",)
