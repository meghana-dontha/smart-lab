from django.urls import include, path
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView

from .views import (
    BorrowingPolicyViewSet,
    BorrowRequestViewSet,
    ComponentViewSet,
    CourseViewSet,
    CustomTokenObtainPairView,
    DamageReportViewSet,
    DisputeViewSet,
    EquipmentUnitViewSet,
    FineViewSet,
    InspectionViewSet,
    InventoryTransactionViewSet,
    LabSessionViewSet,
    LabStockViewSet,
    LabViewSet,
    LoanViewSet,
    PriorityRuleViewSet,
    UserManagementViewSet,
    UserProfileView,
    UserRegistrationView,
)

app_name = "inventory"

router = DefaultRouter()
router.register(r"labs", LabViewSet, basename="lab")
router.register(r"components", ComponentViewSet, basename="component")
router.register(r"lab-stocks", LabStockViewSet, basename="lab-stock")
router.register(r"equipment", EquipmentUnitViewSet, basename="equipment")
router.register(r"courses", CourseViewSet, basename="course")
router.register(r"lab-sessions", LabSessionViewSet, basename="lab-session")
router.register(r"policies", BorrowingPolicyViewSet, basename="policy")
router.register(r"priority-rules", PriorityRuleViewSet, basename="priority-rule")
router.register(r"borrow-requests", BorrowRequestViewSet, basename="borrow-request")
router.register(r"loans", LoanViewSet, basename="loan")
router.register(r"inspections", InspectionViewSet, basename="inspection")
router.register(r"damage-reports", DamageReportViewSet, basename="damage-report")
router.register(r"fines", FineViewSet, basename="fine")
router.register(r"disputes", DisputeViewSet, basename="dispute")
router.register(r"inventory-transactions", InventoryTransactionViewSet, basename="inventory-transaction")
router.register(r"users", UserManagementViewSet, basename="user-management")

urlpatterns = [
    # Auth Endpoints
    path("auth/register/", UserRegistrationView.as_view(), name="auth-register"),
    path("auth/token/", CustomTokenObtainPairView.as_view(), name="auth-token-obtain"),
    path("auth/token/refresh/", TokenRefreshView.as_view(), name="auth-token-refresh"),
    path("auth/me/", UserProfileView.as_view(), name="auth-me"),
    # Master Data & Transactional Router
    path("", include(router.urls)),
]
