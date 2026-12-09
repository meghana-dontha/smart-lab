# Smart Lab Resource Management System — Schema Review Report

**Date:** October 10, 2026  
**Status:** Completed Review (Pending Approval)  
**Target Architecture:** Django ORM + PostgreSQL  
**Reviewed Specification Files:**
- `docs/smart_lab_schema_hardened/models.py`
- `docs/smart_lab_schema_hardened/ERD.md`
- `docs/smart_lab_schema_hardened/DATA_DICTIONARY.md`
- `docs/smart_lab_schema_hardened/README.md`

---

## 1. Executive Summary

This schema review evaluates the hardened database specification for the **Smart Lab Resource Management System**. The proposed models establish a solid foundation for tracking laboratory inventory, reservations, loans, inspections, damage reports, fines, waitlists, and audit trails.

### Primary Findings
1. **Strengths:** Excellent use of PostgreSQL partial unique constraints for active reservations (`BulkReservation`, `EquipmentReservation`) and active equipment loans (`LoanEquipment`). Comprehensive check constraints enforce non-negative quantities, date range order, and polymorphic exclusive-OR relationships for multi-target entities (`InventoryTransaction`, `Inspection`, `DamageReport`, `MaintenanceRecord`).
2. **Critical Gaps:** Relational databases cannot natively enforce cross-table business invariants across multi-hop relationships (e.g., verifying that reserved equipment units belong to the exact lab and component requested, or ensuring that total active bulk stock reservations do not exceed available stock).
3. **Model & Integrity Issues:** Missing unique constraints on request line items (`RequestItem`), redundant foreign key denormalization on `LoanItem` risking data drift, and blank string submission conflicts on nullable unique fields (`User.institutional_id`, `EquipmentUnit.serial_number`).
4. **Validation Status:** This assessment is based on static architectural analysis of the draft models and documentation. **The schema has NOT yet been validated against a running Django system check or live PostgreSQL server.**

---

## 2. Detailed Findings & Severity Matrix

Below is the complete inventory of schema issues, inconsistencies, and recommended structural corrections.

### Severity Legend
- **CRITICAL:** High risk of data corruption, race conditions, or inventory over-allocation.
- **HIGH:** Relational drift, broken user experience, or silent constraint failures during Django form processing.
- **MEDIUM:** Suboptimal model design, ambiguous lookup logic, or cascading deletion conflicts.
- **LOW:** Inconsistent code style or minor typing discrepancy.

---

### Issue 1: Redundant Foreign Key Denormalization in `LoanItem`
- **Severity:** HIGH
- **Location:** `models.py` -> `LoanItem.component`
- **Description:** `LoanItem` has a `OneToOneField` to `RequestItem` and also maintains a direct `ForeignKey` to `Component`. Because `RequestItem` already references `Component`, having `LoanItem.component` creates duplicate sources of truth.
- **Impact:** Potential data drift where `LoanItem.component` could point to a different component than `LoanItem.request_item.component`.
- **Proposed Correction:** Remove `component` from `LoanItem` or replace it with a model property (`@property def component(self): return self.request_item.component`). If retained for query convenience, a database trigger or strict service-layer assertion must enforce equality.
- **Rationale:** Normalizing relational dependencies prevents state divergence across related checkout records.

---

### Issue 2: Missing Unique Constraint on `RequestItem(borrow_request, component)`
- **Severity:** HIGH
- **Location:** `models.py` -> `RequestItem.Meta`
- **Description:** A requester can create multiple `RequestItem` rows for the exact same `Component` within a single `BorrowRequest`.
- **Impact:** Duplicate line items complicate line-item approval, stock allocation math, waitlist queue placement, and loan issuing.
- **Proposed Correction:** Add a compound unique constraint to `RequestItem`:
  ```python
  models.UniqueConstraint(fields=["borrow_request", "component"], name="uniq_request_component")
  ```
- **Rationale:** Ensures each borrowing request has at most one line item per catalog component.

---

### Issue 3: Nullable Unique String Fields Violating Uniqueness on Blank Form Inputs
- **Severity:** HIGH
- **Location:** `models.py` -> `User.institutional_id`, `EquipmentUnit.serial_number`
- **Description:** Both fields are declared with `unique=True, null=True, blank=True`. In Django, standard web forms or REST serializers submit empty fields as `""` (empty string) rather than `None`.
- **Impact:** The first record with `""` succeeds; the second record with `""` throws a database `IntegrityError` due to standard unique index collision on non-null empty strings.
- **Proposed Correction:** Use PostgreSQL partial unique constraints that explicitly exclude empty strings and nulls:
  ```python
  models.UniqueConstraint(
      fields=["institutional_id"],
      condition=Q(institutional_id__isnull=False) & ~Q(institutional_id=""),
      name="uniq_user_institutional_id_nonempty"
  )
  ```
  Alternatively, sanitize input at the serializer/form layer to convert `""` to `None`.
