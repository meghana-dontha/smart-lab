from rest_framework.permissions import BasePermission, SAFE_METHODS
from .models import User


class IsAdminUserRole(BasePermission):
    """
    Allows access only to users with the ADMIN role or superusers.
    """

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and (request.user.role == User.Role.ADMIN or request.user.is_superuser)
        )


class IsAdminOrReadOnly(BasePermission):
    """
    Allows read-only access to any authenticated user,
    but restricts create/update/delete operations to administrators.
    """

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False

        if request.method in SAFE_METHODS:
            return True

        return request.user.role == User.Role.ADMIN or request.user.is_superuser


class IsFacultyUserRole(BasePermission):
    """
    Allows access to users with FACULTY or ADMIN role, or superusers.
    """

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and (
                request.user.role in [User.Role.FACULTY, User.Role.ADMIN]
                or request.user.is_superuser
            )
        )


class IsStudentUserRole(BasePermission):
    """
    Allows access to users with the STUDENT role.
    """

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == User.Role.STUDENT
        )


class CanCreateBorrowRequest(BasePermission):
    """
    Allows only users with STUDENT or FACULTY role to create borrow requests.
    Administrators are explicitly prohibited from submitting borrow requests.
    """
    message = "Administrators are not permitted to submit borrowing requests."

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False
        if request.user.role == User.Role.ADMIN or request.user.is_superuser:
            return False
        return request.user.role in [User.Role.STUDENT, User.Role.FACULTY]


class IsOwnerOrAdmin(BasePermission):
    """
    Custom permission to only allow owners of an object or admins to access it.
    Checks `requester`, `user`, or `recipient` attributes on the object.
    """

    def has_object_permission(self, request, view, obj):
        if not request.user or not request.user.is_authenticated:
            return False

        if request.user.role == User.Role.ADMIN or request.user.is_superuser:
            return True

        owner = (
            getattr(obj, "requester", None)
            or getattr(obj, "user", None)
            or getattr(obj, "recipient", None)
            or getattr(obj, "raised_by", None)
            or getattr(obj, "reported_by", None)
        )
        return owner == request.user


class IsStaffOrReadOnly(BasePermission):
    """
    Allows read-only access to authenticated users, but write access only to faculty/admin.
    """

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False
        if request.method in SAFE_METHODS:
            return True
        return (
            request.user.role in [User.Role.FACULTY, User.Role.ADMIN]
            or request.user.is_superuser
        )


class IsAuthorizedFacultyOrAdmin(BasePermission):
    """
    Allows action only to administrators or faculty assigned to the request's specific lab.
    """

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and (
                request.user.role in [User.Role.FACULTY, User.Role.ADMIN]
                or request.user.is_superuser
            )
        )

    def has_object_permission(self, request, view, obj):
        if not (request.user and request.user.is_authenticated):
            return False

        if request.user.role == User.Role.ADMIN or request.user.is_superuser:
            return True

        if request.user.role == User.Role.FACULTY:
            lab = getattr(obj, "lab", None)
            if not lab and hasattr(obj, "borrow_request"):
                lab = obj.borrow_request.lab
            if not lab and hasattr(obj, "loan_item") and obj.loan_item:
                lab = obj.loan_item.request_item.borrow_request.lab
            if not lab and hasattr(obj, "fine") and obj.fine:
                lab = obj.fine.loan_item.request_item.borrow_request.lab
            if not lab and hasattr(obj, "equipment_unit") and obj.equipment_unit:
                lab = obj.equipment_unit.lab
            if not lab:
                return False
            from .models import LabSession
            return LabSession.objects.filter(faculty=request.user, lab=lab).exists()

        return False
