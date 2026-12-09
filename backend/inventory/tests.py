from decimal import Decimal
from datetime import timedelta
import threading
from django.core.management import call_command
from django.db import connection, transaction
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase, APITransactionTestCase
from inventory.models import (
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
    WaitlistEntry,
)


class AuthenticationAPITests(APITestCase):
    def setUp(self):
        self.register_url = reverse("inventory:auth-register")
        self.token_url = reverse("inventory:auth-token-obtain")
        self.refresh_url = reverse("inventory:auth-token-refresh")
        self.profile_url = reverse("inventory:auth-me")

        self.student_user = User.objects.create_user(
            username="teststudent",
            email="student@example.edu",
            password="SecurePassword123!",
            role=User.Role.STUDENT,
            institutional_id="STU-10001",
        )

    def test_registration_success(self):
        payload = {
            "username": "newstudent",
            "email": "newstudent@example.edu",
            "password": "Password123!",
            "password_confirm": "Password123!",
            "role": User.Role.STUDENT,
            "institutional_id": "STU-10002",
        }
        response = self.client.post(self.register_url, payload)
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIn("user", response.data)
        self.assertEqual(response.data["user"]["username"], "newstudent")
        self.assertNotIn("password", response.data["user"])

    def test_role_escalation_prevention(self):
        payload = {
            "username": "hackeradmin",
            "email": "hacker@example.edu",
            "password": "Password123!",
            "password_confirm": "Password123!",
            "role": User.Role.ADMIN,
        }
        response = self.client.post(self.register_url, payload)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("role", response.data)

    def test_registration_password_mismatch(self):
        payload = {
            "username": "badpassuser",
            "email": "badpass@example.edu",
            "password": "Password123!",
            "password_confirm": "DifferentPass123!",
            "role": User.Role.STUDENT,
        }
        response = self.client.post(self.register_url, payload)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("password_confirm", response.data)

    def test_token_obtain_success(self):
        payload = {
            "username": "teststudent",
            "password": "SecurePassword123!",
        }
        response = self.client.post(self.token_url, payload)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("access", response.data)
        self.assertIn("refresh", response.data)
        self.assertIn("user", response.data)
        self.assertEqual(response.data["user"]["role"], User.Role.STUDENT)

    def test_token_obtain_invalid_credentials(self):
        payload = {
            "username": "teststudent",
            "password": "WrongPassword!",
        }
        response = self.client.post(self.token_url, payload)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_profile_access_with_jwt(self):
        token_response = self.client.post(
            self.token_url,
            {"username": "teststudent", "password": "SecurePassword123!"},
        )
        access_token = token_response.data["access"]

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")
        response = self.client.get(self.profile_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["username"], "teststudent")
        self.assertEqual(response.data["role"], User.Role.STUDENT)
        self.assertNotIn("password", response.data)

    def test_profile_access_unauthenticated(self):
        response = self.client.get(self.profile_url)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_token_refresh(self):
        token_response = self.client.post(
            self.token_url,
            {"username": "teststudent", "password": "SecurePassword123!"},
        )
        refresh_token = token_response.data["refresh"]

        response = self.client.post(self.refresh_url, {"refresh": refresh_token})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("access", response.data)