- **Rationale:** Protects application forms and API ingestion from silent database errors when optional unique identifiers are omitted.

---

### Issue 4: Ambiguous Policy Lookup in `BorrowingPolicy`
- **Severity:** MEDIUM
- **Location:** `models.py` -> `BorrowingPolicy`
- **Description:** `BorrowingPolicy.role` accepts `"STUDENT"` or `"FACULTY"`, but there is no unique constraint on `(role, is_active)`. Additionally, `BorrowingPolicy` uses a raw tuple list for `role` choices rather than a standard `models.TextChoices` class.
- **Impact:** Multiple active borrowing policies could exist for the `STUDENT` role, causing non-deterministic policy selection when a student submits a request.
- **Proposed Correction:** 
  1. Refactor `BorrowingPolicy.role` choices to reference `User.Role.choices`.
  2. Add a partial unique constraint ensuring only one active policy per role:
     ```python
     models.UniqueConstraint(fields=["role"], condition=Q(is_active=True), name="uniq_active_policy_per_role")
     ```
- **Rationale:** Guarantees deterministic, system-wide policy application per user role.

---

### Issue 5: Cascading Deletion Behavior vs Protected Reference Conflicts
- **Severity:** MEDIUM
- **Location:** `models.py` -> `RequestItem` vs `WaitlistEntry`, `BulkReservation`, `EquipmentReservation`, `LoanItem`
- **Description:** `RequestItem.borrow_request` is configured with `on_delete=CASCADE`. However, `WaitlistEntry`, `BulkReservation`, `EquipmentReservation`, and `LoanItem` all reference `RequestItem` with `on_delete=PROTECT`.
- **Impact:** If an administrator attempts to delete a `BorrowRequest` that has associated waitlist entries, reservations, or loans, Django will raise a `ProtectedError` crash. If no child records exist yet, the request items are silently deleted.
- **Proposed Correction:** Implement soft-deletion (`is_deleted` or `status = CANCELLED`) for `BorrowRequest` rather than hard deletion, or change `RequestItem.borrow_request` to `on_delete=PROTECT` to enforce consistent protection across the entire request graph.
- **Rationale:** Prevents incomplete cascading deletions and protects historical audit trails.

---

### Issue 6: Unchecked Tracking Mode Invariants (Bulk vs Individual Equipment)
- **Severity:** MEDIUM
- **Location:** `models.py` -> `Component.tracking_mode`, `LabStock`, `EquipmentUnit`
- **Description:** `Component.tracking_mode` specifies whether an item is `BULK` or `INDIVIDUAL`. However, nothing at the database level prevents creating `EquipmentUnit` rows for a `BULK` component or creating `LabStock` entries for an `INDIVIDUAL` component.
- **Impact:** Mixed tracking modes break stock availability accounting and equipment asset tag workflows.
- **Proposed Correction:** Enforce component tracking mode checks in service functions during inventory creation, or add composite foreign keys / DB check triggers if database-level enforcement is mandated.
- **Rationale:** Maintains structural separation between bulk quantity counts and individually serialized asset units.

---

### Issue 7: Absence of Fine Direct Recipient Reference
- **Severity:** LOW / MEDIUM
- **Location:** `models.py` -> `Fine`
- **Description:** `Fine` references `LoanItem`, which links to `RequestItem` -> `BorrowRequest` -> `User` (`requester`). There is no direct `user` or `recipient` foreign key on `Fine`.
- **Impact:** Querying active fines for a specific user requires a 4-table join (`Fine` -> `LoanItem` -> `RequestItem` -> `BorrowRequest` -> `User`).
- **Proposed Correction:** Retain `loan_item` as the origin, but consider adding a direct `user` foreign key on `Fine` (or adding an indexed database view / serializer helper) for efficient user balance queries.
- **Rationale:** Simplifies financial reporting and user dashboard queries.

---

## 3. Inventory Invariant & Reservation Analysis

A critical requirement of the system is ensuring that **active reservations and equipment assignments cannot exceed available inventory**, while historical transaction records remain preserved.

### Bulk Inventory Availability Invariant
For bulk components, availability **cannot** be computed from `LabStock.total_quantity - LabStock.unavailable_quantity` alone. The true real-time available stock is:

$$\text{Available Stock} = \text{total\_quantity} - \text{unavailable\_quantity} - \sum \text{Active BulkReservations} - \sum \text{Active Outstanding Loans}$$

- **Database Limitation:** PostgreSQL constraints cannot perform aggregate sums across multiple rows or tables to limit insertions into `BulkReservation`.
- **Service Layer Requirement:** Every bulk reservation and loan issuance MUST be wrapped in `@transaction.atomic` using `select_for_update()` on the `LabStock` record:
  ```python
  stock = LabStock.objects.select_for_update().get(lab=lab, component=component)
  # Calculate active reservations and outstanding loans
  # Verify stock >= requested_quantity before inserting BulkReservation
  ```

