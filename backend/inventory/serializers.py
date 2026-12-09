from decimal import Decimal
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from django.contrib.auth.password_validation import validate_password
from django.db import transaction
from django.utils import timezone

from .models import (
    BorrowingPolicy,
    BorrowRequest,
    Component,
    Course,
    DamageReport,
    Dispute,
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
    PriorityRule,
    RequestItem,
    User,
)
from .services import calculate_bulk_availability


class UserRegistrationSerializer(serializers.ModelSerializer):
    password = serializers.CharField(
        write_only=True, required=True, validators=[validate_password]
    )
    password_confirm = serializers.CharField(write_only=True, required=True)

    class Meta:
        model = User
        fields = (
            "id",
            "username",
            "email",
            "password",
            "password_confirm",
            "first_name",
            "last_name",
            "role",
            "institutional_id",
        )
        extra_kwargs = {
            "first_name": {"required": False, "allow_blank": True},
            "last_name": {"required": False, "allow_blank": True},
            "email": {"required": False, "allow_blank": True},
            "institutional_id": {"required": False, "allow_null": True, "allow_blank": True},
        }

    def validate_role(self, value):
        if value == User.Role.ADMIN:
            raise serializers.ValidationError("Public self-registration as an administrator is prohibited.")
        return value

    def validate(self, attrs):
        if attrs["password"] != attrs["password_confirm"]:
            raise serializers.ValidationError({"password_confirm": "Password fields do not match."})

        inst_id = attrs.get("institutional_id")
        if inst_id == "":
            attrs["institutional_id"] = None

        return attrs

    def create(self, validated_data):
        validated_data.pop("password_confirm")
        password = validated_data.pop("password")

        user = User.objects.create_user(
            password=password,
            **validated_data
        )
        return user


class UserProfileSerializer(serializers.ModelSerializer):
    role_display = serializers.CharField(source="get_role_display", read_only=True)

    class Meta:
        model = User
        fields = (
            "id",
            "username",
            "email",
            "first_name",
            "last_name",
            "role",
            "role_display",
            "institutional_id",
            "is_active",
            "date_joined",
        )
        read_only_fields = fields


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token["username"] = user.username
        token["email"] = user.email
        token["role"] = user.role
        token["institutional_id"] = user.institutional_id
        return token

    def validate(self, attrs):
        data = super().validate(attrs)
        data["user"] = UserProfileSerializer(self.user).data
        return data


# --- Master Data & Catalogue Serializers ---

class LabSerializer(serializers.ModelSerializer):
    class Meta:
        model = Lab
        fields = ("id", "name", "location", "is_active", "created_at", "updated_at")
        read_only_fields = ("created_at", "updated_at")