class CatalogueAPITests(APITestCase):
    def setUp(self):
        self.admin_user = User.objects.create_user(
            username="labadmin",
            email="admin@example.edu",
            password="AdminPassword123!",
            role=User.Role.ADMIN,
        )
        self.student_user = User.objects.create_user(
            username="student1",
            email="student1@example.edu",
            password="StudentPassword123!",
            role=User.Role.STUDENT,
        )

        self.lab = Lab.objects.create(name="Digital Systems Lab", location="Building B, Room 204")
        self.bulk_comp = Component.objects.create(
            name="Arduino Uno R3",
            sku="DEV-ARD-001",
            category="Microcontrollers",
            tracking_mode=Component.TrackingMode.BULK,
        )
        self.indiv_comp = Component.objects.create(
            name="Rigol DS1054Z Oscilloscope",
            sku="INS-OSC-001",
            category="Test Equipment",
            tracking_mode=Component.TrackingMode.INDIVIDUAL,
        )

        self.stock = LabStock.objects.create(
            lab=self.lab,
            component=self.bulk_comp,
            total_quantity=50,
            unavailable_quantity=5,
        )

        self.equipment = EquipmentUnit.objects.create(
            component=self.indiv_comp,
            lab=self.lab,
            asset_tag="OSC-TAG-001",
            serial_number="SN-RIGOL-9921",
            status=EquipmentUnit.Status.AVAILABLE,
        )

        self.course = Course.objects.create(code="EE201", name="Digital Circuits")
        self.policy = BorrowingPolicy.objects.create(
            name="Standard Student Policy",
            role=User.Role.STUDENT,
            max_loan_days=7,
            max_quantity_per_request=10,
        )

        self.student_token = self._get_jwt_token("student1", "StudentPassword123!")
        self.admin_token = self._get_jwt_token("labadmin", "AdminPassword123!")

    def _get_jwt_token(self, username, password):
        resp = self.client.post(
            reverse("inventory:auth-token-obtain"),
            {"username": username, "password": password},
        )
        return resp.data["access"]

    def test_unauthenticated_catalogue_access_returns_401(self):
        for endpoint in ["inventory:lab-list", "inventory:component-list", "inventory:lab-stock-list", "inventory:equipment-list"]:
            url = reverse(endpoint)
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED, f"Failed on {endpoint}")

    def test_authenticated_student_can_list_labs_and_components(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student_token}")

        resp_lab = self.client.get(reverse("inventory:lab-list"))
        self.assertEqual(resp_lab.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp_lab.data["results"]), 1)
        self.assertEqual(resp_lab.data["results"][0]["name"], "Digital Systems Lab")

        resp_comp = self.client.get(reverse("inventory:component-list"))
        self.assertEqual(resp_comp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp_comp.data["results"]), 2)

    def test_component_filtering_by_category_and_tracking_mode(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student_token}")

        url = f"{reverse('inventory:component-list')}?category=Microcontrollers"
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp.data["results"]), 1)
        self.assertEqual(resp.data["results"][0]["sku"], "DEV-ARD-001")

        url = f"{reverse('inventory:component-list')}?tracking_mode=INDIVIDUAL"
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp.data["results"]), 1)
        self.assertEqual(resp.data["results"][0]["sku"], "INS-OSC-001")

    def test_equipment_unit_filtering(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student_token}")

        url = f"{reverse('inventory:equipment-list')}?status=AVAILABLE&lab_id={self.lab.id}"
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp.data["results"]), 1)
        self.assertEqual(resp.data["results"][0]["asset_tag"], "OSC-TAG-001")

    def test_calculated_available_quantity_in_lab_stock(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student_token}")

        resp = self.client.get(reverse("inventory:lab-stock-detail", args=[self.stock.id]))
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["available_quantity"], 45)

        req = BorrowRequest.objects.create(
            requester=self.student_user,
            lab=self.lab,
            policy=self.policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=10,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=self.bulk_comp,
            requested_quantity=10,
            approved_quantity=10,
        )
        BulkReservation.objects.create(
            request_item=item,
            lab_stock=self.stock,
            quantity=10,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin_user,
            expires_at=timezone.now() + timedelta(days=2),
        )

        resp_after_res = self.client.get(reverse("inventory:lab-stock-detail", args=[self.stock.id]))
        self.assertEqual(resp_after_res.data["available_quantity"], 35)

        loan = Loan.objects.create(
            borrow_request=req,
            issued_by=self.admin_user,
            issued_at=timezone.now(),
        )
        LoanItem.objects.create(
            request_item=item,
            quantity_issued=5,
            due_at=timezone.now() + timedelta(days=7),
            return_status=LoanItem.ReturnStatus.NOT_RETURNED,
        )

        resp_after_loan = self.client.get(reverse("inventory:lab-stock-detail", args=[self.stock.id]))
        self.assertEqual(resp_after_loan.data["available_quantity"], 30)

    def test_student_denied_administrative_writes(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student_token}")

        resp_create = self.client.post(
            reverse("inventory:lab-list"),
            {"name": "Hacked Lab", "location": "Underground"},
        )
        self.assertEqual(resp_create.status_code, status.HTTP_403_FORBIDDEN)

        resp_update = self.client.patch(
            reverse("inventory:component-detail", args=[self.bulk_comp.id]),
            {"name": "Malicious Component"},
        )
        self.assertEqual(resp_update.status_code, status.HTTP_403_FORBIDDEN)

        resp_delete = self.client.delete(reverse("inventory:equipment-detail", args=[self.equipment.id]))
        self.assertEqual(resp_delete.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_allowed_administrative_writes(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")

        resp_create = self.client.post(
            reverse("inventory:lab-list"),
            {"name": "Advanced Robotics Lab", "location": "Building C, Room 101"},
        )
        self.assertEqual(resp_create.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp_create.data["name"], "Advanced Robotics Lab")

        resp_update = self.client.patch(
            reverse("inventory:component-detail", args=[self.bulk_comp.id]),
            {"description": "Updated official description"},
        )
        self.assertEqual(resp_update.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_update.data["description"], "Updated official description")


class BorrowingWorkflowAPITests(APITestCase):
    def setUp(self):
        # Users
        self.admin = User.objects.create_user(
            username="chiefadmin", password="AdminPass123!", role=User.Role.ADMIN
        )
        self.faculty_assigned = User.objects.create_user(
            username="faculty_lead", password="FacultyPass123!", role=User.Role.FACULTY
        )
        self.faculty_unassigned = User.objects.create_user(
            username="faculty_other", password="FacultyPass123!", role=User.Role.FACULTY
        )
        self.student1 = User.objects.create_user(
            username="alice", password="AlicePass123!", role=User.Role.STUDENT, institutional_id="STU-001"
        )
        self.student2 = User.objects.create_user(
            username="bob", password="BobPass123!", role=User.Role.STUDENT, institutional_id="STU-002"
        )

        # Master Data
        self.lab = Lab.objects.create(name="Embedded Lab", location="Room 101", is_active=True)
        self.lab_other = Lab.objects.create(name="Physics Lab", location="Room 202", is_active=True)

        self.course = Course.objects.create(code="EE301", name="Embedded Systems")
        # Assign faculty_lead to EE301 in self.lab
        self.session = LabSession.objects.create(
            course=self.course,
            lab=self.lab,
            faculty=self.faculty_assigned,
            starts_at=timezone.now() + timedelta(days=1),
            ends_at=timezone.now() + timedelta(days=1, hours=3),
        )

        self.student_policy = BorrowingPolicy.objects.create(
            name="Standard Student Policy",
            role=User.Role.STUDENT,
            max_loan_days=7,
            max_quantity_per_request=5,
            is_active=True,
        )

        self.bulk_comp = Component.objects.create(
            name="STM32 Nucleo Board",
            sku="DEV-STM-01",
            category="Development Boards",
            tracking_mode=Component.TrackingMode.BULK,
            is_active=True,
        )
        self.stock = LabStock.objects.create(
            lab=self.lab,
            component=self.bulk_comp,
            total_quantity=20,
            unavailable_quantity=0,
        )

        self.indiv_comp = Component.objects.create(
            name="Digital Multimeter",
            sku="MTR-FLUKE-01",
            category="Meters",
            tracking_mode=Component.TrackingMode.INDIVIDUAL,
            is_active=True,
        )
        self.unit1 = EquipmentUnit.objects.create(
            component=self.indiv_comp,
            lab=self.lab,
            asset_tag="DMM-001",
            serial_number="FLK-111",
            status=EquipmentUnit.Status.AVAILABLE,
        )
        self.unit2 = EquipmentUnit.objects.create(
            component=self.indiv_comp,
            lab=self.lab,
            asset_tag="DMM-002",
            serial_number="FLK-222",
            status=EquipmentUnit.Status.AVAILABLE,
        )

        # Tokens
        self.admin_token = self._login("chiefadmin", "AdminPass123!")
        self.faculty_assigned_token = self._login("faculty_lead", "FacultyPass123!")
        self.faculty_unassigned_token = self._login("faculty_other", "FacultyPass123!")
        self.student1_token = self._login("alice", "AlicePass123!")
        self.student2_token = self._login("bob", "BobPass123!")

    def _login(self, username, password):
        resp = self.client.post(
            reverse("inventory:auth-token-obtain"),
            {"username": username, "password": password},
        )
        return resp.data["access"]

    def test_student_can_create_valid_borrow_request(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student1_token}")

        payload = {
            "lab": self.lab.id,
            "purpose": BorrowRequest.Purpose.COURSEWORK,
            "purpose_description": "Lab practical project 1",
            "items": [
                {"component": self.bulk_comp.id, "requested_quantity": 2},
                {"component": self.indiv_comp.id, "requested_quantity": 1},
            ],
        }

        resp = self.client.post(reverse("inventory:borrow-request-list"), payload, format="json")
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data["status"], "SUBMITTED")
        self.assertEqual(resp.data["requester_username"], "alice")
        self.assertEqual(len(resp.data["items"]), 2)

    def test_borrow_request_validation_rejections(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student1_token}")

        # Inactive lab
        inactive_lab = Lab.objects.create(name="Closed Lab", is_active=False)
        payload_inactive_lab = {
            "lab": inactive_lab.id,
            "purpose": BorrowRequest.Purpose.RESEARCH,
            "items": [{"component": self.bulk_comp.id, "requested_quantity": 1}],
        }
        resp = self.client.post(reverse("inventory:borrow-request-list"), payload_inactive_lab, format="json")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Duplicate component lines
        payload_dup = {
            "lab": self.lab.id,
            "purpose": BorrowRequest.Purpose.RESEARCH,
            "items": [
                {"component": self.bulk_comp.id, "requested_quantity": 1},
                {"component": self.bulk_comp.id, "requested_quantity": 2},
            ],
        }
        resp = self.client.post(reverse("inventory:borrow-request-list"), payload_dup, format="json")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Quantity exceeds policy limit (policy limit is 5)
        payload_over = {
            "lab": self.lab.id,
            "purpose": BorrowRequest.Purpose.RESEARCH,
            "items": [{"component": self.bulk_comp.id, "requested_quantity": 10}],
        }
        resp = self.client.post(reverse("inventory:borrow-request-list"), payload_over, format="json")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_students_cannot_view_or_cancel_other_students_requests(self):
        # Alice creates a request
        req = BorrowRequest.objects.create(
            requester=self.student1,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )

        # Bob attempts to view Alice's request
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student2_token}")
        resp_detail = self.client.get(reverse("inventory:borrow-request-detail", args=[req.id]))
        self.assertEqual(resp_detail.status_code, status.HTTP_404_NOT_FOUND)

        # Bob attempts to cancel Alice's request
        resp_cancel = self.client.post(reverse("inventory:borrow-request-cancel", args=[req.id]))
        self.assertEqual(resp_cancel.status_code, status.HTTP_404_NOT_FOUND)

    def test_students_cannot_approve_or_issue_loan(self):
        req = BorrowRequest.objects.create(
            requester=self.student1,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student1_token}")
        resp_app = self.client.post(reverse("inventory:borrow-request-approve", args=[req.id]), {})
        self.assertEqual(resp_app.status_code, status.HTTP_403_FORBIDDEN)

        resp_issue = self.client.post(reverse("inventory:borrow-request-issue-loan", args=[req.id]), {})
        self.assertEqual(resp_issue.status_code, status.HTTP_403_FORBIDDEN)

    def test_lab_scoped_faculty_authorization(self):
        req = BorrowRequest.objects.create(
            requester=self.student1,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        RequestItem.objects.create(
            borrow_request=req,
            component=self.bulk_comp,
            requested_quantity=2,
            approved_quantity=0,
            status=RequestItem.Status.PENDING,
        )

        # Unassigned faculty (does not teach in self.lab)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.faculty_unassigned_token}")
        resp_unauth = self.client.post(reverse("inventory:borrow-request-approve", args=[req.id]), {})
        self.assertEqual(resp_unauth.status_code, status.HTTP_403_FORBIDDEN)

        # Assigned faculty (teaches self.session in self.lab)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.faculty_assigned_token}")
        resp_auth = self.client.post(reverse("inventory:borrow-request-approve", args=[req.id]), {})
        self.assertEqual(resp_auth.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_auth.data["status"], "APPROVED")

    def test_approval_creates_reservations_without_over_reserving(self):
        req = BorrowRequest.objects.create(
            requester=self.student1,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        item_bulk = RequestItem.objects.create(
            borrow_request=req,
            component=self.bulk_comp,
            requested_quantity=3,
            approved_quantity=0,
        )
        item_indiv = RequestItem.objects.create(
            borrow_request=req,
            component=self.indiv_comp,
            requested_quantity=1,
            approved_quantity=0,
        )

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        resp = self.client.post(reverse("inventory:borrow-request-approve", args=[req.id]), {})
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

        # Check Bulk Reservation created
        bulk_res = BulkReservation.objects.filter(request_item=item_bulk, status=BulkReservation.Status.ACTIVE).first()
        self.assertIsNotNone(bulk_res)
        self.assertEqual(bulk_res.quantity, 3)

        # Check Equipment Reservation created & equipment unit status updated
        eq_res = EquipmentReservation.objects.filter(request_item=item_indiv, status=EquipmentReservation.Status.ACTIVE).first()
        self.assertIsNotNone(eq_res)
        self.assertEqual(eq_res.equipment_unit.status, EquipmentUnit.Status.RESERVED)

    def test_partial_item_approval(self):
        req = BorrowRequest.objects.create(
            requester=self.student1,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        item1 = RequestItem.objects.create(
            borrow_request=req, component=self.bulk_comp, requested_quantity=2
        )
        item2 = RequestItem.objects.create(
            borrow_request=req, component=self.indiv_comp, requested_quantity=1
        )

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        payload = {
            "items": [
                {"item_id": item1.id, "approved_quantity": 2, "decision_note": "Approved"},
                {"item_id": item2.id, "approved_quantity": 0, "decision_note": "Unit under repair"},
            ]
        }
        resp = self.client.post(reverse("inventory:borrow-request-approve", args=[req.id]), payload, format="json")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["status"], "PARTIALLY_APPROVED")

        item1.refresh_from_db()
        item2.refresh_from_db()
        self.assertEqual(item1.status, RequestItem.Status.APPROVED)
        self.assertEqual(item2.status, RequestItem.Status.REJECTED)

    def test_loan_issuance_converts_reservations_and_prevents_duplicate_issue(self):
        req = BorrowRequest.objects.create(
            requester=self.student1,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        item = RequestItem.objects.create(
            borrow_request=req, component=self.bulk_comp, requested_quantity=2
        )

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        self.client.post(reverse("inventory:borrow-request-approve", args=[req.id]), {})

        # Issue Loan
        resp_loan = self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            {"issue_note": "Handed over to student"},
        )
        self.assertEqual(resp_loan.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp_loan.data["status"], "OPEN")
        self.assertEqual(len(resp_loan.data["items"]), 1)
        self.assertEqual(resp_loan.data["items"][0]["quantity_issued"], 2)

        # Verify BulkReservation was converted to avoid double-counting
        bulk_res = BulkReservation.objects.get(request_item=item)
        self.assertEqual(bulk_res.status, BulkReservation.Status.CONVERTED)

        # Attempting second issue loan must fail
        resp_dup = self.client.post(reverse("inventory:borrow-request-issue-loan", args=[req.id]), {})
        self.assertEqual(resp_dup.status_code, status.HTTP_400_BAD_REQUEST)

    def test_rejected_or_cancelled_request_cannot_be_issued(self):
        req = BorrowRequest.objects.create(
            requester=self.student1,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=5,
            status=BorrowRequest.Status.CANCELLED,
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        resp = self.client.post(reverse("inventory:borrow-request-issue-loan", args=[req.id]), {})
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)


class ReturnsInspectionsFinesAPITests(APITestCase):
    def setUp(self):
        # Users
        self.admin = User.objects.create_user(
            username="labadmin4",
            email="admin4@example.edu",
            password="AdminPassword123!",
            role=User.Role.ADMIN,
        )
        self.faculty = User.objects.create_user(
            username="faculty4",
            email="faculty4@example.edu",
            password="FacultyPassword123!",
            role=User.Role.FACULTY,
        )
        self.student1 = User.objects.create_user(
            username="student4_1",
            email="student4_1@example.edu",
            password="StudentPassword123!",
            role=User.Role.STUDENT,
            institutional_id="STU-40001",
        )
        self.student2 = User.objects.create_user(
            username="student4_2",
            email="student4_2@example.edu",
            password="StudentPassword123!",
            role=User.Role.STUDENT,
            institutional_id="STU-40002",
        )

        # JWT Tokens
        self.admin_token = self._get_token("labadmin4", "AdminPassword123!")
        self.faculty_token = self._get_token("faculty4", "FacultyPassword123!")
        self.student1_token = self._get_token("student4_1", "StudentPassword123!")
        self.student2_token = self._get_token("student4_2", "StudentPassword123!")

        # Lab & Policies
        self.lab = Lab.objects.create(name="Embedded Systems Lab 4", location="Room 401")
        self.course = Course.objects.create(code="EE401", name="Embedded Systems")
        self.session = LabSession.objects.create(
            course=self.course,
            lab=self.lab,
            faculty=self.faculty,
            starts_at=timezone.now() + timedelta(days=1),
            ends_at=timezone.now() + timedelta(days=1, hours=3),
            expected_students=20,
        )
        self.policy = BorrowingPolicy.objects.create(
            name="Phase 4 Student Policy",
            role=User.Role.STUDENT,
            max_loan_days=7,
            max_quantity_per_request=10,
            overdue_grace_hours=0,
            overdue_fine_per_day=Decimal("5.00"),
            max_overdue_fine=Decimal("50.00"),
            is_active=True,
        )

        # Bulk Component & Stock
        self.bulk_comp = Component.objects.create(
            name="ESP32 Module",
            sku="DEV-ESP-401",
            category="Microcontrollers",
            tracking_mode=Component.TrackingMode.BULK,
        )
        self.bulk_stock = LabStock.objects.create(
            lab=self.lab,
            component=self.bulk_comp,
            total_quantity=20,
            unavailable_quantity=0,
        )

        # Individual Component & Equipment Units
        self.indiv_comp = Component.objects.create(
            name="Digital Multimeter Fluke",
            sku="EQ-FLUKE-401",
            category="Test Equipment",
            tracking_mode=Component.TrackingMode.INDIVIDUAL,
        )
        self.unit1 = EquipmentUnit.objects.create(
            component=self.indiv_comp,
            lab=self.lab,
            asset_tag="MM-401",
            serial_number="SN-MM-401",
            status=EquipmentUnit.Status.AVAILABLE,
        )
        self.unit2 = EquipmentUnit.objects.create(
            component=self.indiv_comp,
            lab=self.lab,
            asset_tag="MM-402",
            serial_number="SN-MM-402",
            status=EquipmentUnit.Status.AVAILABLE,
        )

    def _get_token(self, username, password):
        resp = self.client.post(
            reverse("inventory:auth-token-obtain"),
            {"username": username, "password": password},
        )
        return resp.data["access"]

    def _issue_test_loan(self, component, quantity, units=None):
        req = BorrowRequest.objects.create(
            requester=self.student1,
            lab=self.lab,
            policy=self.policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=10,
            policy_overdue_grace_hours=0,
            policy_overdue_fine_per_day=Decimal("5.00"),
            policy_max_overdue_fine=Decimal("50.00"),
            status=BorrowRequest.Status.APPROVED,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=component,
            requested_quantity=quantity,
            approved_quantity=quantity,
            status=RequestItem.Status.APPROVED,
        )
        if component.tracking_mode == Component.TrackingMode.BULK:
            BulkReservation.objects.create(
                request_item=item,
                lab_stock=self.bulk_stock,
                quantity=quantity,
                status=BulkReservation.Status.ACTIVE,
                created_by=self.admin,
                expires_at=timezone.now() + timedelta(days=2),
            )
        else:
            for u in units:
                EquipmentReservation.objects.create(
                    request_item=item,
                    equipment_unit=u,
                    status=EquipmentReservation.Status.ACTIVE,
                    created_by=self.admin,
                    expires_at=timezone.now() + timedelta(days=2),
                )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        issue_resp = self.client.post(reverse("inventory:borrow-request-issue-loan", args=[req.id]), {})
        self.assertEqual(issue_resp.status_code, status.HTTP_201_CREATED)
        return Loan.objects.get(borrow_request=req), item.loan_item

    def test_full_and_partial_returns_bulk(self):
        loan, loan_item = self._issue_test_loan(self.bulk_comp, quantity=5)
        return_url = reverse("inventory:loan-return", args=[loan.id])

        # 1. Partial Return of 2 units
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        resp_partial = self.client.post(
            return_url,
            {
                "items": [
                    {
                        "loan_item_id": loan_item.id,
                        "quantity_returned": 2,
                        "quantity_damaged": 0,
                        "quantity_lost": 0,
                        "return_note": "First batch returned",
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(resp_partial.status_code, status.HTTP_200_OK)

        loan_item.refresh_from_db()
        loan.refresh_from_db()
        self.assertEqual(loan_item.quantity_returned, 2)
        self.assertEqual(loan_item.return_status, LoanItem.ReturnStatus.PARTIALLY_RETURNED)
        self.assertEqual(loan.status, Loan.Status.PARTIALLY_RETURNED)

        # 2. Final Return of remaining 3 units
        resp_final = self.client.post(
            return_url,
            {
                "items": [
                    {
                        "loan_item_id": loan_item.id,
                        "quantity_returned": 3,
                        "quantity_damaged": 0,
                        "quantity_lost": 0,
                        "return_note": "Remaining units returned",
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(resp_final.status_code, status.HTTP_200_OK)

        loan_item.refresh_from_db()
        loan.refresh_from_db()
        self.assertEqual(loan_item.quantity_returned, 5)
        self.assertEqual(loan_item.return_status, LoanItem.ReturnStatus.RETURNED)
        self.assertEqual(loan.status, Loan.Status.RETURNED)

    def test_full_and_partial_returns_equipment(self):
        loan, loan_item = self._issue_test_loan(self.indiv_comp, quantity=2, units=[self.unit1, self.unit2])
        return_url = reverse("inventory:loan-return", args=[loan.id])

        # 1. Partial Return of unit 1
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        resp_partial = self.client.post(
            return_url,
            {
                "items": [
                    {
                        "loan_item_id": loan_item.id,
                        "quantity_returned": 1,
                        "returned_unit_ids": [self.unit1.id],
                        "return_note": "Returned MM-401",
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(resp_partial.status_code, status.HTTP_200_OK)

        self.unit1.refresh_from_db()
        self.unit2.refresh_from_db()
        loan_item.refresh_from_db()
        loan.refresh_from_db()

        self.assertEqual(self.unit1.status, EquipmentUnit.Status.AVAILABLE)
        self.assertEqual(self.unit2.status, EquipmentUnit.Status.ON_LOAN)
        self.assertEqual(loan_item.quantity_returned, 1)
        self.assertEqual(loan_item.return_status, LoanItem.ReturnStatus.PARTIALLY_RETURNED)
        self.assertEqual(loan.status, Loan.Status.PARTIALLY_RETURNED)

        # 2. Return remaining unit 2
        resp_final = self.client.post(
            return_url,
            {
                "items": [
                    {
                        "loan_item_id": loan_item.id,
                        "quantity_returned": 1,
                        "returned_unit_ids": [self.unit2.id],
                        "return_note": "Returned MM-402",
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(resp_final.status_code, status.HTTP_200_OK)

        self.unit2.refresh_from_db()
        loan_item.refresh_from_db()
        loan.refresh_from_db()

        self.assertEqual(self.unit2.status, EquipmentUnit.Status.AVAILABLE)
        self.assertEqual(loan_item.quantity_returned, 2)
        self.assertEqual(loan_item.return_status, LoanItem.ReturnStatus.RETURNED)
        self.assertEqual(loan.status, Loan.Status.RETURNED)

    def test_over_return_and_over_loss_rejection(self):
        loan, loan_item = self._issue_test_loan(self.bulk_comp, quantity=2)
        return_url = reverse("inventory:loan-return", args=[loan.id])
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")

        # Over-return quantity
        resp = self.client.post(
            return_url,
            {"items": [{"loan_item_id": loan_item.id, "quantity_returned": 3}]},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Over-loss quantity
        resp = self.client.post(
            return_url,
            {"items": [{"loan_item_id": loan_item.id, "quantity_returned": 0, "quantity_lost": 3}]},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Damaged quantity > returned quantity
        resp = self.client.post(
            return_url,
            {"items": [{"loan_item_id": loan_item.id, "quantity_returned": 1, "quantity_damaged": 2}]},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

        # Negative quantities
        resp = self.client.post(
            return_url,
            {"items": [{"loan_item_id": loan_item.id, "quantity_returned": -1}]},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_damaged_and_lost_items_stock_isolation(self):
        # 1. Bulk damaged return: unavailable_quantity incremented
        loan_bulk, loan_item_bulk = self._issue_test_loan(self.bulk_comp, quantity=4)
        return_url = reverse("inventory:loan-return", args=[loan_bulk.id])
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")

        resp_bulk = self.client.post(
            return_url,
            {
                "items": [
                    {
                        "loan_item_id": loan_item_bulk.id,
                        "quantity_returned": 2,
                        "quantity_damaged": 1,
                        "quantity_lost": 0,
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(resp_bulk.status_code, status.HTTP_200_OK)

        self.bulk_stock.refresh_from_db()
        self.assertEqual(self.bulk_stock.unavailable_quantity, 1)

        # 2. Equipment: unit1 returned damaged, unit2 lost
        loan_eq, loan_item_eq = self._issue_test_loan(self.indiv_comp, quantity=2, units=[self.unit1, self.unit2])
        return_url_eq = reverse("inventory:loan-return", args=[loan_eq.id])

        resp_eq = self.client.post(
            return_url_eq,
            {
                "items": [
                    {
                        "loan_item_id": loan_item_eq.id,
                        "quantity_returned": 1,
                        "quantity_damaged": 1,
                        "quantity_lost": 1,
                        "returned_unit_ids": [self.unit1.id],
                        "damaged_unit_ids": [self.unit1.id],
                        "lost_unit_ids": [self.unit2.id],
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(resp_eq.status_code, status.HTTP_200_OK)

        self.unit1.refresh_from_db()
        self.unit2.refresh_from_db()
        self.assertEqual(self.unit1.status, EquipmentUnit.Status.DAMAGED)
        self.assertEqual(self.unit2.status, EquipmentUnit.Status.RETIRED)

        # Condition on return recorded
        assign1 = LoanEquipment.objects.get(loan_item=loan_item_eq, equipment_unit=self.unit1)
        assign2 = LoanEquipment.objects.get(loan_item=loan_item_eq, equipment_unit=self.unit2)
        self.assertEqual(assign1.condition_on_return, "Damaged")
        self.assertEqual(assign2.condition_on_return, "Lost")

    def test_waitlist_advancement_only_for_genuine_available_stock(self):
        # Student 2 is on the waitlist for a Multimeter
        req2 = BorrowRequest.objects.create(
            requester=self.student2,
            lab=self.lab,
            policy=self.policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        item2 = RequestItem.objects.create(
            borrow_request=req2,
            component=self.indiv_comp,
            requested_quantity=1,
            approved_quantity=0,
            status=RequestItem.Status.WAITLISTED,
        )
        waitlist_entry = WaitlistEntry.objects.create(
            request_item=item2,
            priority_level_snapshot=100,
            status=WaitlistEntry.Status.ACTIVE,
        )

        # Issue loan with unit1 to Student 1
        loan, loan_item = self._issue_test_loan(self.indiv_comp, quantity=1, units=[self.unit1])

        # Ensure unit2 is not available either (set to MAINTENANCE)
        self.unit2.status = EquipmentUnit.Status.MAINTENANCE
        self.unit2.save(update_fields=["status"])

        # Student 1 returns unit 1 as DAMAGED
        return_url = reverse("inventory:loan-return", args=[loan.id])
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        self.client.post(
            return_url,
            {
                "items": [
                    {
                        "loan_item_id": loan_item.id,
                        "quantity_returned": 1,
                        "quantity_damaged": 1,
                        "returned_unit_ids": [self.unit1.id],
                        "damaged_unit_ids": [self.unit1.id],
                    }
                ]
            },
            format="json",
        )

        # Waitlist entry must STILL be ACTIVE because no genuine available equipment exists
        waitlist_entry.refresh_from_db()
        self.assertEqual(waitlist_entry.status, WaitlistEntry.Status.ACTIVE)

        # Now repair unit 2 (mark AVAILABLE) and trigger return or re-evaluation
        self.unit2.status = EquipmentUnit.Status.AVAILABLE
        self.unit2.save(update_fields=["status"])
        from inventory.services import evaluate_waitlist
        evaluate_waitlist(self.indiv_comp, self.lab)

        waitlist_entry.refresh_from_db()
        self.assertEqual(waitlist_entry.status, WaitlistEntry.Status.OFFERED)
        self.assertEqual(waitlist_entry.offered_quantity, 1)

    def test_overdue_fine_calculation_and_duplicate_prevention(self):
        loan, loan_item = self._issue_test_loan(self.bulk_comp, quantity=2)

        # Backdate due date to 3.5 days ago (evaluated as 4 overdue days by ceiling)
        loan_item.due_at = timezone.now() - timedelta(days=3, hours=12)
        loan_item.save(update_fields=["due_at"])

        return_url = reverse("inventory:loan-return", args=[loan.id])
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        resp = self.client.post(
            return_url,
            {"items": [{"loan_item_id": loan_item.id, "quantity_returned": 2}]},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

        # Verify Fine was assessed: 4 days * 5.00 = 20.00
        fine = Fine.objects.filter(loan_item=loan_item).first()
        self.assertIsNotNone(fine)
        self.assertEqual(fine.fine_type, Fine.FineType.OVERDUE)
        self.assertEqual(fine.amount, Decimal("20.00"))
        self.assertEqual(fine.recipient, self.student1)
        self.assertEqual(fine.status, Fine.Status.OPEN)

        # Verify retrying or re-assessing fine with deterministic idempotency key does not duplicate
        from inventory.services import assess_overdue_fine
        fine_retry = assess_overdue_fine(loan_item, assessed_by=self.admin)
        self.assertEqual(Fine.objects.filter(loan_item=loan_item).count(), 1)
        self.assertEqual(fine_retry.id, fine.id)

    def test_fine_object_level_permissions(self):
        loan, loan_item = self._issue_test_loan(self.bulk_comp, quantity=1)
        fine = Fine.objects.create(
            loan_item=loan_item,
            fine_type=Fine.FineType.OVERDUE,
            amount=Decimal("15.00"),
            status=Fine.Status.OPEN,
            reason="Overdue return",
            assessed_by=self.admin,
            idempotency_key="manual-fine-test-1",
        )

        fine_detail_url = reverse("inventory:fine-detail", args=[fine.id])
        fine_list_url = reverse("inventory:fine-list")

        # Student 2 tries to access Student 1's fine -> 404 Not Found (out of queryset)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student2_token}")
        resp_unauth = self.client.get(fine_detail_url)
        self.assertEqual(resp_unauth.status_code, status.HTTP_404_NOT_FOUND)

        resp_list_unauth = self.client.get(fine_list_url)
        self.assertEqual(len(resp_list_unauth.data["results"] if "results" in resp_list_unauth.data else resp_list_unauth.data), 0)

        # Student 1 accesses own fine -> 200 OK
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student1_token}")
        resp_auth = self.client.get(fine_detail_url)
        self.assertEqual(resp_auth.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_auth.data["amount"], "15.00")

        # Staff waives the fine
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        resp_waive = self.client.post(reverse("inventory:fine-waive", args=[fine.id]), {})
        self.assertEqual(resp_waive.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_waive.data["status"], "WAIVED")

    def test_official_inspection_and_damage_report_authorization(self):
        loan, loan_item = self._issue_test_loan(self.indiv_comp, quantity=1, units=[self.unit1])

        inspection_url = reverse("inventory:inspection-list")
        damage_url = reverse("inventory:damage-report-list")

        # Student attempts to create official inspection -> 403 Forbidden
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student1_token}")
        resp_insp_stu = self.client.post(
            inspection_url,
            {
                "loan_item": loan_item.id,
                "stage": "RETURN",
                "condition": "GOOD",
                "notes": "Student inspection attempt",
            },
        )
        self.assertEqual(resp_insp_stu.status_code, status.HTTP_403_FORBIDDEN)

        # Staff creates inspection -> 201 Created
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.faculty_token}")
        resp_insp_staff = self.client.post(
            inspection_url,
            {
                "loan_item": loan_item.id,
                "stage": "RETURN",
                "condition": "GOOD",
                "notes": "Verified good condition by faculty",
            },
        )
        self.assertEqual(resp_insp_staff.status_code, status.HTTP_201_CREATED)

        # Student creates damage report on their own loan item -> 201 Created
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student1_token}")
        resp_dmg_stu = self.client.post(
            damage_url,
            {
                "loan_item": loan_item.id,
                "description": "Screen cracked during lab session",
            },
        )
        self.assertEqual(resp_dmg_stu.status_code, status.HTTP_201_CREATED)
        report_id = resp_dmg_stu.data["id"]
        self.assertEqual(resp_dmg_stu.data["status"], "REPORTED")

        # Student attempts to resolve damage report -> 403 Forbidden
        resolve_url = reverse("inventory:damage-report-resolve", args=[report_id])
        resp_res_stu = self.client.post(
            resolve_url,
            {"status": "DISMISSED", "resolution_note": "I didn't do it"},
        )
        self.assertEqual(resp_res_stu.status_code, status.HTTP_403_FORBIDDEN)

        # Staff resolves damage report -> 200 OK
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        resp_res_staff = self.client.post(
            resolve_url,
            {"status": "CONFIRMED", "resolution_note": "Inspection confirms cracked LCD panel"},
        )
        self.assertEqual(resp_res_staff.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_res_staff.data["status"], "CONFIRMED")

    def test_dispute_creation_and_resolution_flow(self):
        loan, loan_item = self._issue_test_loan(self.bulk_comp, quantity=1)
        fine = Fine.objects.create(
            loan_item=loan_item,
            fine_type=Fine.FineType.OVERDUE,
            amount=Decimal("25.00"),
            status=Fine.Status.OPEN,
            reason="Overdue return",
            assessed_by=self.admin,
            idempotency_key="dispute-test-fine-1",
        )

        dispute_list_url = reverse("inventory:dispute-list")

        # Student 1 raises dispute against own fine
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student1_token}")
        resp_dispute = self.client.post(
            dispute_list_url,
            {
                "fine": fine.id,
                "description": "Lab was closed on the scheduled due date for maintenance.",
            },
        )
        self.assertEqual(resp_dispute.status_code, status.HTTP_201_CREATED)
        dispute_id = resp_dispute.data["id"]

        fine.refresh_from_db()
        self.assertEqual(fine.status, Fine.Status.DISPUTED)

        # Student 1 attempts to resolve own dispute -> 403 Forbidden
        resolve_url = reverse("inventory:dispute-resolve", args=[dispute_id])
        resp_res_stu = self.client.post(
            resolve_url,
            {"status": "UPHELD", "resolution_note": "Self-approved"},
        )
        self.assertEqual(resp_res_stu.status_code, status.HTTP_403_FORBIDDEN)

        # Staff upholds the dispute -> 200 OK, Fine automatically waived
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        resp_res_staff = self.client.post(
            resolve_url,
            {"status": "UPHELD", "resolution_note": "Maintenance closure verified."},
        )
        self.assertEqual(resp_res_staff.status_code, status.HTTP_200_OK)
        self.assertEqual(resp_res_staff.data["status"], "UPHELD")

        fine.refresh_from_db()
        self.assertEqual(fine.status, Fine.Status.WAIVED)

    def test_dispute_rejected_restores_fine_to_open(self):
        loan, loan_item = self._issue_test_loan(self.bulk_comp, quantity=1)
        fine = Fine.objects.create(
            loan_item=loan_item,
            fine_type=Fine.FineType.OVERDUE,
            amount=Decimal("30.00"),
            status=Fine.Status.OPEN,
            reason="Overdue return",
            assessed_by=self.admin,
            idempotency_key="dispute-test-fine-2",
        )

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.student1_token}")
        resp_dispute = self.client.post(
            reverse("inventory:dispute-list"),
            {"fine": fine.id, "description": "Forgot to return."},
        )
        self.assertEqual(resp_dispute.status_code, status.HTTP_201_CREATED)
        dispute_id = resp_dispute.data["id"]

        # Staff rejects dispute
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.admin_token}")
        resp_reject = self.client.post(
            reverse("inventory:dispute-resolve", args=[dispute_id]),
            {"status": "REJECTED", "resolution_note": "No valid academic or medical exemption."},
        )
        self.assertEqual(resp_reject.status_code, status.HTTP_200_OK)

        fine.refresh_from_db()
        self.assertEqual(fine.status, Fine.Status.OPEN)

class ConcurrentReturnAPITests(APITransactionTestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username="labadmin_conc",
            email="admin_conc@example.edu",
            password="AdminPassword123!",
            role=User.Role.ADMIN,
        )
        self.student = User.objects.create_user(
            username="student_conc",
            email="student_conc@example.edu",
            password="StudentPassword123!",
            role=User.Role.STUDENT,
            institutional_id="STU-CONC-01",
        )
        self.lab = Lab.objects.create(name="Concurrency Lab", location="Room 101")
        self.policy = BorrowingPolicy.objects.create(
            name="Concurrency Policy",
            role=User.Role.STUDENT,
            max_loan_days=7,
            max_quantity_per_request=10,
            is_active=True,
        )
        self.bulk_comp = Component.objects.create(
            name="Concurrency ESP32",
            sku="DEV-CONC-01",
            category="Microcontrollers",
            tracking_mode=Component.TrackingMode.BULK,
        )
        self.bulk_stock = LabStock.objects.create(
            lab=self.lab,
            component=self.bulk_comp,
            total_quantity=10,
            unavailable_quantity=0,
        )

        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=10,
            status=BorrowRequest.Status.APPROVED,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=self.bulk_comp,
            requested_quantity=1,
            approved_quantity=1,
            status=RequestItem.Status.APPROVED,
        )
        BulkReservation.objects.create(
            request_item=item,
            lab_stock=self.bulk_stock,
            quantity=1,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() + timedelta(days=2),
        )

        loan = Loan.objects.create(
            borrow_request=req,
            issued_by=self.admin,
            issued_at=timezone.now(),
            status=Loan.Status.OPEN,
        )
        self.loan_item = LoanItem.objects.create(
            request_item=item,
            quantity_issued=1,
            due_at=timezone.now() + timedelta(days=7),
            return_status=LoanItem.ReturnStatus.NOT_RETURNED,
        )

    def test_concurrent_return_safety(self):
        results = []
        errors = []
        loan_item_id = self.loan_item.id

        def attempt_return(worker_id):
            connection.close()
            try:
                from inventory.services import process_return
                from inventory.models import LoanItem, User
                user = User.objects.get(username="labadmin_conc")
                item = LoanItem.objects.get(pk=loan_item_id)
                process_return(
                    loan_item=item,
                    quantity_returned=1,
                    quantity_damaged=0,
                    quantity_lost=0,
                    performed_by=user,
                    return_note=f"Worker {worker_id}",
                )
                results.append(worker_id)
            except Exception as e:
                errors.append(e)
            finally:
                connection.close()

        t1 = threading.Thread(target=attempt_return, args=(1,))
        t2 = threading.Thread(target=attempt_return, args=(2,))

        t1.start()
        t2.start()
        t1.join()
        t2.join()

        # Exactly one worker must succeed, and exactly one worker must encounter a validation error
        self.assertEqual(len(results), 1)
        self.assertEqual(len(errors), 1)

        self.loan_item.refresh_from_db()
        self.assertEqual(self.loan_item.quantity_returned, 1)
        self.assertEqual(self.loan_item.return_status, LoanItem.ReturnStatus.RETURNED)


class ReservationExpiryCommandTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username="labadmin_exp",
            email="admin_exp@example.edu",
            password="AdminPassword123!",
            role=User.Role.ADMIN,
        )
        self.student = User.objects.create_user(
            username="student_exp",
            email="student_exp@example.edu",
            password="StudentPassword123!",
            role=User.Role.STUDENT,
            institutional_id="STU-EXP-01",
        )
        self.lab = Lab.objects.create(name="Expiry Lab", location="Room 102")
        self.policy = BorrowingPolicy.objects.create(
            name="Expiry Policy",
            role=User.Role.STUDENT,
            max_loan_days=7,
            max_quantity_per_request=10,
            is_active=True,
        )
        self.bulk_comp = Component.objects.create(
            name="Expiry ESP32",
            sku="DEV-EXP-01",
            category="Microcontrollers",
            tracking_mode=Component.TrackingMode.BULK,
        )
        self.bulk_stock = LabStock.objects.create(
            lab=self.lab,
            component=self.bulk_comp,
            total_quantity=10,
            unavailable_quantity=0,
        )
        self.indiv_comp = Component.objects.create(
            name="Expiry Multimeter",
            sku="EQ-EXP-01",
            category="Test Equipment",
            tracking_mode=Component.TrackingMode.INDIVIDUAL,
        )
        self.unit_healthy = EquipmentUnit.objects.create(
            component=self.indiv_comp,
            lab=self.lab,
            asset_tag="MM-EXP-01",
            serial_number="SN-EXP-01",
            status=EquipmentUnit.Status.RESERVED,
        )
        self.unit_damaged = EquipmentUnit.objects.create(
            component=self.indiv_comp,
            lab=self.lab,
            asset_tag="MM-EXP-02",
            serial_number="SN-EXP-02",
            status=EquipmentUnit.Status.DAMAGED,
        )

    def test_expired_bulk_reservation_released(self):
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=10,
            status=BorrowRequest.Status.APPROVED,
        )
        item = RequestItem.objects.create(
            borrow_request=req, component=self.bulk_comp, requested_quantity=2, approved_quantity=2
        )
        bulk_res = BulkReservation.objects.create(
            request_item=item,
            lab_stock=self.bulk_stock,
            quantity=2,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() - timedelta(hours=1),
        )

        call_command("expire_reservations")

        bulk_res.refresh_from_db()
        self.assertEqual(bulk_res.status, BulkReservation.Status.EXPIRED)
        self.assertIsNotNone(bulk_res.released_at)
        self.assertEqual(self.bulk_stock.total_quantity, 10)

    def test_unexpired_and_converted_reservations_not_expired(self):
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=10,
            status=BorrowRequest.Status.APPROVED,
        )
        item1 = RequestItem.objects.create(
            borrow_request=req, component=self.bulk_comp, requested_quantity=2, approved_quantity=2
        )
        item2 = RequestItem.objects.create(
            borrow_request=req, component=self.indiv_comp, requested_quantity=1, approved_quantity=1
        )
        res_active_future = BulkReservation.objects.create(
            request_item=item1,
            lab_stock=self.bulk_stock,
            quantity=2,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() + timedelta(hours=24),
        )
        res_converted_past = EquipmentReservation.objects.create(
            request_item=item2,
            equipment_unit=self.unit_healthy,
            status=EquipmentReservation.Status.CONVERTED,
            created_by=self.admin,
            expires_at=timezone.now() - timedelta(hours=1),
        )

        call_command("expire_reservations")

        res_active_future.refresh_from_db()
        res_converted_past.refresh_from_db()
        self.assertEqual(res_active_future.status, BulkReservation.Status.ACTIVE)
        self.assertEqual(res_converted_past.status, EquipmentReservation.Status.CONVERTED)

    def test_expired_equipment_reservation_unit_status(self):
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=10,
            status=BorrowRequest.Status.APPROVED,
        )
        item = RequestItem.objects.create(
            borrow_request=req, component=self.indiv_comp, requested_quantity=2, approved_quantity=2
        )
        res_healthy = EquipmentReservation.objects.create(
            request_item=item,
            equipment_unit=self.unit_healthy,
            status=EquipmentReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() - timedelta(hours=2),
        )
        res_damaged = EquipmentReservation.objects.create(
            request_item=item,
            equipment_unit=self.unit_damaged,
            status=EquipmentReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() - timedelta(hours=2),
        )

        call_command("expire_reservations")

        res_healthy.refresh_from_db()
        res_damaged.refresh_from_db()
        self.unit_healthy.refresh_from_db()
        self.unit_damaged.refresh_from_db()

        self.assertEqual(res_healthy.status, EquipmentReservation.Status.EXPIRED)
        self.assertEqual(res_damaged.status, EquipmentReservation.Status.EXPIRED)

        # Healthy unit returns to AVAILABLE, Damaged unit remains DAMAGED
        self.assertEqual(self.unit_healthy.status, EquipmentUnit.Status.AVAILABLE)
        self.assertEqual(self.unit_damaged.status, EquipmentUnit.Status.DAMAGED)

    def test_repeated_runs_idempotent(self):
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=10,
            status=BorrowRequest.Status.APPROVED,
        )
        item = RequestItem.objects.create(
            borrow_request=req, component=self.bulk_comp, requested_quantity=1, approved_quantity=1
        )
        BulkReservation.objects.create(
            request_item=item,
            lab_stock=self.bulk_stock,
            quantity=1,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() - timedelta(hours=1),
        )

        call_command("expire_reservations")
        call_command("expire_reservations")

        res = BulkReservation.objects.get(request_item=item)
        self.assertEqual(res.status, BulkReservation.Status.EXPIRED)


class FacultyLabScopingAPITests(APITestCase):
    def setUp(self):
        # Users
        self.admin = User.objects.create_user(
            username="labadmin_scope",
            email="admin_scope@example.edu",
            password="AdminPassword123!",
            role=User.Role.ADMIN,
        )
        self.faculty_a = User.objects.create_user(
            username="faculty_a",
            email="faculty_a@example.edu",
            password="FacultyPassword123!",
            role=User.Role.FACULTY,
        )
        self.student = User.objects.create_user(
            username="student_scope",
            email="student_scope@example.edu",
            password="StudentPassword123!",
            role=User.Role.STUDENT,
            institutional_id="STU-SCOPE-01",
        )

        self.token_faculty_a = self._get_token("faculty_a", "FacultyPassword123!")
        self.token_admin = self._get_token("labadmin_scope", "AdminPassword123!")

        # Labs
        self.lab_a = Lab.objects.create(name="Lab Alpha", location="Building A")
        self.lab_b = Lab.objects.create(name="Lab Beta", location="Building B")

        # Assign faculty_a to Lab A (via LabSession)
        self.course = Course.objects.create(code="CS101", name="Intro CS")
        self.session_a = LabSession.objects.create(
            course=self.course,
            lab=self.lab_a,
            faculty=self.faculty_a,
            starts_at=timezone.now() + timedelta(days=1),
            ends_at=timezone.now() + timedelta(days=1, hours=2),
            expected_students=15,
        )

        # Policy
        self.policy = BorrowingPolicy.objects.create(
            name="Scope Policy",
            role=User.Role.STUDENT,
            max_loan_days=7,
            max_quantity_per_request=5,
            is_active=True,
        )

        # Bulk Component & Stock
        self.comp = Component.objects.create(
            name="Resistor Kit",
            sku="RES-KIT-01",
            category="Components",
            tracking_mode=Component.TrackingMode.BULK,
        )
        self.stock_a = LabStock.objects.create(lab=self.lab_a, component=self.comp, total_quantity=10)
        self.stock_b = LabStock.objects.create(lab=self.lab_b, component=self.comp, total_quantity=10)

        # Create BorrowRequest, Loan, Fine, Dispute in Lab A
        self.req_a = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab_a,
            policy=self.policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=5,
            status=BorrowRequest.Status.APPROVED,
        )
        self.item_a = RequestItem.objects.create(borrow_request=self.req_a, component=self.comp, requested_quantity=1, approved_quantity=1)
        self.loan_a = Loan.objects.create(borrow_request=self.req_a, issued_by=self.admin, issued_at=timezone.now(), status=Loan.Status.OPEN)
        self.loan_item_a = LoanItem.objects.create(request_item=self.item_a, quantity_issued=1, due_at=timezone.now() + timedelta(days=7))
        self.fine_a = Fine.objects.create(
            loan_item=self.loan_item_a, fine_type=Fine.FineType.OVERDUE, amount=Decimal("10.00"), status=Fine.Status.OPEN, reason="Overdue", assessed_by=self.admin, idempotency_key="fine-lab-a"
        )
        self.dispute_a = Dispute.objects.create(fine=self.fine_a, raised_by=self.student, description="Dispute Lab A", status=Dispute.Status.OPEN)

        # Create BorrowRequest, Loan, Fine, Dispute in Lab B (Faculty A is NOT assigned to Lab B)
        self.req_b = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab_b,
            policy=self.policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=7,
            policy_max_quantity=5,
            status=BorrowRequest.Status.APPROVED,
        )
        self.item_b = RequestItem.objects.create(borrow_request=self.req_b, component=self.comp, requested_quantity=1, approved_quantity=1)
        self.loan_b = Loan.objects.create(borrow_request=self.req_b, issued_by=self.admin, issued_at=timezone.now(), status=Loan.Status.OPEN)
        self.loan_item_b = LoanItem.objects.create(request_item=self.item_b, quantity_issued=1, due_at=timezone.now() + timedelta(days=7))
        self.fine_b = Fine.objects.create(
            loan_item=self.loan_item_b, fine_type=Fine.FineType.OVERDUE, amount=Decimal("10.00"), status=Fine.Status.OPEN, reason="Overdue", assessed_by=self.admin, idempotency_key="fine-lab-b"
        )
        self.dispute_b = Dispute.objects.create(fine=self.fine_b, raised_by=self.student, description="Dispute Lab B", status=Dispute.Status.OPEN)

    def _get_token(self, username, password):
        resp = self.client.post(
            reverse("inventory:auth-token-obtain"),
            {"username": username, "password": password},
        )
        return resp.data["access"]

    def test_faculty_queryset_scoping_list_and_retrieve(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.token_faculty_a}")

        # 1. Borrow Requests
        resp_req = self.client.get(reverse("inventory:borrow-request-list"))
        results_req = resp_req.data["results"] if "results" in resp_req.data else resp_req.data
        req_ids = [r["id"] for r in results_req]
        self.assertIn(self.req_a.id, req_ids)
        self.assertNotIn(self.req_b.id, req_ids)

        resp_req_b = self.client.get(reverse("inventory:borrow-request-detail", args=[self.req_b.id]))
        self.assertEqual(resp_req_b.status_code, status.HTTP_404_NOT_FOUND)

        # 2. Loans
        resp_loans = self.client.get(reverse("inventory:loan-list"))
        results_loans = resp_loans.data["results"] if "results" in resp_loans.data else resp_loans.data
        loan_ids = [l["id"] for l in results_loans]
        self.assertIn(self.loan_a.id, loan_ids)
        self.assertNotIn(self.loan_b.id, loan_ids)

        resp_loan_b = self.client.get(reverse("inventory:loan-detail", args=[self.loan_b.id]))
        self.assertEqual(resp_loan_b.status_code, status.HTTP_404_NOT_FOUND)

        # 3. Fines
        resp_fines = self.client.get(reverse("inventory:fine-list"))
        results_fines = resp_fines.data["results"] if "results" in resp_fines.data else resp_fines.data
        fine_ids = [f["id"] for f in results_fines]
        self.assertIn(self.fine_a.id, fine_ids)
        self.assertNotIn(self.fine_b.id, fine_ids)

        resp_fine_b = self.client.get(reverse("inventory:fine-detail", args=[self.fine_b.id]))
        self.assertEqual(resp_fine_b.status_code, status.HTTP_404_NOT_FOUND)

        # 4. Disputes
        resp_disputes = self.client.get(reverse("inventory:dispute-list"))
        results_disputes = resp_disputes.data["results"] if "results" in resp_disputes.data else resp_disputes.data
        dispute_ids = [d["id"] for d in results_disputes]
        self.assertIn(self.dispute_a.id, dispute_ids)
        self.assertNotIn(self.dispute_b.id, dispute_ids)

        resp_dispute_b = self.client.get(reverse("inventory:dispute-detail", args=[self.dispute_b.id]))
        self.assertEqual(resp_dispute_b.status_code, status.HTTP_404_NOT_FOUND)

    def test_admin_access_unrestricted(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.token_admin}")

        resp_req = self.client.get(reverse("inventory:borrow-request-list"))
        results_req = resp_req.data["results"] if "results" in resp_req.data else resp_req.data
        req_ids = [r["id"] for r in results_req]
        self.assertIn(self.req_a.id, req_ids)
        self.assertIn(self.req_b.id, req_ids)

        resp_req_b = self.client.get(reverse("inventory:borrow-request-detail", args=[self.req_b.id]))
        self.assertEqual(resp_req_b.status_code, status.HTTP_200_OK)

    def test_faculty_action_on_unrelated_lab_rejected(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.token_faculty_a}")

        # Faculty A attempts to resolve dispute for Lab B -> 403 Forbidden
        resolve_url = reverse("inventory:dispute-resolve", args=[self.dispute_b.id])
        resp = self.client.post(resolve_url, {"status": "UPHELD", "resolution_note": "Unassigned attempt"})
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

        # Faculty A attempts to waive fine for Lab B -> 403 Forbidden
        waive_url = reverse("inventory:fine-waive", args=[self.fine_b.id])
        resp_waive = self.client.post(waive_url, {})
        self.assertEqual(resp_waive.status_code, status.HTTP_403_FORBIDDEN)


class SeedDemoDataCommandTests(APITestCase):
    """
    Tests for `python manage.py seed_demo_data`.
    Verifies data creation, strict idempotency, and that existing quantities are never overwritten.
    """

    def test_seed_demo_data_populates_catalogue(self):
        call_command("seed_demo_data")

        self.assertEqual(Lab.objects.count(), 3)
        self.assertEqual(Component.objects.count(), 9)
        self.assertEqual(BorrowingPolicy.objects.filter(is_active=True).count(), 2)
        self.assertTrue(LabStock.objects.count() >= 10)
        self.assertTrue(EquipmentUnit.objects.count() >= 15)
        self.assertEqual(Course.objects.count(), 3)

        # Verify Arduino Uno equipment units are created and available
        arduinos = EquipmentUnit.objects.filter(component__sku="MCU-ARD-UNO-R3")
        self.assertEqual(arduinos.count(), 7)
        for unit in arduinos:
            self.assertEqual(unit.status, EquipmentUnit.Status.AVAILABLE)

        # Verify student borrowing policy is active
        student_policy = BorrowingPolicy.objects.get(role=User.Role.STUDENT, is_active=True)
        self.assertEqual(student_policy.max_loan_days, 7)
        self.assertEqual(student_policy.max_quantity_per_request, 5)

    def test_seed_demo_data_is_idempotent_and_preserves_quantities(self):
        # 1. Initial run
        call_command("seed_demo_data")
        labs_count = Lab.objects.count()
        comps_count = Component.objects.count()
        stocks_count = LabStock.objects.count()
        units_count = EquipmentUnit.objects.count()
        policies_count = BorrowingPolicy.objects.count()

        # 2. Modify an existing stock quantity to simulate active inventory movements
        test_stock = LabStock.objects.first()
        original_qty = test_stock.total_quantity
        test_stock.total_quantity = original_qty + 250
        test_stock.save(update_fields=["total_quantity", "updated_at"])

        # 3. Repeat run
        call_command("seed_demo_data")

        # 4. Assert no duplicates were created
        self.assertEqual(Lab.objects.count(), labs_count)
        self.assertEqual(Component.objects.count(), comps_count)
        self.assertEqual(LabStock.objects.count(), stocks_count)
        self.assertEqual(EquipmentUnit.objects.count(), units_count)
        self.assertEqual(BorrowingPolicy.objects.count(), policies_count)

        # 5. Assert the modified quantity was preserved and NOT overwritten
        test_stock.refresh_from_db()
        self.assertEqual(test_stock.total_quantity, original_qty + 250)

    def test_seed_demo_data_dry_run_rolls_back(self):
        call_command("seed_demo_data", dry_run=True)

        self.assertEqual(Lab.objects.count(), 0)
        self.assertEqual(Component.objects.count(), 0)
        self.assertEqual(LabStock.objects.count(), 0)
        self.assertEqual(EquipmentUnit.objects.count(), 0)
        self.assertEqual(BorrowingPolicy.objects.count(), 0)


class AdminDashboardApiTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username="admin_dash",
            password="AdminPassword123!",
            role=User.Role.ADMIN,
        )
        self.student = User.objects.create_user(
            username="student_dash",
            password="StudentPassword123!",
            role=User.Role.STUDENT,
        )
        self.faculty = User.objects.create_user(
            username="faculty_dash",
            password="FacultyPassword123!",
            role=User.Role.FACULTY,
        )
        self.lab = Lab.objects.create(name="Embedded Systems Lab", location="Room 201")
        self.bulk_comp = Component.objects.create(
            name="STM32 Nucleo Board",
            sku="DEV-STM32-01",
            tracking_mode=Component.TrackingMode.BULK,
        )
        self.stock = LabStock.objects.create(
            lab=self.lab,
            component=self.bulk_comp,
            total_quantity=20,
            unavailable_quantity=0,
        )
        self.unit_comp = Component.objects.create(
            name="Rigol Oscilloscope 100MHz",
            sku="EQ-OSC-RIGOL-01",
            tracking_mode=Component.TrackingMode.INDIVIDUAL,
        )
        self.unit = EquipmentUnit.objects.create(
            lab=self.lab,
            component=self.unit_comp,
            asset_tag="RIGOL-OSC-001",
            status=EquipmentUnit.Status.AVAILABLE,
        )

    def _get_token(self, username, password):
        resp = self.client.post(
            reverse("inventory:auth-token-obtain"),
            {"username": username, "password": password},
        )
        return resp.data["access"]

    def test_stock_adjustment_requires_admin_and_creates_audit_transaction(self):
        student_token = self._get_token("student_dash", "StudentPassword123!")
        admin_token = self._get_token("admin_dash", "AdminPassword123!")

        adjust_url = reverse("inventory:lab-stock-adjust", kwargs={"pk": self.stock.pk})

        # 1. Student is forbidden
        res = self.client.post(
            adjust_url,
            {"quantity_delta": 10, "transaction_type": "RECEIPT", "reason": "Procurement delivery"},
            HTTP_AUTHORIZATION=f"Bearer {student_token}",
        )
        self.assertEqual(res.status_code, 403)

        # 2. Admin successfully adjusts
        res = self.client.post(
            adjust_url,
            {"quantity_delta": 10, "transaction_type": "RECEIPT", "reason": "Procurement delivery"},
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, 200)
        self.stock.refresh_from_db()
        self.assertEqual(self.stock.total_quantity, 30)

        # 3. Transaction record exists
        tx = InventoryTransaction.objects.filter(lab_stock=self.stock).latest("occurred_at")
        self.assertEqual(tx.quantity_delta, 10)
        self.assertEqual(tx.transaction_type, InventoryTransaction.TransactionType.RECEIPT)
        self.assertEqual(tx.performed_by, self.admin)
        self.assertEqual(tx.reason, "Procurement delivery")

    def test_direct_patch_total_quantity_is_prohibited(self):
        admin_token = self._get_token("admin_dash", "AdminPassword123!")
        stock_url = reverse("inventory:lab-stock-detail", kwargs={"pk": self.stock.pk})

        res = self.client.patch(
            stock_url,
            {"total_quantity": 500},
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("Direct modification of total_quantity is prohibited", str(res.data))

    def test_stock_adjustment_bounds(self):
        admin_token = self._get_token("admin_dash", "AdminPassword123!")
        adjust_url = reverse("inventory:lab-stock-adjust", kwargs={"pk": self.stock.pk})

        # Delta = 0 rejected
        res = self.client.post(
            adjust_url,
            {"quantity_delta": 0, "transaction_type": "ADJUSTMENT", "reason": "Zero test"},
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, 400)

        # Reducing beyond total rejected
        res = self.client.post(
            adjust_url,
            {"quantity_delta": -999, "transaction_type": "WRITE_OFF", "reason": "Excess reduction"},
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, 400)

    def test_equipment_retire_action(self):
        student_token = self._get_token("student_dash", "StudentPassword123!")
        admin_token = self._get_token("admin_dash", "AdminPassword123!")
        retire_url = reverse("inventory:equipment-retire", kwargs={"pk": self.unit.pk})

        # Student forbidden
        res = self.client.post(
            retire_url,
            {"reason": "Screen broken"},
            HTTP_AUTHORIZATION=f"Bearer {student_token}",
        )
        self.assertEqual(res.status_code, 403)

        # Admin succeeds
        res = self.client.post(
            retire_url,
            {"reason": "Screen cracked beyond economical repair"},
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, 200)
        self.unit.refresh_from_db()
        self.assertEqual(self.unit.status, EquipmentUnit.Status.RETIRED)

        # Audit tx exists
        tx = InventoryTransaction.objects.filter(equipment_unit=self.unit).latest("occurred_at")
        self.assertEqual(tx.transaction_type, InventoryTransaction.TransactionType.WRITE_OFF)
        self.assertEqual(tx.quantity_delta, -1)

    def test_inventory_transactions_audit_endpoint(self):
        student_token = self._get_token("student_dash", "StudentPassword123!")
        admin_token = self._get_token("admin_dash", "AdminPassword123!")
        tx_url = reverse("inventory:inventory-transaction-list")

        # Student forbidden
        res = self.client.get(tx_url, HTTP_AUTHORIZATION=f"Bearer {student_token}")
        self.assertEqual(res.status_code, 403)

        # Admin gets list
        res = self.client.get(tx_url, HTTP_AUTHORIZATION=f"Bearer {admin_token}")
        self.assertEqual(res.status_code, 200)

    def test_user_management_endpoints(self):
        student_token = self._get_token("student_dash", "StudentPassword123!")
        admin_token = self._get_token("admin_dash", "AdminPassword123!")
        users_url = reverse("inventory:user-management-list")
        student_detail_url = reverse("inventory:user-management-detail", kwargs={"pk": self.student.pk})
        admin_detail_url = reverse("inventory:user-management-detail", kwargs={"pk": self.admin.pk})

        # Student forbidden
        res = self.client.get(users_url, HTTP_AUTHORIZATION=f"Bearer {student_token}")
        self.assertEqual(res.status_code, 403)

        # Admin lists users
        res = self.client.get(users_url, HTTP_AUTHORIZATION=f"Bearer {admin_token}")
        self.assertEqual(res.status_code, 200)

        # Admin promotes student to FACULTY
        res = self.client.patch(
            student_detail_url,
            {"role": "FACULTY"},
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, 200)
        self.student.refresh_from_db()
        self.assertEqual(self.student.role, User.Role.FACULTY)

        # Admin cannot demote themselves from ADMIN
        res = self.client.patch(
            admin_detail_url,
            {"role": "STUDENT"},
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, 403)


class RoleBasedAccessControlAPITests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username="admin_rbac",
            password="AdminPassword123!",
            role=User.Role.ADMIN,
        )
        self.faculty = User.objects.create_user(
            username="faculty_rbac",
            password="FacultyPassword123!",
            role=User.Role.FACULTY,
        )
        self.student = User.objects.create_user(
            username="student_rbac",
            password="StudentPassword123!",
            role=User.Role.STUDENT,
        )
        self.lab = Lab.objects.create(name="Robotics Lab", location="Room 101")
        self.comp = Component.objects.create(
            name="Arduino Uno",
            sku="DEV-ARD-01",
            tracking_mode=Component.TrackingMode.BULK,
        )
        self.stock = LabStock.objects.create(
            lab=self.lab,
            component=self.comp,
            total_quantity=50,
            unavailable_quantity=0,
        )
        self.student_policy = BorrowingPolicy.objects.create(
            name="Default Student Policy",
            role=User.Role.STUDENT,
            max_loan_days=14,
            max_quantity_per_request=5,
            is_active=True,
        )
        self.faculty_policy = BorrowingPolicy.objects.create(
            name="Default Faculty Policy",
            role=User.Role.FACULTY,
            max_loan_days=30,
            max_quantity_per_request=20,
            is_active=True,
        )

    def _get_token(self, username, password):
        resp = self.client.post(
            reverse("inventory:auth-token-obtain"),
            {"username": username, "password": password},
        )
        return resp.data["access"]

    def test_admin_cannot_create_borrowing_request(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        payload = {
            "lab": self.lab.id,
            "purpose": "COURSEWORK",
            "purpose_description": "Admin attempt to borrow",
            "items": [{"component": self.comp.id, "requested_quantity": 1}],
        }
        res = self.client.post(
            reverse("inventory:borrow-request-list"),
            payload,
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertIn("Administrators are not permitted to submit borrowing requests", str(res.data))

    def test_student_and_faculty_can_create_borrowing_requests(self):
        student_token = self._get_token("student_rbac", "StudentPassword123!")
        faculty_token = self._get_token("faculty_rbac", "FacultyPassword123!")

        # Student creates borrow request
        student_payload = {
            "lab": self.lab.id,
            "purpose": "COURSEWORK",
            "purpose_description": "Class assignment",
            "items": [{"component": self.comp.id, "requested_quantity": 2}],
        }
        res_stu = self.client.post(
            reverse("inventory:borrow-request-list"),
            student_payload,
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {student_token}",
        )
        self.assertEqual(res_stu.status_code, status.HTTP_201_CREATED)

        # Faculty creates borrow request
        faculty_payload = {
            "lab": self.lab.id,
            "purpose": "RESEARCH",
            "purpose_description": "Lab research work",
            "items": [{"component": self.comp.id, "requested_quantity": 3}],
        }
        res_fac = self.client.post(
            reverse("inventory:borrow-request-list"),
            faculty_payload,
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {faculty_token}",
        )
        self.assertEqual(res_fac.status_code, status.HTTP_201_CREATED)

    def test_student_forbidden_from_staff_review_and_loan_issuance(self):
        student_token = self._get_token("student_rbac", "StudentPassword123!")

        # Create submitted request
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )

        # Student attempt approve
        res_app = self.client.post(
            reverse("inventory:borrow-request-approve", args=[req.id]),
            {"review_note": "Self approve attempt"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {student_token}",
        )
        self.assertEqual(res_app.status_code, status.HTTP_403_FORBIDDEN)

        # Student attempt reject
        res_rej = self.client.post(
            reverse("inventory:borrow-request-reject", args=[req.id]),
            {"review_note": "Self reject attempt"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {student_token}",
        )
        self.assertEqual(res_rej.status_code, status.HTTP_403_FORBIDDEN)

        # Student attempt issue loan
        res_iss = self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            {"issue_note": "Self issue attempt"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {student_token}",
        )
        self.assertEqual(res_iss.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_can_approve_borrow_request_and_creates_reservation(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=self.comp,
            requested_quantity=3,
            approved_quantity=0,
            status=RequestItem.Status.PENDING,
        )

        res = self.client.post(
            reverse("inventory:borrow-request-approve", args=[req.id]),
            {"review_note": "Admin approved for coursework"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        req.refresh_from_db()
        item.refresh_from_db()
        self.assertEqual(req.status, BorrowRequest.Status.APPROVED)
        self.assertEqual(req.reviewed_by, self.admin)
        self.assertEqual(req.review_note, "Admin approved for coursework")
        self.assertEqual(item.status, RequestItem.Status.APPROVED)
        self.assertEqual(item.approved_quantity, 3)

        # Verify BulkReservation was created
        resv = BulkReservation.objects.filter(request_item=item, status=BulkReservation.Status.ACTIVE).first()
        self.assertIsNotNone(resv)
        self.assertEqual(resv.quantity, 3)

    def test_admin_can_reject_borrow_request_with_reason(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=self.comp,
            requested_quantity=2,
            approved_quantity=0,
            status=RequestItem.Status.PENDING,
        )

        res = self.client.post(
            reverse("inventory:borrow-request-reject", args=[req.id]),
            {"review_note": "Component is reserved for scheduled workshop"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        req.refresh_from_db()
        item.refresh_from_db()
        self.assertEqual(req.status, BorrowRequest.Status.REJECTED)
        self.assertEqual(req.reviewed_by, self.admin)
        self.assertEqual(req.review_note, "Component is reserved for scheduled workshop")
        self.assertEqual(item.status, RequestItem.Status.REJECTED)
        self.assertEqual(item.decision_note, "Component is reserved for scheduled workshop")

    def test_admin_reject_requires_reason(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        res = self.client.post(
            reverse("inventory:borrow-request-reject", args=[req.id]),
            {"review_note": ""},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_admin_cannot_approve_already_approved_request(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.APPROVED,
        )
        res = self.client.post(
            reverse("inventory:borrow-request-approve", args=[req.id]),
            {"review_note": "Try re-approving"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Cannot approve request in status 'APPROVED'", str(res.data))

    def test_admin_approval_enforces_stock_availability(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        # Set stock total to 2 units
        self.stock.total_quantity = 2
        self.stock.save(update_fields=["total_quantity"])

        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        RequestItem.objects.create(
            borrow_request=req,
            component=self.comp,
            requested_quantity=5,  # Exceeds available stock 2
            approved_quantity=0,
            status=RequestItem.Status.PENDING,
        )

        res = self.client.post(
            reverse("inventory:borrow-request-approve", args=[req.id]),
            {"review_note": "Approve exceeding stock"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Insufficient available bulk stock", str(res.data))

    def test_admin_approval_equipment_units_insufficient_availability(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        eq_comp = Component.objects.create(
            name="Digital Multimeter",
            sku="TEST-DMM-REG-01",
            tracking_mode=Component.TrackingMode.INDIVIDUAL,
        )
        # Create only 2 units in the lab
        u1 = EquipmentUnit.objects.create(
            component=eq_comp,
            lab=self.lab,
            asset_tag="TAG-DMM-REG-01",
            status=EquipmentUnit.Status.AVAILABLE,
        )
        u2 = EquipmentUnit.objects.create(
            component=eq_comp,
            lab=self.lab,
            asset_tag="TAG-DMM-REG-02",
            status=EquipmentUnit.Status.AVAILABLE,
        )

        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=eq_comp,
            requested_quantity=3,  # Request 3, but only 2 available
            approved_quantity=0,
            status=RequestItem.Status.PENDING,
        )

        res = self.client.post(
            reverse("inventory:borrow-request-approve", args=[req.id]),
            {"review_note": "Admin approving 3 units"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Insufficient available equipment units for 'Digital Multimeter'", str(res.data))
        self.assertIn("Required: 3, Available: 2", str(res.data))

        req.refresh_from_db()
        item.refresh_from_db()
        self.assertEqual(req.status, BorrowRequest.Status.SUBMITTED)
        self.assertEqual(item.status, RequestItem.Status.PENDING)
        self.assertEqual(EquipmentReservation.objects.filter(request_item=item).count(), 0)
        u1.refresh_from_db()
        u2.refresh_from_db()
        self.assertEqual(u1.status, EquipmentUnit.Status.AVAILABLE)
        self.assertEqual(u2.status, EquipmentUnit.Status.AVAILABLE)

    def test_admin_approval_equipment_units_successful_reservation_of_three_units(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        eq_comp = Component.objects.create(
            name="Benchtop Power Supply",
            sku="TEST-PWR-REG-02",
            tracking_mode=Component.TrackingMode.INDIVIDUAL,
        )
        # Create 3 available units
        units = [
            EquipmentUnit.objects.create(
                component=eq_comp,
                lab=self.lab,
                asset_tag=f"TAG-PWR-REG-{i:02d}",
                status=EquipmentUnit.Status.AVAILABLE,
            )
            for i in range(1, 4)
        ]

        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=eq_comp,
            requested_quantity=3,
            approved_quantity=0,
            status=RequestItem.Status.PENDING,
        )

        res = self.client.post(
            reverse("inventory:borrow-request-approve", args=[req.id]),
            {"review_note": "Admin approving all 3 available units"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)

        req.refresh_from_db()
        item.refresh_from_db()
        self.assertEqual(req.status, BorrowRequest.Status.APPROVED)
        self.assertEqual(item.status, RequestItem.Status.APPROVED)
        self.assertEqual(item.approved_quantity, 3)

        reservations = EquipmentReservation.objects.filter(request_item=item, status=EquipmentReservation.Status.ACTIVE)
        self.assertEqual(reservations.count(), 3)
        reserved_unit_ids = set(reservations.values_list("equipment_unit_id", flat=True))
        self.assertEqual(reserved_unit_ids, {u.id for u in units})

        for u in units:
            u.refresh_from_db()
            self.assertEqual(u.status, EquipmentUnit.Status.RESERVED)

    def test_admin_approval_equipment_units_prevents_double_booking_auto_selection(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        eq_comp = Component.objects.create(
            name="Oscilloscope",
            sku="TEST-OSC-REG-03",
            tracking_mode=Component.TrackingMode.INDIVIDUAL,
        )
        # Create 3 units, but 1 is already actively reserved
        u1 = EquipmentUnit.objects.create(
            component=eq_comp,
            lab=self.lab,
            asset_tag="TAG-OSC-REG-01",
            status=EquipmentUnit.Status.AVAILABLE,
        )
        u2 = EquipmentUnit.objects.create(
            component=eq_comp,
            lab=self.lab,
            asset_tag="TAG-OSC-REG-02",
            status=EquipmentUnit.Status.AVAILABLE,
        )
        u3 = EquipmentUnit.objects.create(
            component=eq_comp,
            lab=self.lab,
            asset_tag="TAG-OSC-REG-03",
            status=EquipmentUnit.Status.RESERVED,
        )

        prior_req = BorrowRequest.objects.create(
            requester=self.faculty,
            lab=self.lab,
            policy=self.faculty_policy,
            purpose=BorrowRequest.Purpose.TEACHING,
            policy_max_loan_days=30,
            policy_max_quantity=20,
            status=BorrowRequest.Status.APPROVED,
        )
        prior_item = RequestItem.objects.create(
            borrow_request=prior_req,
            component=eq_comp,
            requested_quantity=1,
            approved_quantity=1,
            status=RequestItem.Status.APPROVED,
        )
        EquipmentReservation.objects.create(
            request_item=prior_item,
            equipment_unit=u3,
            status=EquipmentReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() + timezone.timedelta(days=2),
        )

        # Student requests 3 units, but only 2 are available
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=eq_comp,
            requested_quantity=3,
            approved_quantity=0,
            status=RequestItem.Status.PENDING,
        )

        res = self.client.post(
            reverse("inventory:borrow-request-approve", args=[req.id]),
            {"review_note": "Attempt approval with shortage due to existing reservation"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Insufficient available equipment units", str(res.data))
        self.assertIn("Required: 3, Available: 2", str(res.data))
        self.assertEqual(EquipmentReservation.objects.filter(request_item=item).count(), 0)

    def test_admin_approval_equipment_units_manual_unit_ids_validation(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        eq_comp = Component.objects.create(
            name="Function Generator",
            sku="TEST-GEN-REG-04",
            tracking_mode=Component.TrackingMode.INDIVIDUAL,
        )
        u1 = EquipmentUnit.objects.create(
            component=eq_comp,
            lab=self.lab,
            asset_tag="TAG-GEN-REG-01",
            status=EquipmentUnit.Status.AVAILABLE,
        )
        u2 = EquipmentUnit.objects.create(
            component=eq_comp,
            lab=self.lab,
            asset_tag="TAG-GEN-REG-02",
            status=EquipmentUnit.Status.RESERVED,
        )

        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=eq_comp,
            requested_quantity=2,
            approved_quantity=0,
            status=RequestItem.Status.PENDING,
        )

        # 1. Duplicate IDs rejected
        res_dup = self.client.post(
            reverse("inventory:borrow-request-approve", args=[req.id]),
            {
                "review_note": "Approve duplicate IDs",
                "items": [
                    {"item_id": item.id, "approved_quantity": 2, "unit_ids": [u1.id, u1.id]}
                ],
            },
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_dup.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Duplicate unit IDs provided", str(res_dup.data))

        # 2. Already reserved unit rejected
        res_res = self.client.post(
            reverse("inventory:borrow-request-approve", args=[req.id]),
            {
                "review_note": "Approve reserved unit",
                "items": [
                    {"item_id": item.id, "approved_quantity": 2, "unit_ids": [u1.id, u2.id]}
                ],
            },
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("is not available for reservation", str(res_res.data))

    def test_admin_can_issue_loan_for_approved_bulk_request(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.APPROVED,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=self.comp,
            requested_quantity=3,
            approved_quantity=3,
            status=RequestItem.Status.APPROVED,
        )
        resv = BulkReservation.objects.create(
            request_item=item,
            lab_stock=self.stock,
            quantity=3,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() + timezone.timedelta(days=2),
        )

        res = self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            {"issue_note": "Handed over at counter #1"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data["borrow_request_id"], req.id)
        self.assertEqual(res.data["status"], "OPEN")

        req.refresh_from_db()
        item.refresh_from_db()
        resv.refresh_from_db()
        self.assertEqual(req.status, BorrowRequest.Status.FULFILLED)
        self.assertEqual(item.status, RequestItem.Status.ISSUED)
        self.assertEqual(resv.status, BulkReservation.Status.CONVERTED)

        loan = Loan.objects.get(borrow_request=req)
        self.assertEqual(loan.status, Loan.Status.OPEN)
        self.assertEqual(loan.issued_by, self.admin)
        self.assertEqual(loan.issue_note, "Handed over at counter #1")

        loan_item = LoanItem.objects.get(request_item=item)
        self.assertEqual(loan_item.quantity_issued, 3)
        self.assertEqual(loan_item.return_status, LoanItem.ReturnStatus.NOT_RETURNED)

        tx = InventoryTransaction.objects.filter(related_loan_item=loan_item).first()
        self.assertIsNotNone(tx)
        self.assertEqual(tx.transaction_type, InventoryTransaction.TransactionType.ISSUE)
        self.assertEqual(tx.quantity_delta, -3)

    def test_admin_can_issue_loan_for_approved_equipment_request(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        eq_comp = Component.objects.create(
            name="Digital Multimeter",
            sku="TEST-DMM-ISSUE-01",
            tracking_mode=Component.TrackingMode.INDIVIDUAL,
        )
        unit = EquipmentUnit.objects.create(
            component=eq_comp,
            lab=self.lab,
            asset_tag="TAG-DMM-ISSUE-01",
            status=EquipmentUnit.Status.RESERVED,
        )

        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.APPROVED,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=eq_comp,
            requested_quantity=1,
            approved_quantity=1,
            status=RequestItem.Status.APPROVED,
        )
        resv = EquipmentReservation.objects.create(
            request_item=item,
            equipment_unit=unit,
            status=EquipmentReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() + timezone.timedelta(days=2),
        )

        res = self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            {"issue_note": "Calibrated prior to issue"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)

        req.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        resv.refresh_from_db()

        self.assertEqual(req.status, BorrowRequest.Status.FULFILLED)
        self.assertEqual(item.status, RequestItem.Status.ISSUED)
        self.assertEqual(unit.status, EquipmentUnit.Status.ON_LOAN)
        self.assertEqual(resv.status, EquipmentReservation.Status.CONVERTED)

        loan_item = LoanItem.objects.get(request_item=item)
        assignment = LoanEquipment.objects.get(loan_item=loan_item, equipment_unit=unit)
        self.assertIsNotNone(assignment)
        self.assertIsNone(assignment.returned_at)

    def test_duplicate_loan_issuance_prevented(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.APPROVED,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=self.comp,
            requested_quantity=1,
            approved_quantity=1,
            status=RequestItem.Status.APPROVED,
        )
        BulkReservation.objects.create(
            request_item=item,
            lab_stock=self.stock,
            quantity=1,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() + timezone.timedelta(days=2),
        )

        # 1. First issuance succeeds
        res1 = self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            {"issue_note": "First issue"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res1.status_code, status.HTTP_201_CREATED)

        # 2. Second issuance fails
        res2 = self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            {"issue_note": "Attempt duplicate issue"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res2.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Loan.objects.filter(borrow_request=req).count(), 1)

    def test_cannot_issue_loan_for_unapproved_request(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        res = self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            {"issue_note": "Premature issue attempt"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Cannot issue loan for request in status 'SUBMITTED'", str(res.data))

    def test_issued_loan_visibility_across_roles(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        student_token = self._get_token("student_rbac", "StudentPassword123!")

        other_student = User.objects.create_user(
            username="other_student_rbac",
            password="OtherPassword123!",
            role=User.Role.STUDENT,
        )
        other_token = self._get_token("other_student_rbac", "OtherPassword123!")

        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.APPROVED,
        )
        item = RequestItem.objects.create(
            borrow_request=req,
            component=self.comp,
            requested_quantity=1,
            approved_quantity=1,
            status=RequestItem.Status.APPROVED,
        )
        BulkReservation.objects.create(
            request_item=item,
            lab_stock=self.stock,
            quantity=1,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() + timezone.timedelta(days=2),
        )

        res_issue = self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            {"issue_note": "Visibility test loan"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_issue.status_code, status.HTTP_201_CREATED)
        loan_id = res_issue.data["id"]

        # Admin lists loans -> sees this loan
        res_admin = self.client.get(
            reverse("inventory:loan-list"),
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_admin.status_code, status.HTTP_200_OK)
        admin_loan_ids = [l["id"] for l in res_admin.data["results"] if "results" in res_admin.data] if isinstance(res_admin.data, dict) else [l["id"] for l in res_admin.data]
        self.assertIn(loan_id, admin_loan_ids)

        # Borrower student lists loans -> sees this loan
        res_borrower = self.client.get(
            reverse("inventory:loan-list"),
            HTTP_AUTHORIZATION=f"Bearer {student_token}",
        )
        self.assertEqual(res_borrower.status_code, status.HTTP_200_OK)
        borrower_loan_ids = [l["id"] for l in res_borrower.data["results"] if "results" in res_borrower.data] if isinstance(res_borrower.data, dict) else [l["id"] for l in res_borrower.data]
        self.assertIn(loan_id, borrower_loan_ids)

        # Unrelated student lists loans -> does NOT see this loan
        res_other = self.client.get(
            reverse("inventory:loan-list"),
            HTTP_AUTHORIZATION=f"Bearer {other_token}",
        )
        self.assertEqual(res_other.status_code, status.HTTP_200_OK)
        other_loan_ids = [l["id"] for l in res_other.data["results"] if "results" in res_other.data] if isinstance(res_other.data, dict) else [l["id"] for l in res_other.data]
        self.assertNotIn(loan_id, other_loan_ids)

    def test_admin_fine_management_and_dispute_resolution(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        student_token = self._get_token("student_rbac", "StudentPassword123!")

        # Create borrow request, approve, and issue loan
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose="COURSEWORK",
            status=BorrowRequest.Status.APPROVED,
            policy_max_loan_days=14,
            policy_max_quantity=5,
        )
        req_item = RequestItem.objects.create(
            borrow_request=req,
            component=self.comp,
            requested_quantity=2,
            approved_quantity=2,
            status=RequestItem.Status.APPROVED,
        )
        BulkReservation.objects.create(
            request_item=req_item,
            lab_stock=self.stock,
            quantity=2,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() + timezone.timedelta(days=2),
        )
        self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        loan_item = LoanItem.objects.get(request_item=req_item)

        # Create an OPEN fine
        fine = Fine.objects.create(
            loan_item=loan_item,
            fine_type=Fine.FineType.OVERDUE,
            amount=Decimal("40.00"),
            status=Fine.Status.OPEN,
            reason="Returned 4 days overdue",
            assessed_by=self.admin,
            idempotency_key=f"fine-test-rbac-{loan_item.id}",
        )

        # 1. Admin lists fines -> verifies loan_id and borrow_request_id are returned
        res_fines = self.client.get(
            reverse("inventory:fine-list"),
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_fines.status_code, status.HTTP_200_OK)
        fines_data = res_fines.data["results"] if "results" in res_fines.data else res_fines.data
        matching = [f for f in fines_data if f["id"] == fine.id]
        self.assertEqual(len(matching), 1)
        self.assertEqual(matching[0]["loan_id"], req.loan.id)
        self.assertEqual(matching[0]["borrow_request_id"], req.id)
        self.assertEqual(matching[0]["recipient_username"], self.student.username)

        # 2. Student raises a dispute
        res_dispute = self.client.post(
            reverse("inventory:dispute-list"),
            {"fine": fine.id, "description": "Lab building was closed for emergency plumbing repairs."},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {student_token}",
        )
        self.assertEqual(res_dispute.status_code, status.HTTP_201_CREATED)
        dispute_id = res_dispute.data["id"]

        fine.refresh_from_db()
        self.assertEqual(fine.status, Fine.Status.DISPUTED)

        # 3. Admin lists disputes -> sees the dispute with nested fine details
        res_admin_disputes = self.client.get(
            reverse("inventory:dispute-list"),
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_admin_disputes.status_code, status.HTTP_200_OK)
        disputes_data = res_admin_disputes.data["results"] if "results" in res_admin_disputes.data else res_admin_disputes.data
        dispute_entry = next(d for d in disputes_data if d["id"] == dispute_id)
        self.assertEqual(dispute_entry["fine"], fine.id)

        # 4. Admin resolves dispute with UPHELD -> fine is automatically WAIVED
        res_resolve = self.client.post(
            reverse("inventory:dispute-resolve", args=[dispute_id]),
            {"status": "UPHELD", "resolution_note": "Campus maintenance notice confirmed; building was closed."},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_resolve.status_code, status.HTTP_200_OK)
        self.assertEqual(res_resolve.data["status"], "UPHELD")

        fine.refresh_from_db()
        self.assertEqual(fine.status, Fine.Status.WAIVED)
        self.assertIsNotNone(fine.resolved_at)

    def test_admin_can_mark_fine_paid(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")

        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose="COURSEWORK",
            status=BorrowRequest.Status.APPROVED,
            policy_max_loan_days=14,
            policy_max_quantity=5,
        )
        req_item = RequestItem.objects.create(
            borrow_request=req,
            component=self.comp,
            requested_quantity=1,
            approved_quantity=1,
            status=RequestItem.Status.APPROVED,
        )
        BulkReservation.objects.create(
            request_item=req_item,
            lab_stock=self.stock,
            quantity=1,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() + timezone.timedelta(days=2),
        )
        self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        loan_item = LoanItem.objects.get(request_item=req_item)

        fine = Fine.objects.create(
            loan_item=loan_item,
            fine_type=Fine.FineType.OVERDUE,
            amount=Decimal("15.00"),
            status=Fine.Status.OPEN,
            reason="Late return",
            assessed_by=self.admin,
            idempotency_key=f"fine-pay-test-{loan_item.id}",
        )

        res_pay = self.client.post(
            reverse("inventory:fine-pay", args=[fine.id]),
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_pay.status_code, status.HTTP_200_OK)
        self.assertEqual(res_pay.data["status"], "PAID")

        fine.refresh_from_db()
        self.assertEqual(fine.status, Fine.Status.PAID)
        self.assertIsNotNone(fine.resolved_at)

    def test_student_fine_visibility_isolation(self):
        student1_token = self._get_token("student_rbac", "StudentPassword123!")
        student2 = User.objects.create_user(
            username="student_isolation_2",
            password="StudentPassword123!",
            role=User.Role.STUDENT,
        )
        student2_token = self._get_token("student_isolation_2", "StudentPassword123!")

        # Create loan and fine for student 1
        req1 = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose="COURSEWORK",
            status=BorrowRequest.Status.FULFILLED,
            policy_max_loan_days=14,
            policy_max_quantity=5,
        )
        req_item1 = RequestItem.objects.create(
            borrow_request=req1, component=self.comp, requested_quantity=1, approved_quantity=1, status=RequestItem.Status.ISSUED
        )
        loan1 = Loan.objects.create(borrow_request=req1, issued_by=self.admin, issued_at=timezone.now())
        loan_item1 = LoanItem.objects.create(request_item=req_item1, quantity_issued=1, due_at=timezone.now())
        fine1 = Fine.objects.create(
            loan_item=loan_item1,
            fine_type=Fine.FineType.OVERDUE,
            amount=Decimal("10.00"),
            status=Fine.Status.OPEN,
            reason="Overdue by student 1",
            assessed_by=self.admin,
            idempotency_key=f"fine-iso-1-{loan_item1.id}",
        )

        # Create loan and fine for student 2
        req2 = BorrowRequest.objects.create(
            requester=student2,
            lab=self.lab,
            policy=self.student_policy,
            purpose="COURSEWORK",
            status=BorrowRequest.Status.FULFILLED,
            policy_max_loan_days=14,
            policy_max_quantity=5,
        )
        req_item2 = RequestItem.objects.create(
            borrow_request=req2, component=self.comp, requested_quantity=1, approved_quantity=1, status=RequestItem.Status.ISSUED
        )
        loan2 = Loan.objects.create(borrow_request=req2, issued_by=self.admin, issued_at=timezone.now())
        loan_item2 = LoanItem.objects.create(request_item=req_item2, quantity_issued=1, due_at=timezone.now())
        fine2 = Fine.objects.create(
            loan_item=loan_item2,
            fine_type=Fine.FineType.OVERDUE,
            amount=Decimal("20.00"),
            status=Fine.Status.OPEN,
            reason="Overdue by student 2",
            assessed_by=self.admin,
            idempotency_key=f"fine-iso-2-{loan_item2.id}",
        )

        # Student 1 lists fines -> sees only Fine 1
        res1 = self.client.get(reverse("inventory:fine-list"), HTTP_AUTHORIZATION=f"Bearer {student1_token}")
        self.assertEqual(res1.status_code, status.HTTP_200_OK)
        fines1_ids = [f["id"] for f in (res1.data["results"] if "results" in res1.data else res1.data)]
        self.assertIn(fine1.id, fines1_ids)
        self.assertNotIn(fine2.id, fines1_ids)

        # Student 2 lists fines -> sees only Fine 2
        res2 = self.client.get(reverse("inventory:fine-list"), HTTP_AUTHORIZATION=f"Bearer {student2_token}")
        self.assertEqual(res2.status_code, status.HTTP_200_OK)
        fines2_ids = [f["id"] for f in (res2.data["results"] if "results" in res2.data else res2.data)]
        self.assertIn(fine2.id, fines2_ids)
        self.assertNotIn(fine1.id, fines2_ids)

        # Student 2 cannot retrieve Fine 1 directly
        res_direct = self.client.get(reverse("inventory:fine-detail", args=[fine1.id]), HTTP_AUTHORIZATION=f"Bearer {student2_token}")
        self.assertEqual(res_direct.status_code, status.HTTP_404_NOT_FOUND)

    def test_damaged_returns_do_not_create_arbitrary_fines_without_configured_policy(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")

        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose="COURSEWORK",
            status=BorrowRequest.Status.APPROVED,
            policy_max_loan_days=14,
            policy_max_quantity=5,
        )
        req_item = RequestItem.objects.create(
            borrow_request=req,
            component=self.comp,
            requested_quantity=2,
            approved_quantity=2,
            status=RequestItem.Status.APPROVED,
        )
        BulkReservation.objects.create(
            request_item=req_item,
            lab_stock=self.stock,
            quantity=2,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() + timezone.timedelta(days=2),
        )
        self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        loan = req.loan
        loan_item = LoanItem.objects.get(request_item=req_item)
        # Ensure return is on time so no overdue fine is assessed
        loan_item.due_at = timezone.now() + timedelta(days=7)
        loan_item.save(update_fields=["due_at"])

        # Return 2 units with 1 damaged
        res_ret = self.client.post(
            reverse("inventory:loan-return", args=[loan.id]),
            {
                "items": [
                    {
                        "loan_item_id": loan_item.id,
                        "quantity_returned": 2,
                        "quantity_damaged": 1,
                        "quantity_lost": 0,
                    }
                ]
            },
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_ret.status_code, status.HTTP_200_OK)

        loan_item.refresh_from_db()
        self.assertEqual(loan_item.quantity_damaged, 1)

        # Confirm stock unavailable quantity increased for damaged item
        self.stock.refresh_from_db()
        self.assertEqual(self.stock.unavailable_quantity, 1)

        # Confirm DamageReport was created in REPORTED status
        damage_report = DamageReport.objects.filter(loan_item=loan_item).first()
        self.assertIsNotNone(damage_report)
        self.assertEqual(damage_report.status, DamageReport.Status.REPORTED)

        # Confirm Inspection was recorded
        inspection = Inspection.objects.filter(loan_item=loan_item, stage=Inspection.Stage.RETURN).first()
        self.assertIsNotNone(inspection)
        self.assertEqual(inspection.condition, "Damaged")

        # Confirm NO fine was created automatically (BorrowingPolicy has no automatic damage fee schedule)
        self.assertFalse(Fine.objects.filter(loan_item=loan_item).exists())

    def test_admin_damage_fine_assessment_and_dispute_lifecycle(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")
        student1_token = self._get_token("student_rbac", "StudentPassword123!")
        student2 = User.objects.create_user(
            username="student_dmg_other",
            password="StudentPassword123!",
            role=User.Role.STUDENT,
        )
        student2_token = self._get_token("student_dmg_other", "StudentPassword123!")

        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose="COURSEWORK",
            status=BorrowRequest.Status.APPROVED,
            policy_max_loan_days=14,
            policy_max_quantity=5,
        )
        req_item = RequestItem.objects.create(
            borrow_request=req,
            component=self.comp,
            requested_quantity=1,
            approved_quantity=1,
            status=RequestItem.Status.APPROVED,
        )
        BulkReservation.objects.create(
            request_item=req_item,
            lab_stock=self.stock,
            quantity=1,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() + timezone.timedelta(days=2),
        )
        self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        loan = req.loan
        loan_item = LoanItem.objects.get(request_item=req_item)
        loan_item.due_at = timezone.now() + timedelta(days=7)
        loan_item.save(update_fields=["due_at"])

        # Return item marked as damaged
        self.client.post(
            reverse("inventory:loan-return", args=[loan.id]),
            {
                "items": [
                    {
                        "loan_item_id": loan_item.id,
                        "quantity_returned": 1,
                        "quantity_damaged": 1,
                        "quantity_lost": 0,
                        "return_note": "Cracked casing",
                    }
                ]
            },
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )

        # DamageReport created in REPORTED status
        damage_report = DamageReport.objects.get(loan_item=loan_item)
        self.assertEqual(damage_report.status, DamageReport.Status.REPORTED)
        self.assertEqual(Fine.objects.filter(loan_item=loan_item).count(), 0)

        # 1. Admin assesses damage fine with non-negative amount and clear reason
        assess_url = reverse("inventory:damage-report-assess-fine", args=[damage_report.id])
        res_assess = self.client.post(
            assess_url,
            {"amount": "75.00", "reason": "Casing replacement required"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_assess.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_assess.data["fine_type"], "DAMAGE")
        self.assertEqual(res_assess.data["amount"], "75.00")
        self.assertEqual(res_assess.data["recipient_username"], self.student.username)
        self.assertEqual(res_assess.data["loan_id"], loan.id)
        self.assertEqual(res_assess.data["borrow_request_id"], req.id)
        fine_id = res_assess.data["id"]

        # Confirm DamageReport updated to CONFIRMED
        damage_report.refresh_from_db()
        self.assertEqual(damage_report.status, DamageReport.Status.CONFIRMED)
        self.assertIn("75.00", damage_report.resolution_note)

        # 2. Duplicate assessment on the same damage report is blocked
        res_dup = self.client.post(
            assess_url,
            {"amount": "75.00", "reason": "Duplicate attempt"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_dup.status_code, status.HTTP_400_BAD_REQUEST)

        # 3. Validation: negative amount or blank reason rejected
        res_neg = self.client.post(
            assess_url,
            {"amount": "-10.00", "reason": "Negative amount test"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_neg.status_code, status.HTTP_400_BAD_REQUEST)

        # 4. Student fine visibility: Student 1 sees it, Student 2 cannot
        res_stu1 = self.client.get(reverse("inventory:fine-list"), HTTP_AUTHORIZATION=f"Bearer {student1_token}")
        self.assertEqual(res_stu1.status_code, status.HTTP_200_OK)
        stu1_fines = [f["id"] for f in (res_stu1.data["results"] if "results" in res_stu1.data else res_stu1.data)]
        self.assertIn(fine_id, stu1_fines)

        res_stu2 = self.client.get(reverse("inventory:fine-detail", args=[fine_id]), HTTP_AUTHORIZATION=f"Bearer {student2_token}")
        self.assertEqual(res_stu2.status_code, status.HTTP_404_NOT_FOUND)

        # 5. Student disputes the damage fine
        res_dispute = self.client.post(
            reverse("inventory:dispute-list"),
            {"fine": fine_id, "description": "Casing was cracked when issued by lab assistant."},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {student1_token}",
        )
        self.assertEqual(res_dispute.status_code, status.HTTP_201_CREATED)
        dispute_id = res_dispute.data["id"]

        fine = Fine.objects.get(id=fine_id)
        self.assertEqual(fine.status, Fine.Status.DISPUTED)

        # 6. Admin resolves dispute with UPHELD -> fine is automatically WAIVED
        res_resolve = self.client.post(
            reverse("inventory:dispute-resolve", args=[dispute_id]),
            {"status": "UPHELD", "resolution_note": "Issue condition verified from pre-inspection notes."},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_resolve.status_code, status.HTTP_200_OK)
        self.assertEqual(res_resolve.data["status"], "UPHELD")

        fine.refresh_from_db()
        self.assertEqual(fine.status, Fine.Status.WAIVED)

    def test_damage_fine_amount_twenty_and_zero_assessment(self):
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")

        # Create loan and return with damage
        req = BorrowRequest.objects.create(
            requester=self.student,
            lab=self.lab,
            policy=self.student_policy,
            purpose="COURSEWORK",
            status=BorrowRequest.Status.APPROVED,
            policy_max_loan_days=14,
            policy_max_quantity=5,
        )
        req_item = RequestItem.objects.create(
            borrow_request=req,
            component=self.comp,
            requested_quantity=1,
            approved_quantity=1,
            status=RequestItem.Status.APPROVED,
        )
        BulkReservation.objects.create(
            request_item=req_item,
            lab_stock=self.stock,
            quantity=1,
            status=BulkReservation.Status.ACTIVE,
            created_by=self.admin,
            expires_at=timezone.now() + timezone.timedelta(days=2),
        )
        self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req.id]),
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        loan = req.loan
        loan_item = LoanItem.objects.get(request_item=req_item)

        self.client.post(
            reverse("inventory:loan-return", args=[loan.id]),
            {
                "items": [
                    {
                        "loan_item_id": loan_item.id,
                        "quantity_returned": 1,
                        "quantity_damaged": 1,
                        "quantity_lost": 0,
                        "return_note": "Broken breadboard pins on return",
                    }
                ]
            },
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )

        damage_report = DamageReport.objects.get(loan_item=loan_item)
        assess_url = reverse("inventory:damage-report-assess-fine", args=[damage_report.id])

        # Test assessing amount 20 with reason 'Broken' (the exact user scenario)
        res_twenty = self.client.post(
            assess_url,
            {"amount": "20.00", "reason": "Broken"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_twenty.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_twenty.data["amount"], "20.00")
        self.assertEqual(res_twenty.data["reason"], "Broken")
        self.assertEqual(res_twenty.data["fine_type"], "DAMAGE")
        self.assertEqual(res_twenty.data["status"], "OPEN")

    def test_student_portal_scoping_and_isolation_for_requests_loans_fines_and_disputes(self):
        """
        Verify that student endpoints are strictly scoped to the authenticated user on the backend:
        1. Student A creates a request, loan, fine, and dispute.
        2. Student B queries list endpoints (/borrow-requests/, /loans/, /fines/, /disputes/)
           and sees 0 records.
        3. Student B attempts direct GET for Student A's records and gets 404 Not Found.
        4. Student B attempts to dispute Student A's fine and is rejected with 400 Bad Request.
        5. Student A can access their own records with full detail.
        6. Student A is forbidden from performing admin/staff operations (approve, issue, return, waive, pay).
        """
        student_a = self.student
        student_a_token = self._get_token("student_rbac", "StudentPassword123!")

        student_b = User.objects.create_user(
            username="student_b_portal",
            password="StudentPassword123!",
            role=User.Role.STUDENT,
        )
        student_b_token = self._get_token("student_b_portal", "StudentPassword123!")
        admin_token = self._get_token("admin_rbac", "AdminPassword123!")

        # 1. Student A submits borrow request
        req_a = BorrowRequest.objects.create(
            requester=student_a,
            lab=self.lab,
            policy=self.student_policy,
            purpose=BorrowRequest.Purpose.COURSEWORK,
            purpose_description="EE201 Lab Experiment",
            needed_by=timezone.now() + timedelta(days=2),
            policy_max_loan_days=14,
            policy_max_quantity=5,
            status=BorrowRequest.Status.SUBMITTED,
        )
        req_item_a = RequestItem.objects.create(
            borrow_request=req_a,
            component=self.comp,
            requested_quantity=2,
            approved_quantity=0,
            status=RequestItem.Status.PENDING,
        )

        # Admin approves and issues loan for Student A
        self.client.post(
            reverse("inventory:borrow-request-approve", args=[req_a.id]),
            {"review_note": "Approved for EE201 Lab"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.client.post(
            reverse("inventory:borrow-request-issue-loan", args=[req_a.id]),
            {"issue_note": "Handed over to Student A"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        loan_a = req_a.loan
        loan_item_a = LoanItem.objects.get(request_item=req_item_a)

        # Admin processes return with damage for Student A
        self.client.post(
            reverse("inventory:loan-return", args=[loan_a.id]),
            {
                "items": [
                    {
                        "loan_item_id": loan_item_a.id,
                        "quantity_returned": 2,
                        "quantity_damaged": 1,
                        "quantity_lost": 0,
                        "return_note": "1 unit damaged",
                    }
                ]
            },
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )

        # Admin assesses fine for Student A's damage report
        dr_a = DamageReport.objects.get(loan_item=loan_item_a)
        res_fine = self.client.post(
            reverse("inventory:damage-report-assess-fine", args=[dr_a.id]),
            {"amount": "35.00", "reason": "Damaged circuit traces"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {admin_token}",
        )
        self.assertEqual(res_fine.status_code, status.HTTP_201_CREATED)
        fine_a = Fine.objects.get(id=res_fine.data["id"])

        # Student A submits dispute
        res_disp = self.client.post(
            reverse("inventory:dispute-list"),
            {"fine": fine_a.id, "description": "Component was received already cracked."},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {student_a_token}",
        )
        self.assertEqual(res_disp.status_code, status.HTTP_201_CREATED)
        dispute_a = Dispute.objects.get(id=res_disp.data["id"])

        # 2. Student B queries list endpoints -> Must see 0 records
        res_b_reqs = self.client.get(
            reverse("inventory:borrow-request-list"),
            HTTP_AUTHORIZATION=f"Bearer {student_b_token}",
        )
        self.assertEqual(res_b_reqs.status_code, status.HTTP_200_OK)
        results = res_b_reqs.data if isinstance(res_b_reqs.data, list) else res_b_reqs.data.get("results", [])
        self.assertEqual(len(results), 0)

        res_b_loans = self.client.get(
            reverse("inventory:loan-list"),
            HTTP_AUTHORIZATION=f"Bearer {student_b_token}",
        )
        self.assertEqual(res_b_loans.status_code, status.HTTP_200_OK)
        results_loans = res_b_loans.data if isinstance(res_b_loans.data, list) else res_b_loans.data.get("results", [])
        self.assertEqual(len(results_loans), 0)

        res_b_fines = self.client.get(
            reverse("inventory:fine-list"),
            HTTP_AUTHORIZATION=f"Bearer {student_b_token}",
        )
        self.assertEqual(res_b_fines.status_code, status.HTTP_200_OK)
        results_fines = res_b_fines.data if isinstance(res_b_fines.data, list) else res_b_fines.data.get("results", [])
        self.assertEqual(len(results_fines), 0)

        res_b_disputes = self.client.get(
            reverse("inventory:dispute-list"),
            HTTP_AUTHORIZATION=f"Bearer {student_b_token}",
        )
        self.assertEqual(res_b_disputes.status_code, status.HTTP_200_OK)
        results_disputes = res_b_disputes.data if isinstance(res_b_disputes.data, list) else res_b_disputes.data.get("results", [])
        self.assertEqual(len(results_disputes), 0)

        # 3. Student B attempts direct GET -> Must receive 404 Not Found
        res_b_get_req = self.client.get(
            reverse("inventory:borrow-request-detail", args=[req_a.id]),
            HTTP_AUTHORIZATION=f"Bearer {student_b_token}",
        )
        self.assertEqual(res_b_get_req.status_code, status.HTTP_404_NOT_FOUND)

        res_b_get_loan = self.client.get(
            reverse("inventory:loan-detail", args=[loan_a.id]),
            HTTP_AUTHORIZATION=f"Bearer {student_b_token}",
        )
        self.assertEqual(res_b_get_loan.status_code, status.HTTP_404_NOT_FOUND)

        res_b_get_fine = self.client.get(
            reverse("inventory:fine-detail", args=[fine_a.id]),
            HTTP_AUTHORIZATION=f"Bearer {student_b_token}",
        )
        self.assertEqual(res_b_get_fine.status_code, status.HTTP_404_NOT_FOUND)

        res_b_get_disp = self.client.get(
            reverse("inventory:dispute-detail", args=[dispute_a.id]),
            HTTP_AUTHORIZATION=f"Bearer {student_b_token}",
        )
        self.assertEqual(res_b_get_disp.status_code, status.HTTP_404_NOT_FOUND)

        # 4. Student B attempts to dispute Student A's fine -> Rejected with 400 Bad Request
        res_b_disp_a = self.client.post(
            reverse("inventory:dispute-list"),
            {"fine": fine_a.id, "description": "Student B attempting to dispute another student's fine"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {student_b_token}",
        )
        self.assertEqual(res_b_disp_a.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("You can only raise disputes against fines issued to you", str(res_b_disp_a.data))

        # 5. Student A retrieves own records with full detail
        res_a_reqs = self.client.get(
            reverse("inventory:borrow-request-list"),
            HTTP_AUTHORIZATION=f"Bearer {student_a_token}",
        )
        self.assertEqual(res_a_reqs.status_code, status.HTTP_200_OK)
        a_reqs = res_a_reqs.data if isinstance(res_a_reqs.data, list) else res_a_reqs.data.get("results", [])
        self.assertEqual(len(a_reqs), 1)
        self.assertEqual(a_reqs[0]["id"], req_a.id)
        self.assertEqual(a_reqs[0]["lab_name"], self.lab.name)
        self.assertEqual(len(a_reqs[0]["items"]), 1)
        self.assertEqual(a_reqs[0]["items"][0]["component_name"], self.comp.name)
        self.assertEqual(a_reqs[0]["items"][0]["requested_quantity"], 2)

        res_a_loans = self.client.get(
            reverse("inventory:loan-list"),
            HTTP_AUTHORIZATION=f"Bearer {student_a_token}",
        )
        self.assertEqual(res_a_loans.status_code, status.HTTP_200_OK)
        a_loans = res_a_loans.data if isinstance(res_a_loans.data, list) else res_a_loans.data.get("results", [])
        self.assertEqual(len(a_loans), 1)
        self.assertEqual(a_loans[0]["id"], loan_a.id)
        self.assertEqual(a_loans[0]["borrow_request_id"], req_a.id)
        self.assertEqual(a_loans[0]["items"][0]["quantity_damaged"], 1)

        res_a_fines = self.client.get(
            reverse("inventory:fine-list"),
            HTTP_AUTHORIZATION=f"Bearer {student_a_token}",
        )
        self.assertEqual(res_a_fines.status_code, status.HTTP_200_OK)
        a_fines = res_a_fines.data if isinstance(res_a_fines.data, list) else res_a_fines.data.get("results", [])
        self.assertEqual(len(a_fines), 1)
        self.assertEqual(a_fines[0]["id"], fine_a.id)
        self.assertEqual(a_fines[0]["amount"], "35.00")
        self.assertEqual(a_fines[0]["status"], "DISPUTED")

        res_a_disputes = self.client.get(
            reverse("inventory:dispute-list"),
            HTTP_AUTHORIZATION=f"Bearer {student_a_token}",
        )
        self.assertEqual(res_a_disputes.status_code, status.HTTP_200_OK)
        a_disputes = res_a_disputes.data if isinstance(res_a_disputes.data, list) else res_a_disputes.data.get("results", [])
        self.assertEqual(len(a_disputes), 1)
        self.assertEqual(a_disputes[0]["id"], dispute_a.id)
        self.assertEqual(a_disputes[0]["status"], "OPEN")

        # 6. Student A is forbidden from admin/staff actions
        res_stu_return = self.client.post(
            reverse("inventory:loan-return", args=[loan_a.id]),
            {"items": [{"loan_item_id": loan_item_a.id, "quantity_returned": 1}]},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {student_a_token}",
        )
        self.assertEqual(res_stu_return.status_code, status.HTTP_403_FORBIDDEN)

        res_stu_waive = self.client.post(
            reverse("inventory:fine-waive", args=[fine_a.id]),
            HTTP_AUTHORIZATION=f"Bearer {student_a_token}",
        )
        self.assertEqual(res_stu_waive.status_code, status.HTTP_403_FORBIDDEN)

        res_stu_pay = self.client.post(
            reverse("inventory:fine-pay", args=[fine_a.id]),
            HTTP_AUTHORIZATION=f"Bearer {student_a_token}",
        )
        self.assertEqual(res_stu_pay.status_code, status.HTTP_403_FORBIDDEN)

        res_stu_resolve_disp = self.client.post(
            reverse("inventory:dispute-resolve", args=[dispute_a.id]),
            {"status": "UPHELD", "resolution_note": "Self-resolution attempt"},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {student_a_token}",
        )
        self.assertEqual(res_stu_resolve_disp.status_code, status.HTTP_403_FORBIDDEN)