### Individual Equipment Unit Assignment Invariant
For serialized equipment (`EquipmentUnit`):
- **Database Enforcement:**
  - `EquipmentReservation` has `UniqueConstraint(fields=["equipment_unit"], condition=Q(status="ACTIVE"))`. PostgreSQL strictly guarantees no physical unit is reserved by two active requests simultaneously.
  - `LoanEquipment` has `UniqueConstraint(fields=["equipment_unit"], condition=Q(returned_at__isnull=True))`. PostgreSQL strictly guarantees no physical unit is checked out to two loans concurrently.
- **Dual Source of Truth Warning:** `EquipmentUnit.status` (`AVAILABLE`, `RESERVED`, `ON_LOAN`, `MAINTENANCE`, `DAMAGED`, `RETIRED`) is stored directly on the unit. If `EquipmentUnit.status` is updated manually without checking active `EquipmentReservation` or `LoanEquipment` records, the system state will drift.
- **Service Layer Requirement:** Status transitions on `EquipmentUnit` must be managed exclusively through state-machine service functions (`reserve_unit()`, `issue_unit()`, `return_unit()`, `quarantine_unit()`).

---

## 4. Division of Responsibility: Database vs Service Layer

To ensure system integrity, validation duties are strictly divided between database constraints and Django transactional service functions.

| Rule / Invariant | Enforced By | Enforcement Mechanism |
|---|---|---|
| Non-negative stock & positive quantities | **Database** | `CheckConstraint(Q(quantity__gte=1))` / `PositiveIntegerField` |
| End date after start date | **Database** | `CheckConstraint(Q(ends_at__gt=models.F("starts_at")))` |
| Exclusive single target (Transaction / Inspection / Damage / Maintenance) | **Database** | `CheckConstraint` with XOR `(Q(targetA__isnull=False, targetB__isnull=True) \| Q(targetA__isnull=True, targetB__isnull=False))` |
| At most one active bulk reservation per request item | **Database** | `UniqueConstraint(fields=["request_item"], condition=Q(status="ACTIVE"))` |
| At most one active equipment reservation per physical device | **Database** | `UniqueConstraint(fields=["equipment_unit"], condition=Q(status="ACTIVE"))` |
| At most one active loan assignment per physical device | **Database** | `UniqueConstraint(fields=["equipment_unit"], condition=Q(returned_at__isnull=True))` |
| Fine idempotency per billing event | **Database** | `UniqueConstraint(fields=["idempotency_key"])` |
| **Lab matching** (`BorrowRequest.lab == LabSession.lab == Stock.lab == Device.lab`) | **Service Layer** | Transactional validation in request/loan creation |
| **Component matching** (`RequestItem.component == Stock.component == Device.component`) | **Service Layer** | Transactional validation before reservation/checkout |
| **Role policy matching** (`User.role == Policy.role`) | **Service Layer** | Policy evaluation function at request submission |
| **Bulk stock availability sum** (Total - Unavailable - Active Res - Outstanding Loans) | **Service Layer** | `select_for_update()` row locking on `LabStock` |
| **Issued quantity limit** (`LoanItem.quantity_issued <= RequestItem.approved_quantity`) | **Service Layer** | Approval & loan issue service functions |
| **State transitions** (e.g., `SUBMITTED` -> `UNDER_REVIEW` -> `APPROVED` -> `FULFILLED`) | **Service Layer** | Controlled state-machine functions |

---

## 5. Summary of Pre-Implementation Blockers

Before generating database migrations or implementing backend API endpoints, the following items **must be resolved**:

1. **Schema Refactoring Decisions:**
   - [ ] Resolve redundant `LoanItem.component` field (remove or declare as property).
   - [ ] Add `UniqueConstraint(fields=["borrow_request", "component"])` to `RequestItem`.
   - [ ] Apply partial unique constraints or explicit clean logic to `User.institutional_id` and `EquipmentUnit.serial_number` to prevent blank-string form errors.
   - [ ] Add partial unique constraint `uniq_active_policy_per_role` to `BorrowingPolicy`.
2. **Environment & System Verification:**
   - [ ] Execute `python manage.py check` against a PostgreSQL database environment to verify PostgreSQL partial constraint compatibility.
   - [ ] Verify `AUTH_USER_MODEL = "inventory.User"` is configured prior to generating initial migrations.
3. **Service Layer Architecture Blueprint:**
   - [ ] Design atomic service handlers (`reserve_stock`, `fulfill_loan`, `process_return`, `evaluate_waitlist`) with `select_for_update()` locking.

---
*Report compiled for user review. No database migrations or API endpoints have been generated in this phase.*
