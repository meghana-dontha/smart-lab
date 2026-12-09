from django.db import models, transaction
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils import timezone
from rest_framework import generics, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from .models import (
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
    PriorityRule,
    RequestItem,
    User,
)
from .permissions import (
    CanCreateBorrowRequest,
    IsAdminOrReadOnly,
    IsAdminUserRole,
    IsAuthorizedFacultyOrAdmin,
    IsOwnerOrAdmin,
    IsStaffOrReadOnly,
)
from .serializers import (
    BorrowingPolicySerializer,
    BorrowRequestApproveSerializer,
    BorrowRequestCreateSerializer,
    BorrowRequestDetailSerializer,
    BorrowRequestListSerializer,
    BorrowRequestRejectSerializer,
    ComponentSerializer,
    CourseSerializer,
    CustomTokenObtainPairSerializer,
    DamageFineAssessInputSerializer,
    DamageReportResolveSerializer,
    DamageReportSerializer,
    DisputeCreateSerializer,
    DisputeResolveSerializer,
    DisputeSerializer,
    EquipmentUnitSerializer,
    FineSerializer,
    InspectionSerializer,
    InventoryTransactionSerializer,
    LabSerializer,
    LabSessionSerializer,
    LabStockAdjustmentSerializer,
    LabStockSerializer,
    LoanDetailSerializer,
    LoanItemDetailSerializer,
    LoanReturnInputSerializer,
    LoanReturnItemInputSerializer,
    PriorityRuleSerializer,
    UserManagementSerializer,
    UserProfileSerializer,
    UserRegistrationSerializer,
)
from .services import (
    adjust_lab_stock,
    assess_damage_fine,
    issue_loan,
    process_return,
    reserve_bulk_stock,
    reserve_equipment_units,
    retire_equipment_unit,
)


# --- Phase 1: Authentication Views ---

class UserRegistrationView(generics.CreateAPIView):
    """
    Public API endpoint to register a new Student or Faculty user.
    """
    queryset = User.objects.all()
    serializer_class = UserRegistrationSerializer
    permission_classes = [AllowAny]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        profile = UserProfileSerializer(user).data
        return Response(
            {
                "message": "User registered successfully.",
                "user": profile,
            },
            status=status.HTTP_201_CREATED,
        )


class CustomTokenObtainPairView(TokenObtainPairView):
    """
    API endpoint to obtain JWT access and refresh token pair along with user profile info.
    """
    serializer_class = CustomTokenObtainPairSerializer
    permission_classes = [AllowAny]


