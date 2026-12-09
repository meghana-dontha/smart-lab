# Data dictionary (core tables)

| Table | Purpose | Important relationships / rules |
|---|---|---|
| `User` | Login identity and role | Custom Django user; role is STUDENT/FACULTY/ADMIN |
| `Lab` | Physical lab | One lab per borrowing request |
| `Component` | Catalogue type | `tracking_mode` distinguishes BULK vs INDIVIDUAL |
| `LabStock` | Bulk stock per lab/component | Unique `(lab, component)`; no authoritative availability counter |
| `EquipmentUnit` | Individual device | Unique asset tag; optional unique serial number |
| `BorrowingPolicy` | Current role policy | Values are snapshotted into each request |
| `Course` | Course catalogue | Used by scheduled lab sessions |
| `LabSession` | Scheduled practical/session | Must match request lab when linked |
| `PriorityRule` | Configurable priority rule catalogue | Snapshot selected priority onto request/waitlist |
| `BorrowRequest` | Request header | Requester, one lab, policy snapshot, purpose, review |
| `RequestItem` | Per-component line item | Independent approval and quantity |
| `WaitlistEntry` | Waitlist history | Many historical entries; at most one active/offered per item |
| `BulkReservation` | Reservation for bulk quantity | Must reference stock for same lab/component as request item |
| `EquipmentReservation` | Reservation for one device | At most one active reservation per device |
| `Loan` | Checkout header | One per request in v1 |
| `LoanItem` | Quantity issued for a request item | Returned includes damaged; damaged is subset; lost is separate |
| `LoanEquipment` | Device assignment history | One active assignment per equipment unit |
| `InventoryTransaction` | Auditable inventory movement | Exactly one target: bulk stock or equipment unit |
| `Inspection` | Condition inspection | Exactly one target: loan item or equipment unit |
| `DamageReport` | Damage workflow | Exactly one target: loan item or equipment unit |
| `Fine` | Monetary assessment | Idempotency key prevents duplicate assessment |
| `Dispute` | Fine challenge | References the challenged fine |
| `Notification` | In-app notification | Recipient and optional request/loan links |
| `AuditLog` | Actor/action history | JSON before/after snapshots where useful |
| `MaintenanceRecord` | Maintenance/quarantine | Exactly one target: equipment unit or bulk stock |