class ComponentSerializer(serializers.ModelSerializer):
    tracking_mode_display = serializers.CharField(source="get_tracking_mode_display", read_only=True)

    class Meta:
        model = Component
        fields = (
            "id",
            "name",
            "sku",
            "description",
            "category",
            "tracking_mode",
            "tracking_mode_display",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("created_at", "updated_at")


class LabStockSerializer(serializers.ModelSerializer):
    lab_name = serializers.CharField(source="lab.name", read_only=True)
    component_name = serializers.CharField(source="component.name", read_only=True)
    component_sku = serializers.CharField(source="component.sku", read_only=True)
    component_tracking_mode = serializers.CharField(source="component.tracking_mode", read_only=True)
    available_quantity = serializers.SerializerMethodField()

    class Meta:
        model = LabStock
        fields = (
            "id",
            "lab",
            "lab_name",
            "component",
            "component_name",
            "component_sku",
            "component_tracking_mode",
            "total_quantity",
            "unavailable_quantity",
            "available_quantity",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("available_quantity", "created_at", "updated_at")

    def get_available_quantity(self, obj) -> int:
        return calculate_bulk_availability(obj)

    def validate(self, attrs):
        if self.instance and "total_quantity" in attrs and attrs["total_quantity"] != self.instance.total_quantity:
            raise serializers.ValidationError({
                "total_quantity": "Direct modification of total_quantity is prohibited. Use the /adjust/ action to record additions or removals with transactional audit logging."
            })
        return attrs


class LabStockAdjustmentSerializer(serializers.Serializer):
    quantity_delta = serializers.IntegerField(required=True)
    transaction_type = serializers.ChoiceField(
        choices=[
            InventoryTransaction.TransactionType.RECEIPT,
            InventoryTransaction.TransactionType.ADJUSTMENT,
            InventoryTransaction.TransactionType.WRITE_OFF,
        ],
        default=InventoryTransaction.TransactionType.ADJUSTMENT,
    )
    reason = serializers.CharField(max_length=500, required=True, allow_blank=False)

    def validate_quantity_delta(self, value):
        if value == 0:
            raise serializers.ValidationError("Adjustment delta must be non-zero.")
        return value


class InventoryTransactionSerializer(serializers.ModelSerializer):
    lab_name = serializers.CharField(source="lab_stock.lab.name", read_only=True, default=None)
    component_name = serializers.SerializerMethodField()
    equipment_asset_tag = serializers.CharField(source="equipment_unit.asset_tag", read_only=True, default=None)
    transaction_type_display = serializers.CharField(source="get_transaction_type_display", read_only=True)
    performed_by_name = serializers.SerializerMethodField()

    class Meta:
        model = InventoryTransaction
        fields = (
            "id",
            "lab_stock",
            "lab_name",
            "equipment_unit",
            "equipment_asset_tag",
            "component_name",
            "transaction_type",
            "transaction_type_display",
            "quantity_delta",
            "reason",
            "performed_by",
            "performed_by_name",
            "related_loan_item",
            "occurred_at",
        )
        read_only_fields = fields

    def get_component_name(self, obj) -> str:
        if obj.lab_stock:
            return obj.lab_stock.component.name
        if obj.equipment_unit:
            return obj.equipment_unit.component.name
        return "Unknown"

    def get_performed_by_name(self, obj) -> str:
        if not obj.performed_by:
            return "System"
        name = f"{obj.performed_by.first_name} {obj.performed_by.last_name}".strip()
        return name if name else obj.performed_by.username


class UserManagementSerializer(serializers.ModelSerializer):
    role_display = serializers.CharField(source="get_role_display", read_only=True)

    class Meta:
        model = User
        fields = (
            "id",
            "username",
            "email",
            "first_name",
            "last_name",
            "role",
            "role_display",
            "institutional_id",
            "is_active",
            "date_joined",
        )
        read_only_fields = ("id", "username", "date_joined", "role_display")


class EquipmentUnitSerializer(serializers.ModelSerializer):
    lab_name = serializers.CharField(source="lab.name", read_only=True)
    component_name = serializers.CharField(source="component.name", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = EquipmentUnit
        fields = (
            "id",
            "component",
            "component_name",
            "lab",
            "lab_name",
            "asset_tag",
            "serial_number",
            "status",
            "status_display",
            "condition_notes",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("created_at", "updated_at")


class CourseSerializer(serializers.ModelSerializer):
    class Meta:
        model = Course
        fields = ("id", "code", "name", "created_at", "updated_at")
        read_only_fields = ("created_at", "updated_at")


class LabSessionSerializer(serializers.ModelSerializer):
    course_code = serializers.CharField(source="course.code", read_only=True)
    course_name = serializers.CharField(source="course.name", read_only=True)
    lab_name = serializers.CharField(source="lab.name", read_only=True)
    faculty_name = serializers.CharField(source="faculty.get_full_name", read_only=True)

    class Meta:
        model = LabSession
        fields = (
            "id",
            "course",
            "course_code",
            "course_name",
            "lab",
            "lab_name",
            "faculty",
            "faculty_name",
            "starts_at",
            "ends_at",
            "expected_students",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("created_at", "updated_at")


class BorrowingPolicySerializer(serializers.ModelSerializer):
    role_display = serializers.CharField(source="get_role_display", read_only=True)

    class Meta:
        model = BorrowingPolicy
        fields = (
            "id",
            "name",
            "role",
            "role_display",
            "max_loan_days",
            "max_quantity_per_request",
            "max_renewals",
            "overdue_grace_hours",
            "overdue_fine_per_day",
            "max_overdue_fine",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("created_at", "updated_at")


class PriorityRuleSerializer(serializers.ModelSerializer):
    class Meta:
        model = PriorityRule
        fields = ("id", "code", "description", "priority_level", "is_active", "created_at", "updated_at")
        read_only_fields = ("created_at", "updated_at")


# --- Phase 3: Borrowing Request, Reservation & Loan Serializers ---

class RequestItemCreateSerializer(serializers.Serializer):
    component = serializers.PrimaryKeyRelatedField(queryset=Component.objects.filter(is_active=True))
    requested_quantity = serializers.IntegerField(min_value=1)


class RequestItemSerializer(serializers.ModelSerializer):
    component_name = serializers.CharField(source="component.name", read_only=True)
    component_sku = serializers.CharField(source="component.sku", read_only=True)
    component_tracking_mode = serializers.CharField(source="component.tracking_mode", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = RequestItem
        fields = (
            "id",
            "component",
            "component_name",
            "component_sku",
            "component_tracking_mode",
            "requested_quantity",
            "approved_quantity",
            "status",
            "status_display",
            "decision_note",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("approved_quantity", "status", "decision_note", "created_at", "updated_at")


class BorrowRequestCreateSerializer(serializers.ModelSerializer):
    items = RequestItemCreateSerializer(many=True, write_only=True)

    class Meta:
        model = BorrowRequest
        fields = (
            "id",
            "lab",
            "purpose",
            "purpose_description",
            "needed_by",
            "lab_session",
            "items",
        )

    def validate_lab(self, value):
        if not value.is_active:
            raise serializers.ValidationError("Selected lab is inactive.")
        return value

    def validate(self, attrs):
        items_data = attrs.get("items", [])
        if not items_data:
            raise serializers.ValidationError({"items": "At least one item must be requested."})

        lab = attrs.get("lab")
        lab_session = attrs.get("lab_session")
        if lab_session and lab_session.lab != lab:
            raise serializers.ValidationError({"lab_session": "Selected lab session does not belong to the requested lab."})

        # Ensure no duplicate components in the same request
        seen_components = set()
        total_quantity = 0

        for item in items_data:
            comp = item["component"]
            if comp.id in seen_components:
                raise serializers.ValidationError(
                    {"items": f"Duplicate component '{comp.name}' in request. Each component must be a single line item."}
                )
            seen_components.add(comp.id)
            total_quantity += item["requested_quantity"]

            # Validate component is stocked in this lab
            if comp.tracking_mode == Component.TrackingMode.BULK:
                if not LabStock.objects.filter(lab=lab, component=comp).exists():
                    raise serializers.ValidationError(
                        {"items": f"Component '{comp.name}' is not stocked in '{lab.name}'."}
                    )
            else:
                if not EquipmentUnit.objects.filter(lab=lab, component=comp).exists():
                    raise serializers.ValidationError(
                        {"items": f"Component '{comp.name}' has no registered equipment in '{lab.name}'."}
                    )

        # Validate policy limits for requester's role
        user = self.context["request"].user
        policy = BorrowingPolicy.objects.filter(role=user.role, is_active=True).first()
        if not policy:
            raise serializers.ValidationError(
                {"policy": f"No active borrowing policy configured for role '{user.role}'."}
            )

        if total_quantity > policy.max_quantity_per_request:
            raise serializers.ValidationError(
                {"items": f"Total requested quantity ({total_quantity}) exceeds policy maximum ({policy.max_quantity_per_request}) for {user.role}s."}
            )

        attrs["_policy"] = policy
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        items_data = validated_data.pop("items")
        policy = validated_data.pop("_policy")
        requester = self.context["request"].user

        borrow_request = BorrowRequest.objects.create(
            requester=requester,
            policy=policy,
            policy_max_loan_days=policy.max_loan_days,
            policy_max_quantity=policy.max_quantity_per_request,
            policy_max_renewals=policy.max_renewals,
            policy_overdue_grace_hours=policy.overdue_grace_hours,
            policy_overdue_fine_per_day=policy.overdue_fine_per_day,
            policy_max_overdue_fine=policy.max_overdue_fine,
            status=BorrowRequest.Status.SUBMITTED,
            **validated_data
        )

        for item_data in items_data:
            RequestItem.objects.create(
                borrow_request=borrow_request,
                component=item_data["component"],
                requested_quantity=item_data["requested_quantity"],
                approved_quantity=0,
                status=RequestItem.Status.PENDING,
            )

        return borrow_request


class BorrowRequestListSerializer(serializers.ModelSerializer):
    requester_name = serializers.CharField(source="requester.get_full_name", read_only=True)
    requester_username = serializers.CharField(source="requester.username", read_only=True)
    lab_name = serializers.CharField(source="lab.name", read_only=True)
    purpose_display = serializers.CharField(source="get_purpose_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    total_items_count = serializers.IntegerField(source="items.count", read_only=True)
    items = RequestItemSerializer(many=True, read_only=True)
    loan_id = serializers.IntegerField(source="loan.id", read_only=True, default=None)

    class Meta:
        model = BorrowRequest
        fields = (
            "id",
            "requester",
            "requester_username",
            "requester_name",
            "lab",
            "lab_name",
            "purpose",
            "purpose_display",
            "purpose_description",
            "status",
            "status_display",
            "submitted_at",
            "needed_by",
            "total_items_count",
            "items",
            "reviewed_at",
            "review_note",
            "loan_id",
        )


class BorrowRequestDetailSerializer(serializers.ModelSerializer):
    requester_username = serializers.CharField(source="requester.username", read_only=True)
    requester_name = serializers.CharField(source="requester.get_full_name", read_only=True)
    requester_role = serializers.CharField(source="requester.role", read_only=True)
    lab_name = serializers.CharField(source="lab.name", read_only=True)
    purpose_display = serializers.CharField(source="get_purpose_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    reviewed_by_name = serializers.CharField(source="reviewed_by.get_full_name", read_only=True)
    items = RequestItemSerializer(many=True, read_only=True)
    loan_id = serializers.IntegerField(source="loan.id", read_only=True, default=None)

    class Meta:
        model = BorrowRequest
        fields = (
            "id",
            "requester",
            "requester_username",
            "requester_name",
            "requester_role",
            "lab",
            "lab_name",
            "policy",
            "lab_session",
            "purpose",
            "purpose_display",
            "purpose_description",
            "needed_by",
            "status",
            "status_display",
            "submitted_at",
            "reviewed_by",
            "reviewed_by_name",
            "reviewed_at",
            "review_note",
            "policy_max_loan_days",
            "policy_max_quantity",
            "items",
            "loan_id",
        )


class ItemDecisionSerializer(serializers.Serializer):
    item_id = serializers.IntegerField()
    approved_quantity = serializers.IntegerField(min_value=0)
    decision_note = serializers.CharField(required=False, allow_blank=True, default="")
    unit_ids = serializers.ListField(
        child=serializers.IntegerField(), required=False, allow_empty=True, default=list
    )


class BorrowRequestApproveSerializer(serializers.Serializer):
    review_note = serializers.CharField(required=False, allow_blank=True, default="")
    items = ItemDecisionSerializer(many=True, required=False)


class BorrowRequestRejectSerializer(serializers.Serializer):
    review_note = serializers.CharField(required=True, min_length=1)


# --- Loan Representation Serializers ---

class LoanEquipmentSerializer(serializers.ModelSerializer):
    asset_tag = serializers.CharField(source="equipment_unit.asset_tag", read_only=True)
    serial_number = serializers.CharField(source="equipment_unit.serial_number", read_only=True)

    class Meta:
        model = LoanEquipment
        fields = (
            "id",
            "equipment_unit",
            "asset_tag",
            "serial_number",
            "assigned_at",
            "returned_at",
            "condition_on_issue",
            "condition_on_return",
        )


class LoanItemDetailSerializer(serializers.ModelSerializer):
    component_name = serializers.CharField(source="component.name", read_only=True)
    component_sku = serializers.CharField(source="component.sku", read_only=True)
    equipment_assignments = LoanEquipmentSerializer(many=True, read_only=True)
    return_status_display = serializers.CharField(source="get_return_status_display", read_only=True)

    class Meta:
        model = LoanItem
        fields = (
            "id",
            "request_item",
            "component_name",
            "component_sku",
            "quantity_issued",
            "quantity_returned",
            "quantity_damaged",
            "quantity_lost",
            "due_at",
            "renewal_count",
            "return_status",
            "return_status_display",
            "equipment_assignments",
        )


class LoanDetailSerializer(serializers.ModelSerializer):
    borrow_request_id = serializers.IntegerField(source="borrow_request.id", read_only=True)
    requester_name = serializers.CharField(source="borrow_request.requester.get_full_name", read_only=True)
    issued_by_name = serializers.CharField(source="issued_by.get_full_name", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    items = serializers.SerializerMethodField()

    class Meta:
        model = Loan
        fields = (
            "id",
            "borrow_request_id",
            "requester_name",
            "issued_by",
            "issued_by_name",
            "issued_at",
            "status",
            "status_display",
            "issue_note",
            "items",
            "created_at",
        )

    def get_items(self, obj):
        loan_items = LoanItem.objects.filter(request_item__borrow_request=obj.borrow_request)
        return LoanItemDetailSerializer(loan_items, many=True).data


# --- Phase 4: Returns, Inspections, Damage Reports, Fines & Disputes Serializers ---

class LoanReturnItemInputSerializer(serializers.Serializer):
    loan_item_id = serializers.IntegerField(required=True)
    quantity_returned = serializers.IntegerField(default=0, min_value=0)
    quantity_damaged = serializers.IntegerField(default=0, min_value=0)
    quantity_lost = serializers.IntegerField(default=0, min_value=0)
    returned_unit_ids = serializers.ListField(
        child=serializers.IntegerField(), required=False, default=list
    )
    damaged_unit_ids = serializers.ListField(
        child=serializers.IntegerField(), required=False, default=list
    )
    lost_unit_ids = serializers.ListField(
        child=serializers.IntegerField(), required=False, default=list
    )
    return_note = serializers.CharField(required=False, allow_blank=True, default="")


class LoanReturnInputSerializer(serializers.Serializer):
    items = LoanReturnItemInputSerializer(many=True, required=False)
    loan_item_id = serializers.IntegerField(required=False)
    quantity_returned = serializers.IntegerField(required=False, default=0, min_value=0)
    quantity_damaged = serializers.IntegerField(required=False, default=0, min_value=0)
    quantity_lost = serializers.IntegerField(required=False, default=0, min_value=0)
    returned_unit_ids = serializers.ListField(
        child=serializers.IntegerField(), required=False, default=list
    )
    damaged_unit_ids = serializers.ListField(
        child=serializers.IntegerField(), required=False, default=list
    )
    lost_unit_ids = serializers.ListField(
        child=serializers.IntegerField(), required=False, default=list
    )
    return_note = serializers.CharField(required=False, allow_blank=True, default="")

    def validate(self, attrs):
        items = attrs.get("items")
        if not items:
            loan_item_id = attrs.get("loan_item_id")
            if not loan_item_id:
                raise serializers.ValidationError("Either 'items' list or 'loan_item_id' must be provided.")
            attrs["items"] = [
                {
                    "loan_item_id": loan_item_id,
                    "quantity_returned": attrs.get("quantity_returned", 0),
                    "quantity_damaged": attrs.get("quantity_damaged", 0),
                    "quantity_lost": attrs.get("quantity_lost", 0),
                    "returned_unit_ids": attrs.get("returned_unit_ids", []),
                    "damaged_unit_ids": attrs.get("damaged_unit_ids", []),
                    "lost_unit_ids": attrs.get("lost_unit_ids", []),
                    "return_note": attrs.get("return_note", ""),
                }
            ]
        for it in attrs["items"]:
            if it["quantity_returned"] == 0 and it["quantity_lost"] == 0:
                raise serializers.ValidationError("At least one unit must be returned or reported lost per line item.")
            if it["quantity_damaged"] > it["quantity_returned"]:
                raise serializers.ValidationError("Damaged quantity cannot exceed returned quantity.")
        return attrs


class InspectionSerializer(serializers.ModelSerializer):
    inspected_by_name = serializers.CharField(source="inspected_by.get_full_name", read_only=True)
    inspected_by_username = serializers.CharField(source="inspected_by.username", read_only=True)
    stage_display = serializers.CharField(source="get_stage_display", read_only=True)
    equipment_tag = serializers.CharField(source="equipment_unit.asset_tag", read_only=True)
    component_name = serializers.SerializerMethodField()

    class Meta:
        model = Inspection
        fields = (
            "id",
            "loan_item",
            "equipment_unit",
            "equipment_tag",
            "component_name",
            "inspected_by",
            "inspected_by_name",
            "inspected_by_username",
            "stage",
            "stage_display",
            "condition",
            "notes",
            "inspected_at",
        )
        read_only_fields = ("id", "inspected_by", "inspected_by_name", "inspected_by_username", "inspected_at")

    def get_component_name(self, obj) -> str:
        if obj.loan_item:
            return obj.loan_item.component.name
        if obj.equipment_unit:
            return obj.equipment_unit.component.name
        return ""

    def validate(self, attrs):
        loan_item = attrs.get("loan_item")
        equipment_unit = attrs.get("equipment_unit")
        if (loan_item is None and equipment_unit is None) or (loan_item is not None and equipment_unit is not None):
            raise serializers.ValidationError("Exactly one of 'loan_item' or 'equipment_unit' must be specified.")
        return attrs


class DamageReportSerializer(serializers.ModelSerializer):
    reported_by_name = serializers.CharField(source="reported_by.get_full_name", read_only=True)
    reported_by_username = serializers.CharField(source="reported_by.username", read_only=True)
    resolved_by_name = serializers.CharField(source="resolved_by.get_full_name", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    equipment_tag = serializers.CharField(source="equipment_unit.asset_tag", read_only=True)
    component_name = serializers.SerializerMethodField()
    borrower_id = serializers.SerializerMethodField()
    borrower_username = serializers.SerializerMethodField()
    borrower_name = serializers.SerializerMethodField()
    loan_id = serializers.SerializerMethodField()
    borrow_request_id = serializers.SerializerMethodField()
    fine_id = serializers.SerializerMethodField()
    fine_amount = serializers.SerializerMethodField()
    fine_status = serializers.SerializerMethodField()

    class Meta:
        model = DamageReport
        fields = (
            "id",
            "loan_item",
            "equipment_unit",
            "equipment_tag",
            "component_name",
            "borrower_id",
            "borrower_username",
            "borrower_name",
            "loan_id",
            "borrow_request_id",
            "reported_by",
            "reported_by_name",
            "reported_by_username",
            "description",
            "status",
            "status_display",
            "resolution_note",
            "resolved_by",
            "resolved_by_name",
            "resolved_at",
            "fine_id",
            "fine_amount",
            "fine_status",
            "created_at",
        )
        read_only_fields = (
            "id",
            "reported_by",
            "reported_by_name",
            "reported_by_username",
            "status",
            "status_display",
            "resolution_note",
            "resolved_by",
            "resolved_by_name",
            "resolved_at",
            "created_at",
        )

    def _get_loan_item(self, obj):
        if obj.loan_item:
            return obj.loan_item
        if obj.equipment_unit:
            assignment = obj.equipment_unit.loan_assignments.order_by("-assigned_at").first()
            if assignment:
                return assignment.loan_item
        return None

    def get_borrower_id(self, obj) -> int | None:
        li = self._get_loan_item(obj)
        return li.request_item.borrow_request.requester_id if li else None

    def get_borrower_username(self, obj) -> str | None:
        li = self._get_loan_item(obj)
        return li.request_item.borrow_request.requester.username if li else None

    def get_borrower_name(self, obj) -> str | None:
        li = self._get_loan_item(obj)
        return li.request_item.borrow_request.requester.get_full_name() if li else None

    def get_loan_id(self, obj) -> int | None:
        li = self._get_loan_item(obj)
        if li:
            loan = getattr(li.request_item.borrow_request, "loan", None)
            return loan.id if loan else None
        return None

    def get_borrow_request_id(self, obj) -> int | None:
        li = self._get_loan_item(obj)
        return li.request_item.borrow_request_id if li else None

    def _get_fine(self, obj):
        key = f"DAMAGE-REPORT-{obj.id}"
        fine = Fine.objects.filter(idempotency_key=key).first()
        if not fine:
            li = self._get_loan_item(obj)
            if li:
                fine = li.fines.filter(fine_type=Fine.FineType.DAMAGE).first()
        return fine

    def get_fine_id(self, obj) -> int | None:
        fine = self._get_fine(obj)
        return fine.id if fine else None

    def get_fine_amount(self, obj) -> str | None:
        fine = self._get_fine(obj)
        return str(fine.amount) if fine else None

    def get_fine_status(self, obj) -> str | None:
        fine = self._get_fine(obj)
        return fine.status if fine else None

    def get_component_name(self, obj) -> str:
        if obj.loan_item:
            return obj.loan_item.component.name
        if obj.equipment_unit:
            return obj.equipment_unit.component.name
        return ""

    def validate(self, attrs):
        loan_item = attrs.get("loan_item")
        equipment_unit = attrs.get("equipment_unit")
        if (loan_item is None and equipment_unit is None) or (loan_item is not None and equipment_unit is not None):
            raise serializers.ValidationError("Exactly one of 'loan_item' or 'equipment_unit' must be specified.")
        return attrs


class DamageReportResolveSerializer(serializers.Serializer):
    status = serializers.ChoiceField(
        choices=[
            DamageReport.Status.UNDER_REVIEW,
            DamageReport.Status.CONFIRMED,
            DamageReport.Status.DISMISSED,
        ]
    )
    resolution_note = serializers.CharField(required=True, min_length=1)


class DamageFineAssessInputSerializer(serializers.Serializer):
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.00"), required=True)
    reason = serializers.CharField(required=True, min_length=3, allow_blank=False)


class FineSerializer(serializers.ModelSerializer):
    fine_type_display = serializers.CharField(source="get_fine_type_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    assessed_by_name = serializers.CharField(source="assessed_by.get_full_name", read_only=True)
    recipient_id = serializers.IntegerField(source="recipient.id", read_only=True)
    recipient_username = serializers.CharField(source="recipient.username", read_only=True)
    recipient_name = serializers.CharField(source="recipient.get_full_name", read_only=True)
    component_name = serializers.CharField(source="loan_item.component.name", read_only=True)
    loan_id = serializers.SerializerMethodField()
    borrow_request_id = serializers.IntegerField(source="loan_item.request_item.borrow_request.id", read_only=True)
    damage_report_id = serializers.SerializerMethodField()

    def get_loan_id(self, obj) -> int | None:
        loan = getattr(obj.loan_item.request_item.borrow_request, "loan", None)
        return loan.id if loan else None

    def get_damage_report_id(self, obj) -> int | None:
        if obj.idempotency_key and obj.idempotency_key.startswith("DAMAGE-REPORT-"):
            try:
                return int(obj.idempotency_key.replace("DAMAGE-REPORT-", ""))
            except (ValueError, TypeError):
                pass
        dr = obj.loan_item.damage_reports.first()
        return dr.id if dr else None

    class Meta:
        model = Fine
        fields = (
            "id",
            "loan_item",
            "loan_id",
            "borrow_request_id",
            "damage_report_id",
            "component_name",
            "fine_type",
            "fine_type_display",
            "amount",
            "status",
            "status_display",
            "reason",
            "assessed_by",
            "assessed_by_name",
            "recipient_id",
            "recipient_username",
            "recipient_name",
            "billing_period_start",
            "billing_period_end",
            "idempotency_key",
            "assessed_at",
            "resolved_at",
        )
        read_only_fields = fields


class DisputeCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Dispute
        fields = ("id", "fine", "description")

    def validate_fine(self, value):
        user = self.context["request"].user
        if value.recipient != user and not (user.role == User.Role.ADMIN or user.is_superuser):
            raise serializers.ValidationError("You can only raise disputes against fines issued to you.")
        if value.status != Fine.Status.OPEN:
            raise serializers.ValidationError(
                f"Cannot dispute fine in status '{value.status}'. Only OPEN fines can be disputed."
            )
        if Dispute.objects.filter(
            fine=value, status__in=[Dispute.Status.OPEN, Dispute.Status.UNDER_REVIEW]
        ).exists():
            raise serializers.ValidationError("An active dispute is already open for this fine.")
        return value

    def create(self, validated_data):
        user = self.context["request"].user
        fine = validated_data["fine"]
        dispute = Dispute.objects.create(
            fine=fine,
            raised_by=user,
            description=validated_data["description"],
            status=Dispute.Status.OPEN,
        )
        fine.status = Fine.Status.DISPUTED
        fine.save(update_fields=["status", "updated_at"])
        return dispute


class DisputeSerializer(serializers.ModelSerializer):
    raised_by_name = serializers.CharField(source="raised_by.get_full_name", read_only=True)
    raised_by_username = serializers.CharField(source="raised_by.username", read_only=True)
    resolved_by_name = serializers.CharField(source="resolved_by.get_full_name", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    fine_details = FineSerializer(source="fine", read_only=True)

    class Meta:
        model = Dispute
        fields = (
            "id",
            "fine",
            "fine_details",
            "raised_by",
            "raised_by_username",
            "raised_by_name",
            "description",
            "status",
            "status_display",
            "resolved_by",
            "resolved_by_name",
            "resolution_note",
            "resolved_at",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "fine",
            "fine_details",
            "raised_by",
            "raised_by_username",
            "raised_by_name",
            "status",
            "status_display",
            "resolved_by",
            "resolved_by_name",
            "resolution_note",
            "resolved_at",
            "created_at",
            "updated_at",
        )


class DisputeResolveSerializer(serializers.Serializer):
    status = serializers.ChoiceField(
        choices=[Dispute.Status.UPHELD, Dispute.Status.REJECTED]
    )
    resolution_note = serializers.CharField(required=True, min_length=1)