class UserProfileView(APIView):
    """
    Protected API endpoint to retrieve current authenticated user profile.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request):
        serializer = UserProfileSerializer(request.user)
        return Response(serializer.data, status=status.HTTP_200_OK)


# --- Phase 2: Master Data & Catalogue ViewSets ---

class LabViewSet(viewsets.ModelViewSet):
    queryset = Lab.objects.all().order_by("name")
    serializer_class = LabSerializer
    permission_classes = [IsAuthenticated, IsAdminOrReadOnly]

    def get_queryset(self):
        queryset = super().get_queryset()
        is_active = self.request.query_params.get("is_active")
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active.lower() in ("true", "1"))
        return queryset


class ComponentViewSet(viewsets.ModelViewSet):
    queryset = Component.objects.all().order_by("name")
    serializer_class = ComponentSerializer
    permission_classes = [IsAuthenticated, IsAdminOrReadOnly]

    def get_queryset(self):
        queryset = super().get_queryset()
        category = self.request.query_params.get("category")
        tracking_mode = self.request.query_params.get("tracking_mode")
        is_active = self.request.query_params.get("is_active")
        search = self.request.query_params.get("search")

        if category:
            queryset = queryset.filter(category__iexact=category)
        if tracking_mode:
            queryset = queryset.filter(tracking_mode=tracking_mode.upper())
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active.lower() in ("true", "1"))
        if search:
            queryset = queryset.filter(name__icontains=search) | queryset.filter(sku__icontains=search)
        return queryset


class LabStockViewSet(viewsets.ModelViewSet):
    queryset = LabStock.objects.select_related("lab", "component").all().order_by("lab__name", "component__name")
    serializer_class = LabStockSerializer
    permission_classes = [IsAuthenticated, IsAdminOrReadOnly]

    def get_queryset(self):
        queryset = super().get_queryset()
        lab_id = self.request.query_params.get("lab") or self.request.query_params.get("lab_id")
        component_id = self.request.query_params.get("component") or self.request.query_params.get("component_id")

        if lab_id:
            queryset = queryset.filter(lab_id=lab_id)
        if component_id:
            queryset = queryset.filter(component_id=component_id)
        return queryset

    def perform_create(self, serializer):
        stock = serializer.save()
        if stock.total_quantity > 0:
            InventoryTransaction.objects.create(
                lab_stock=stock,
                transaction_type=InventoryTransaction.TransactionType.RECEIPT,
                quantity_delta=stock.total_quantity,
                reason="Initial lab stock assignment",
                performed_by=self.request.user,
            )

    @action(detail=True, methods=["post"], permission_classes=[IsAuthenticated, IsAdminUserRole], url_path="adjust")
    def adjust(self, request, pk=None):
        lab_stock = self.get_object()
        serializer = LabStockAdjustmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            updated_stock, tx = adjust_lab_stock(
                lab_stock=lab_stock,
                quantity_delta=serializer.validated_data["quantity_delta"],
                transaction_type=serializer.validated_data["transaction_type"],
                reason=serializer.validated_data["reason"],
                performed_by=request.user,
            )
        except DjangoValidationError as exc:
            raise ValidationError(detail={"error": exc.messages if hasattr(exc, "messages") else str(exc)})

        return Response(
            {
                "message": "Stock adjusted successfully.",
                "stock": LabStockSerializer(updated_stock).data,
                "transaction": InventoryTransactionSerializer(tx).data,
            },
            status=status.HTTP_200_OK,
        )


class EquipmentUnitViewSet(viewsets.ModelViewSet):
    queryset = EquipmentUnit.objects.select_related("lab", "component").all().order_by("asset_tag")
    serializer_class = EquipmentUnitSerializer
    permission_classes = [IsAuthenticated, IsAdminOrReadOnly]

    def get_queryset(self):
        queryset = super().get_queryset()
        lab_id = self.request.query_params.get("lab") or self.request.query_params.get("lab_id")
        component_id = self.request.query_params.get("component") or self.request.query_params.get("component_id")
        status_param = self.request.query_params.get("status")

        if lab_id:
            queryset = queryset.filter(lab_id=lab_id)
        if component_id:
            queryset = queryset.filter(component_id=component_id)
        if status_param:
            queryset = queryset.filter(status=status_param.upper())
        return queryset

    @action(detail=True, methods=["post"], permission_classes=[IsAuthenticated, IsAdminUserRole], url_path="retire")
    def retire(self, request, pk=None):
        equipment_unit = self.get_object()
        reason = request.data.get("reason", "Unit retired by administrator")
        try:
            retired_unit, tx = retire_equipment_unit(
                equipment_unit=equipment_unit,
                reason=reason,
                performed_by=request.user,
            )
        except DjangoValidationError as exc:
            raise ValidationError(detail={"error": exc.messages if hasattr(exc, "messages") else str(exc)})

        return Response(
            {
                "message": "Equipment unit retired successfully.",
                "equipment": EquipmentUnitSerializer(retired_unit).data,
                "transaction": InventoryTransactionSerializer(tx).data,
            },
            status=status.HTTP_200_OK,
        )


class CourseViewSet(viewsets.ModelViewSet):
    queryset = Course.objects.all().order_by("code")
    serializer_class = CourseSerializer
    permission_classes = [IsAuthenticated, IsAdminOrReadOnly]

    def get_queryset(self):
        queryset = super().get_queryset()
        search = self.request.query_params.get("search")
        if search:
            queryset = queryset.filter(code__icontains=search) | queryset.filter(name__icontains=search)
        return queryset


class LabSessionViewSet(viewsets.ModelViewSet):
    queryset = LabSession.objects.select_related("course", "lab", "faculty").all().order_by("starts_at")
    serializer_class = LabSessionSerializer
    permission_classes = [IsAuthenticated, IsAdminOrReadOnly]

    def get_queryset(self):
        queryset = super().get_queryset()
        lab_id = self.request.query_params.get("lab") or self.request.query_params.get("lab_id")
        course_id = self.request.query_params.get("course") or self.request.query_params.get("course_id")
        faculty_id = self.request.query_params.get("faculty") or self.request.query_params.get("faculty_id")

        if lab_id:
            queryset = queryset.filter(lab_id=lab_id)
        if course_id:
            queryset = queryset.filter(course_id=course_id)
        if faculty_id:
            queryset = queryset.filter(faculty_id=faculty_id)
        return queryset


class BorrowingPolicyViewSet(viewsets.ModelViewSet):
    queryset = BorrowingPolicy.objects.all().order_by("role", "name")
    serializer_class = BorrowingPolicySerializer
    permission_classes = [IsAuthenticated, IsAdminOrReadOnly]

    def get_queryset(self):
        queryset = super().get_queryset()
        role = self.request.query_params.get("role")
        is_active = self.request.query_params.get("is_active")
        if role:
            queryset = queryset.filter(role=role.upper())
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active.lower() in ("true", "1"))
        return queryset


class PriorityRuleViewSet(viewsets.ModelViewSet):
    queryset = PriorityRule.objects.all().order_by("priority_level", "code")
    serializer_class = PriorityRuleSerializer
    permission_classes = [IsAuthenticated, IsAdminOrReadOnly]

    def get_queryset(self):
        queryset = super().get_queryset()
        is_active = self.request.query_params.get("is_active")
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active.lower() in ("true", "1"))
        return queryset


# --- Phase 3: Borrowing Request & Workflow ViewSet ---

class BorrowRequestViewSet(viewsets.ModelViewSet):
    """
    API endpoint for Borrowing Requests:
    - Students create, view, and cancel their requests.
    - Authorized Faculty and Admins review, approve, reject, and issue loans.
    """
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        queryset = BorrowRequest.objects.filter(is_deleted=False).select_related(
            "requester", "lab", "policy", "lab_session", "reviewed_by"
        ).prefetch_related("items__component")

        # Admin sees all labs; Faculty sees only assigned labs; Students see only their own requests
        if user.role == User.Role.ADMIN or user.is_superuser:
            pass
        elif user.role == User.Role.FACULTY:
            if self.action in ["list", "retrieve"]:
                assigned_lab_ids = LabSession.objects.filter(faculty=user).values_list("lab_id", flat=True)
                queryset = queryset.filter(lab_id__in=assigned_lab_ids)
        else:
            queryset = queryset.filter(requester=user)

        # Filters
        status_param = self.request.query_params.get("status")
        lab_id = self.request.query_params.get("lab") or self.request.query_params.get("lab_id")
        if status_param:
            queryset = queryset.filter(status=status_param.upper())
        if lab_id:
            queryset = queryset.filter(lab_id=lab_id)

        return queryset.distinct().order_by("-submitted_at")

    def get_permissions(self):
        if self.action == "create":
            return [IsAuthenticated(), CanCreateBorrowRequest()]
        return super().get_permissions()

    def get_serializer_class(self):
        if self.action == "create":
            return BorrowRequestCreateSerializer
        elif self.action in ["retrieve"]:
            return BorrowRequestDetailSerializer
        elif self.action == "approve":
            return BorrowRequestApproveSerializer
        elif self.action == "reject":
            return BorrowRequestRejectSerializer
        return BorrowRequestListSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        borrow_request = serializer.save()
        detail_serializer = BorrowRequestDetailSerializer(borrow_request)
        return Response(detail_serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="cancel", url_name="cancel")
    @transaction.atomic
    def cancel(self, request, pk=None):
        borrow_request = self.get_object()

        # Authorization: Only requester or admin can cancel
        if borrow_request.requester != request.user and not (
            request.user.role == User.Role.ADMIN or request.user.is_superuser
        ):
            raise PermissionDenied("You do not have permission to cancel this request.")

        # State check
        if borrow_request.status not in [
            BorrowRequest.Status.SUBMITTED,
            BorrowRequest.Status.UNDER_REVIEW,
            BorrowRequest.Status.PARTIALLY_APPROVED,
            BorrowRequest.Status.APPROVED,
        ]:
            raise ValidationError(
                f"Cannot cancel request in status '{borrow_request.status}'."
            )

        now = timezone.now()

        # Release active reservations
        BulkReservation.objects.filter(
            request_item__borrow_request=borrow_request,
            status=BulkReservation.Status.ACTIVE,
        ).update(status=BulkReservation.Status.RELEASED, released_at=now)

        active_unit_res = EquipmentReservation.objects.filter(
            request_item__borrow_request=borrow_request,
            status=EquipmentReservation.Status.ACTIVE,
        )
        for res in active_unit_res:
            res.status = EquipmentReservation.Status.RELEASED
            res.released_at = now
            res.save(update_fields=["status", "released_at", "updated_at"])

            unit = res.equipment_unit
            if unit.status == EquipmentUnit.Status.RESERVED:
                unit.status = EquipmentUnit.Status.AVAILABLE
                unit.save(update_fields=["status", "updated_at"])

        # Update items & request status
        borrow_request.items.filter(
            status__in=[RequestItem.Status.PENDING, RequestItem.Status.APPROVED]
        ).update(status=RequestItem.Status.CANCELLED)

        borrow_request.status = BorrowRequest.Status.CANCELLED
        borrow_request.save(update_fields=["status", "updated_at"])

        return Response(
            {"message": "Borrow request cancelled successfully.", "status": borrow_request.status},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="approve", url_name="approve", permission_classes=[IsAuthenticated, IsAuthorizedFacultyOrAdmin])
    @transaction.atomic
    def approve(self, request, pk=None):
        borrow_request = self.get_object()

        if borrow_request.status not in [BorrowRequest.Status.SUBMITTED, BorrowRequest.Status.UNDER_REVIEW]:
            raise ValidationError(
                f"Cannot approve request in status '{borrow_request.status}'. Request must be SUBMITTED or UNDER_REVIEW."
            )

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        review_note = serializer.validated_data.get("review_note", "")
        item_decisions = serializer.validated_data.get("items", None)

        now = timezone.now()
        approved_count = 0
        rejected_count = 0

        # Map decisions by item ID
        decision_map = {}
        if item_decisions:
            for d in item_decisions:
                decision_map[d["item_id"]] = d

        items = borrow_request.items.select_for_update().all()
        for item in items:
            decision = decision_map.get(item.id)
            if decision:
                qty_approved = decision["approved_quantity"]
                note = decision.get("decision_note", "")
                unit_ids = decision.get("unit_ids", [])
            else:
                qty_approved = item.requested_quantity
                note = "Approved"
                unit_ids = []

            if qty_approved == 0:
                item.status = RequestItem.Status.REJECTED
                item.approved_quantity = 0
                item.decision_note = note
                item.save(update_fields=["status", "approved_quantity", "decision_note", "updated_at"])
                rejected_count += 1
                continue

            if qty_approved > item.requested_quantity:
                raise ValidationError(
                    f"Approved quantity ({qty_approved}) cannot exceed requested quantity ({item.requested_quantity}) for item {item.id}."
                )

            item.approved_quantity = qty_approved
            item.decision_note = note
            item.status = RequestItem.Status.APPROVED
            item.save(update_fields=["status", "approved_quantity", "decision_note", "updated_at"])
            approved_count += 1

            component = item.component
            try:
                if component.tracking_mode == Component.TrackingMode.BULK:
                    reserve_bulk_stock(item, created_by=request.user)
                else:
                    if unit_ids:
                        if len(unit_ids) != len(set(unit_ids)):
                            raise DjangoValidationError(
                                f"Duplicate unit IDs provided for component '{component.name}'."
                            )
                        if len(unit_ids) != qty_approved:
                            raise DjangoValidationError(
                                f"Expected {qty_approved} unit IDs for component '{component.name}', but received {len(unit_ids)}."
                            )
                        units = list(
                            EquipmentUnit.objects.select_for_update().filter(id__in=unit_ids)
                        )
                        if len(units) != len(unit_ids):
                            missing_ids = set(unit_ids) - {u.id for u in units}
                            raise DjangoValidationError(
                                f"Equipment unit(s) {missing_ids} not found."
                            )
                        for u in units:
                            if u.lab_id != borrow_request.lab.id or u.component_id != component.id:
                                raise DjangoValidationError(
                                    f"Unit '{u.asset_tag}' does not match request lab or component."
                                )
                            if u.status != EquipmentUnit.Status.AVAILABLE:
                                raise DjangoValidationError(
                                    f"Unit '{u.asset_tag}' is not available for reservation (status: {u.status})."
                                )
                            if EquipmentReservation.objects.filter(equipment_unit=u, status=EquipmentReservation.Status.ACTIVE).exists():
                                raise DjangoValidationError(
                                    f"Unit '{u.asset_tag}' already has an active reservation."
                                )
                    else:
                        active_res_ids = EquipmentReservation.objects.filter(
                            status=EquipmentReservation.Status.ACTIVE
                        ).values_list("equipment_unit_id", flat=True)
                        active_loan_ids = LoanEquipment.objects.filter(
                            returned_at__isnull=True
                        ).values_list("equipment_unit_id", flat=True)

                        units = list(
                            EquipmentUnit.objects.select_for_update()
                            .filter(
                                lab=borrow_request.lab,
                                component=component,
                                status=EquipmentUnit.Status.AVAILABLE,
                            )
                            .exclude(id__in=active_res_ids)
                            .exclude(id__in=active_loan_ids)[:qty_approved]
                        )
                        if len(units) < qty_approved:
                            raise DjangoValidationError(
                                f"Insufficient available equipment units for '{component.name}' in '{borrow_request.lab.name}'. "
                                f"Required: {qty_approved}, Available: {len(units)}."
                            )
                    reserve_equipment_units(item, units, created_by=request.user)
            except DjangoValidationError as exc:
                raise ValidationError(exc.messages if hasattr(exc, "messages") else str(exc))

        if approved_count > 0 and rejected_count == 0:
            borrow_request.status = BorrowRequest.Status.APPROVED
        elif approved_count > 0 and rejected_count > 0:
            borrow_request.status = BorrowRequest.Status.PARTIALLY_APPROVED
        else:
            borrow_request.status = BorrowRequest.Status.REJECTED

        borrow_request.reviewed_by = request.user
        borrow_request.reviewed_at = now
        borrow_request.review_note = review_note
        borrow_request.save(update_fields=["status", "reviewed_by", "reviewed_at", "review_note", "updated_at"])

        detail_serializer = BorrowRequestDetailSerializer(borrow_request)
        return Response(detail_serializer.data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="reject", url_name="reject", permission_classes=[IsAuthenticated, IsAuthorizedFacultyOrAdmin])
    @transaction.atomic
    def reject(self, request, pk=None):
        borrow_request = self.get_object()

        if borrow_request.status not in [BorrowRequest.Status.SUBMITTED, BorrowRequest.Status.UNDER_REVIEW]:
            raise ValidationError(
                f"Cannot reject request in status '{borrow_request.status}'. Request must be SUBMITTED or UNDER_REVIEW."
            )

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        now = timezone.now()
        review_note = serializer.validated_data["review_note"]

        borrow_request.items.filter(status=RequestItem.Status.PENDING).update(
            status=RequestItem.Status.REJECTED,
            decision_note=review_note,
        )

        borrow_request.status = BorrowRequest.Status.REJECTED
        borrow_request.reviewed_by = request.user
        borrow_request.reviewed_at = now
        borrow_request.review_note = review_note
        borrow_request.save(update_fields=["status", "reviewed_by", "reviewed_at", "review_note", "updated_at"])

        return Response(
            {"message": "Borrow request rejected.", "status": borrow_request.status},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"], url_path="issue-loan", url_name="issue-loan", permission_classes=[IsAuthenticated, IsAuthorizedFacultyOrAdmin])
    @transaction.atomic
    def issue_loan_action(self, request, pk=None):
        borrow_request = self.get_object()

        if borrow_request.status not in [BorrowRequest.Status.APPROVED, BorrowRequest.Status.PARTIALLY_APPROVED]:
            raise ValidationError(
                f"Cannot issue loan for request in status '{borrow_request.status}'. Request must be APPROVED or PARTIALLY_APPROVED."
            )

        if hasattr(borrow_request, "loan"):
            raise ValidationError("A loan has already been issued for this borrowing request.")

        issue_note = request.data.get("issue_note", "")
        try:
            loan = issue_loan(borrow_request, issued_by=request.user, issue_note=issue_note)
        except DjangoValidationError as exc:
            raise ValidationError(exc.messages if hasattr(exc, "messages") else str(exc))

        loan_serializer = LoanDetailSerializer(loan)
        return Response(loan_serializer.data, status=status.HTTP_201_CREATED)


# --- Phase 4: Loans, Returns, Inspections, Damage Reports, Fines & Disputes ViewSets ---

class LoanViewSet(viewsets.ReadOnlyModelViewSet):
    """
    API endpoint for Loans:
    - Students view only their own loans.
    - Staff view loans within their authorized scope.
    - Authorized staff process returns via `return/` action.
    """
    permission_classes = [IsAuthenticated]
    serializer_class = LoanDetailSerializer

    def get_queryset(self):
        user = self.request.user
        queryset = Loan.objects.select_related(
            "borrow_request__requester", "borrow_request__lab", "issued_by"
        ).prefetch_related(
            "borrow_request__items__loan_item__equipment_assignments__equipment_unit"
        )

        # Admin sees all loans; Faculty sees only assigned labs; Students see only their own loans
        if user.role == User.Role.ADMIN or user.is_superuser:
            pass
        elif user.role == User.Role.FACULTY:
            if self.action in ["list", "retrieve"]:
                assigned_lab_ids = LabSession.objects.filter(faculty=user).values_list("lab_id", flat=True)
                queryset = queryset.filter(borrow_request__lab_id__in=assigned_lab_ids)
        else:
            queryset = queryset.filter(borrow_request__requester=user)

        status_param = self.request.query_params.get("status")
        lab_id = self.request.query_params.get("lab") or self.request.query_params.get("lab_id")
        if status_param:
            queryset = queryset.filter(status=status_param.upper())
        if lab_id:
            queryset = queryset.filter(borrow_request__lab_id=lab_id)

        return queryset.order_by("-issued_at")

    def get_serializer_class(self):
        if self.action == "return_action":
            return LoanReturnInputSerializer
        return LoanDetailSerializer

    @action(
        detail=True,
        methods=["post"],
        url_path="return",
        url_name="return",
        permission_classes=[IsAuthenticated, IsAuthorizedFacultyOrAdmin],
    )
    @transaction.atomic
    def return_action(self, request, pk=None):
        loan = self.get_object()

        if loan.status in [Loan.Status.RETURNED, Loan.Status.CANCELLED]:
            raise ValidationError(f"Cannot process return for loan in status '{loan.status}'.")

        serializer = LoanReturnInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        items_data = serializer.validated_data["items"]
        top_note = serializer.validated_data.get("return_note", "")

        processed_items = []
        for item_data in items_data:
            item_id = item_data["loan_item_id"]
            try:
                loan_item = LoanItem.objects.select_for_update().get(
                    pk=item_id, request_item__borrow_request=loan.borrow_request
                )
            except LoanItem.DoesNotExist:
                raise ValidationError(f"LoanItem {item_id} does not belong to this loan.")

            qty_returned = item_data["quantity_returned"]
            qty_damaged = item_data["quantity_damaged"]
            qty_lost = item_data["quantity_lost"]
            note = item_data.get("return_note", "")
            if top_note and not note:
                note = top_note

            returned_units = []
            damaged_units = []
            lost_units = []

            component = loan_item.component
            if component.tracking_mode == Component.TrackingMode.INDIVIDUAL:
                ret_unit_ids = item_data.get("returned_unit_ids", [])
                dam_unit_ids = item_data.get("damaged_unit_ids", [])
                lost_unit_ids = item_data.get("lost_unit_ids", [])

                if qty_returned > 0 and len(ret_unit_ids) != qty_returned:
                    raise ValidationError(
                        f"Expected {qty_returned} returned unit IDs for '{component.name}', but received {len(ret_unit_ids)}."
                    )
                if qty_damaged > 0 and dam_unit_ids and len(dam_unit_ids) != qty_damaged:
                    raise ValidationError(
                        f"Expected {qty_damaged} damaged unit IDs for '{component.name}', but received {len(dam_unit_ids)}."
                    )
                if qty_lost > 0 and lost_unit_ids and len(lost_unit_ids) != qty_lost:
                    raise ValidationError(
                        f"Expected {qty_lost} lost unit IDs for '{component.name}', but received {len(lost_unit_ids)}."
                    )

                active_assignments = LoanEquipment.objects.filter(
                    loan_item=loan_item, returned_at__isnull=True
                ).values_list("equipment_unit_id", flat=True)
                active_set = set(active_assignments)

                for uid in ret_unit_ids:
                    if uid not in active_set:
                        raise ValidationError(f"EquipmentUnit {uid} is not currently actively assigned to this loan item.")

                for uid in lost_unit_ids:
                    if uid not in active_set:
                        raise ValidationError(f"EquipmentUnit {uid} is not currently actively assigned to this loan item.")

                returned_units = list(EquipmentUnit.objects.filter(id__in=ret_unit_ids))
                damaged_units = list(EquipmentUnit.objects.filter(id__in=dam_unit_ids))
                lost_units = list(EquipmentUnit.objects.filter(id__in=lost_unit_ids))
            else:
                if item_data.get("returned_unit_ids") or item_data.get("damaged_unit_ids"):
                    raise ValidationError(f"Bulk-tracked component '{component.name}' cannot accept specific equipment unit IDs.")

            try:
                updated_item = process_return(
                    loan_item=loan_item,
                    quantity_returned=qty_returned,
                    quantity_damaged=qty_damaged,
                    quantity_lost=qty_lost,
                    performed_by=request.user,
                    returned_units=returned_units,
                    return_note=note,
                    damaged_units=damaged_units,
                    lost_units=lost_units,
                )
                processed_items.append(updated_item)
            except DjangoValidationError as exc:
                raise ValidationError(exc.messages if hasattr(exc, "messages") else str(exc))

        loan.refresh_from_db()
        return Response(LoanDetailSerializer(loan).data, status=status.HTTP_200_OK)


class InspectionViewSet(viewsets.ModelViewSet):
    """
    API endpoint for recording and reviewing inspections.
    - Staff record official checkout, return, and maintenance inspections.
    - Preserves historical records (no delete).
    """
    permission_classes = [IsAuthenticated]
    serializer_class = InspectionSerializer
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        user = self.request.user
        queryset = Inspection.objects.select_related(
            "loan_item__request_item__borrow_request__requester",
            "loan_item__request_item__borrow_request__lab",
            "equipment_unit__lab",
            "equipment_unit__component",
            "inspected_by",
        )

        if user.role in [User.Role.ADMIN, User.Role.FACULTY] or user.is_superuser:
            pass
        else:
            queryset = queryset.filter(
                loan_item__request_item__borrow_request__requester=user
            )

        loan_item_id = self.request.query_params.get("loan_item")
        equipment_id = self.request.query_params.get("equipment_unit")
        stage = self.request.query_params.get("stage")
        if loan_item_id:
            queryset = queryset.filter(loan_item_id=loan_item_id)
        if equipment_id:
            queryset = queryset.filter(equipment_unit_id=equipment_id)
        if stage:
            queryset = queryset.filter(stage=stage.upper())

        return queryset.order_by("-inspected_at")

    def perform_create(self, serializer):
        user = self.request.user
        if user.role not in [User.Role.ADMIN, User.Role.FACULTY] and not user.is_superuser:
            raise PermissionDenied("Only authorized staff may create inspection records.")
        serializer.save(inspected_by=user)


class DamageReportViewSet(viewsets.ModelViewSet):
    """
    API endpoint for recording, reviewing, and resolving damage reports.
    - Preserves historical records (no delete).
    """
    permission_classes = [IsAuthenticated]
    serializer_class = DamageReportSerializer
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        user = self.request.user
        queryset = DamageReport.objects.select_related(
            "loan_item__request_item__borrow_request__requester",
            "loan_item__request_item__borrow_request__lab",
            "loan_item__request_item__borrow_request__loan",
            "loan_item__request_item__component",
            "equipment_unit__lab",
            "equipment_unit__component",
            "reported_by",
            "resolved_by",
        )

        if user.role in [User.Role.ADMIN, User.Role.FACULTY] or user.is_superuser:
            pass
        else:
            queryset = queryset.filter(
                models.Q(reported_by=user)
                | models.Q(loan_item__request_item__borrow_request__requester=user)
            )

        loan_item_id = self.request.query_params.get("loan_item")
        equipment_id = self.request.query_params.get("equipment_unit")
        status_param = self.request.query_params.get("status")
        if loan_item_id:
            queryset = queryset.filter(loan_item_id=loan_item_id)
        if equipment_id:
            queryset = queryset.filter(equipment_unit_id=equipment_id)
        if status_param:
            queryset = queryset.filter(status=status_param.upper())

        return queryset.order_by("-created_at")

    def perform_create(self, serializer):
        user = self.request.user
        loan_item = serializer.validated_data.get("loan_item")
        equipment_unit = serializer.validated_data.get("equipment_unit")

        if user.role == User.Role.STUDENT and not user.is_superuser:
            if loan_item and loan_item.request_item.borrow_request.requester != user:
                raise PermissionDenied("You can only report damage on items from your own loans.")
            if equipment_unit:
                is_assigned = LoanEquipment.objects.filter(
                    equipment_unit=equipment_unit,
                    loan_item__request_item__borrow_request__requester=user,
                ).exists()
                if not is_assigned:
                    raise PermissionDenied("You can only report damage on equipment units assigned to you.")

        serializer.save(reported_by=user, status=DamageReport.Status.REPORTED)

    @action(
        detail=True,
        methods=["post"],
        url_path="resolve",
        url_name="resolve",
        permission_classes=[IsAuthenticated, IsAuthorizedFacultyOrAdmin],
    )
    def resolve(self, request, pk=None):
        damage_report = self.get_object()

        serializer = DamageReportResolveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        new_status = serializer.validated_data["status"]
        resolution_note = serializer.validated_data["resolution_note"]

        damage_report.status = new_status
        damage_report.resolution_note = resolution_note
        damage_report.resolved_by = request.user
        damage_report.resolved_at = timezone.now()
        damage_report.save(update_fields=["status", "resolution_note", "resolved_by", "resolved_at", "updated_at"])

        return Response(DamageReportSerializer(damage_report).data, status=status.HTTP_200_OK)

    @action(
        detail=True,
        methods=["post"],
        url_path="assess-fine",
        url_name="assess-fine",
        permission_classes=[IsAuthenticated, IsAuthorizedFacultyOrAdmin],
    )
    @transaction.atomic
    def assess_fine(self, request, pk=None):
        damage_report = self.get_object()

        serializer = DamageFineAssessInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        amount = serializer.validated_data["amount"]
        reason = serializer.validated_data["reason"]

        try:
            fine = assess_damage_fine(
                damage_report=damage_report,
                amount=amount,
                reason=reason,
                assessed_by=request.user,
            )
        except DjangoValidationError as exc:
            raise ValidationError(exc.messages if hasattr(exc, "messages") else str(exc))

        return Response(FineSerializer(fine).data, status=status.HTTP_201_CREATED)


class FineViewSet(viewsets.ReadOnlyModelViewSet):
    """
    API endpoint for viewing and managing fines:
    - Students can view only their own fines.
    - Authorized staff can view and waive/pay fines within their permitted scope.
    - Prevents arbitrary client creation or amount manipulation.
    """
    permission_classes = [IsAuthenticated]
    serializer_class = FineSerializer

    def get_queryset(self):
        user = self.request.user
        queryset = Fine.objects.select_related(
            "loan_item__request_item__borrow_request__requester",
            "loan_item__request_item__borrow_request__lab",
            "loan_item__request_item__borrow_request__loan",
            "loan_item__request_item__component",
            "assessed_by",
        )

        # Admin sees all fines; Faculty sees only assigned labs; Students see only their own fines
        if user.role == User.Role.ADMIN or user.is_superuser:
            pass
        elif user.role == User.Role.FACULTY:
            if self.action in ["list", "retrieve"]:
                assigned_lab_ids = LabSession.objects.filter(faculty=user).values_list("lab_id", flat=True)
                queryset = queryset.filter(loan_item__request_item__borrow_request__lab_id__in=assigned_lab_ids)
        else:
            queryset = queryset.filter(loan_item__request_item__borrow_request__requester=user)

        status_param = self.request.query_params.get("status")
        fine_type = self.request.query_params.get("fine_type")
        loan_item_id = self.request.query_params.get("loan_item")
        if status_param:
            queryset = queryset.filter(status=status_param.upper())
        if fine_type:
            queryset = queryset.filter(fine_type=fine_type.upper())
        if loan_item_id:
            queryset = queryset.filter(loan_item_id=loan_item_id)

        return queryset.order_by("-assessed_at")

    @action(
        detail=True,
        methods=["post"],
        url_path="waive",
        url_name="waive",
        permission_classes=[IsAuthenticated, IsAuthorizedFacultyOrAdmin],
    )
    def waive(self, request, pk=None):
        fine = self.get_object()
        if fine.status not in [Fine.Status.OPEN, Fine.Status.DISPUTED]:
            raise ValidationError(f"Cannot waive fine in status '{fine.status}'.")

        fine.status = Fine.Status.WAIVED
        fine.resolved_at = timezone.now()
        fine.save(update_fields=["status", "resolved_at", "updated_at"])
        return Response(FineSerializer(fine).data, status=status.HTTP_200_OK)

    @action(
        detail=True,
        methods=["post"],
        url_path="pay",
        url_name="pay",
        permission_classes=[IsAuthenticated, IsAuthorizedFacultyOrAdmin],
    )
    def pay(self, request, pk=None):
        fine = self.get_object()
        if fine.status != Fine.Status.OPEN:
            raise ValidationError(f"Cannot pay fine in status '{fine.status}'. Fine must be OPEN.")

        fine.status = Fine.Status.PAID
        fine.resolved_at = timezone.now()
        fine.save(update_fields=["status", "resolved_at", "updated_at"])
        return Response(FineSerializer(fine).data, status=status.HTTP_200_OK)

    @action(
        detail=False,
        methods=["post"],
        url_path="assess-damage",
        url_name="assess-damage",
        permission_classes=[IsAuthenticated, IsAuthorizedFacultyOrAdmin],
    )
    @transaction.atomic
    def assess_damage(self, request):
        damage_report_id = request.data.get("damage_report_id")
        if not damage_report_id:
            raise ValidationError({"damage_report_id": "Damage report ID is required."})

        try:
            damage_report = DamageReport.objects.get(pk=damage_report_id)
        except DamageReport.DoesNotExist:
            raise ValidationError({"damage_report_id": f"DamageReport #{damage_report_id} not found."})

        serializer = DamageFineAssessInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        amount = serializer.validated_data["amount"]
        reason = serializer.validated_data["reason"]

        try:
            fine = assess_damage_fine(
                damage_report=damage_report,
                amount=amount,
                reason=reason,
                assessed_by=request.user,
            )
        except DjangoValidationError as exc:
            raise ValidationError(exc.messages if hasattr(exc, "messages") else str(exc))

        return Response(FineSerializer(fine).data, status=status.HTTP_201_CREATED)



class DisputeViewSet(viewsets.ModelViewSet):
    """
    API endpoint for raising and resolving disputes against fines:
    - Users can view and submit disputes against their own fines.
    - Authorized staff can review and resolve disputes.
    - Prevents users from resolving their own disputes.
    """
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        user = self.request.user
        queryset = Dispute.objects.select_related(
            "fine__loan_item__request_item__borrow_request__requester",
            "fine__loan_item__request_item__borrow_request__lab",
            "fine__loan_item__request_item__borrow_request__loan",
            "fine__loan_item__request_item__component",
            "fine__assessed_by",
            "raised_by",
            "resolved_by",
        )

        # Admin sees all disputes; Faculty sees only assigned labs; Students see only their own disputes
        if user.role == User.Role.ADMIN or user.is_superuser:
            pass
        elif user.role == User.Role.FACULTY:
            if self.action in ["list", "retrieve"]:
                assigned_lab_ids = LabSession.objects.filter(faculty=user).values_list("lab_id", flat=True)
                queryset = queryset.filter(fine__loan_item__request_item__borrow_request__lab_id__in=assigned_lab_ids)
        else:
            queryset = queryset.filter(raised_by=user)

        status_param = self.request.query_params.get("status")
        fine_id = self.request.query_params.get("fine")
        if status_param:
            queryset = queryset.filter(status=status_param.upper())
        if fine_id:
            queryset = queryset.filter(fine_id=fine_id)

        return queryset.order_by("-created_at")

    def get_serializer_class(self):
        if self.action == "create":
            return DisputeCreateSerializer
        elif self.action == "resolve":
            return DisputeResolveSerializer
        return DisputeSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        dispute = serializer.save()
        return Response(DisputeSerializer(dispute).data, status=status.HTTP_201_CREATED)

    @action(
        detail=True,
        methods=["post"],
        url_path="resolve",
        url_name="resolve",
        permission_classes=[IsAuthenticated, IsAuthorizedFacultyOrAdmin],
    )
    @transaction.atomic
    def resolve(self, request, pk=None):
        dispute = self.get_object()

        if dispute.raised_by == request.user:
            raise PermissionDenied("You cannot resolve your own dispute.")

        if dispute.status not in [Dispute.Status.OPEN, Dispute.Status.UNDER_REVIEW]:
            raise ValidationError(f"Cannot resolve dispute in status '{dispute.status}'.")

        serializer = DisputeResolveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        new_status = serializer.validated_data["status"]
        resolution_note = serializer.validated_data["resolution_note"]

        now = timezone.now()
        dispute.status = new_status
        dispute.resolution_note = resolution_note
        dispute.resolved_by = request.user
        dispute.resolved_at = now
        dispute.save(update_fields=["status", "resolution_note", "resolved_by", "resolved_at", "updated_at"])

        fine = dispute.fine
        if new_status == Dispute.Status.UPHELD:
            fine.status = Fine.Status.WAIVED
            fine.resolved_at = now
            fine.save(update_fields=["status", "resolved_at", "updated_at"])
        elif new_status == Dispute.Status.REJECTED:
            fine.status = Fine.Status.OPEN
            fine.save(update_fields=["status", "updated_at"])

        return Response(DisputeSerializer(dispute).data, status=status.HTTP_200_OK)

    @action(
        detail=True,
        methods=["post"],
        url_path="withdraw",
        url_name="withdraw",
        permission_classes=[IsAuthenticated],
    )
    @transaction.atomic
    def withdraw(self, request, pk=None):
        dispute = self.get_object()

        if dispute.raised_by != request.user and not (request.user.role == User.Role.ADMIN or request.user.is_superuser):
            raise PermissionDenied("You can only withdraw your own disputes.")

        if dispute.status not in [Dispute.Status.OPEN, Dispute.Status.UNDER_REVIEW]:
            raise ValidationError(f"Cannot withdraw dispute in status '{dispute.status}'.")

        now = timezone.now()
        dispute.status = Dispute.Status.WITHDRAWN
        dispute.resolved_at = now
        dispute.resolution_note = "Withdrawn by requester."
        dispute.save(update_fields=["status", "resolved_at", "resolution_note", "updated_at"])

        fine = dispute.fine
        fine.status = Fine.Status.OPEN
        fine.save(update_fields=["status", "updated_at"])

        return Response(DisputeSerializer(dispute).data, status=status.HTTP_200_OK)


# --- Phase 4: Admin Audit & User Management ViewSets ---

class InventoryTransactionViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Read-only audit log endpoint for inventory transactions.
    Restricted strictly to administrators.
    """
    queryset = InventoryTransaction.objects.select_related(
        "lab_stock",
        "lab_stock__lab",
        "lab_stock__component",
        "equipment_unit",
        "equipment_unit__lab",
        "equipment_unit__component",
        "performed_by",
    ).all().order_by("-occurred_at")
    serializer_class = InventoryTransactionSerializer
    permission_classes = [IsAuthenticated, IsAdminUserRole]

    def get_queryset(self):
        queryset = super().get_queryset()
        lab_id = self.request.query_params.get("lab") or self.request.query_params.get("lab_id")
        component_id = self.request.query_params.get("component") or self.request.query_params.get("component_id")
        tx_type = self.request.query_params.get("transaction_type")

        if lab_id:
            queryset = queryset.filter(
                models.Q(lab_stock__lab_id=lab_id) | models.Q(equipment_unit__lab_id=lab_id)
            )
        if component_id:
            queryset = queryset.filter(
                models.Q(lab_stock__component_id=component_id) | models.Q(equipment_unit__component_id=component_id)
            )
        if tx_type:
            queryset = queryset.filter(transaction_type=tx_type.upper())
        return queryset


class UserManagementViewSet(viewsets.ModelViewSet):
    """
    Admin-only endpoint to inspect and manage users and their roles.
    Restricted strictly to administrators (IsAdminUserRole).
    """
    queryset = User.objects.all().order_by("date_joined")
    serializer_class = UserManagementSerializer
    permission_classes = [IsAuthenticated, IsAdminUserRole]
    http_method_names = ["get", "patch", "head", "options"]

    def get_queryset(self):
        queryset = super().get_queryset()
        role = self.request.query_params.get("role")
        is_active = self.request.query_params.get("is_active")
        search = self.request.query_params.get("search")

        if role:
            queryset = queryset.filter(role=role.upper())
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active.lower() in ("true", "1"))
        if search:
            queryset = queryset.filter(
                models.Q(username__icontains=search)
                | models.Q(first_name__icontains=search)
                | models.Q(last_name__icontains=search)
                | models.Q(email__icontains=search)
                | models.Q(institutional_id__icontains=search)
            )
        return queryset

    def perform_update(self, serializer):
        user_to_update = self.get_object()
        # Prevent administrator from demoting or disabling their own account
        if user_to_update == self.request.user:
            if "role" in serializer.validated_data and serializer.validated_data["role"] != User.Role.ADMIN:
                raise PermissionDenied("You cannot change your own role from ADMIN.")
            if "is_active" in serializer.validated_data and not serializer.validated_data["is_active"]:
                raise PermissionDenied("You cannot deactivate your own administrative account.")
        serializer.save()

