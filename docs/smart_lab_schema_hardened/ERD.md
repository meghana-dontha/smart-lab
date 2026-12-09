# ER diagram (logical model)

```mermaid
erDiagram
    USER ||--o{ BORROW_REQUEST : submits
    USER ||--o{ BORROW_REQUEST : reviews
    USER ||--o{ LAB_SESSION : teaches
    LAB ||--o{ BORROW_REQUEST : receives
    LAB ||--o{ LAB_STOCK : stores
    COMPONENT ||--o{ LAB_STOCK : stocked_as
    LAB ||--o{ EQUIPMENT_UNIT : owns
    COMPONENT ||--o{ EQUIPMENT_UNIT : classifies
    COURSE ||--o{ LAB_SESSION : schedules
    LAB ||--o{ LAB_SESSION : hosts
    BORROWING_POLICY ||--o{ BORROW_REQUEST : snapshots
    LAB_SESSION o|--o{ BORROW_REQUEST : supports
    BORROW_REQUEST ||--|{ REQUEST_ITEM : contains
    COMPONENT ||--o{ REQUEST_ITEM : requested
    REQUEST_ITEM ||--o{ WAITLIST_ENTRY : waitlisted_over_time
    REQUEST_ITEM ||--o{ BULK_RESERVATION : reserves_bulk
    LAB_STOCK ||--o{ BULK_RESERVATION : allocates
    REQUEST_ITEM ||--o{ EQUIPMENT_RESERVATION : reserves_unit
    EQUIPMENT_UNIT ||--o{ EQUIPMENT_RESERVATION : reserved_over_time
    BORROW_REQUEST ||--o| LOAN : creates
    LOAN ||--|{ LOAN_ITEM : contains
    REQUEST_ITEM ||--o| LOAN_ITEM : fulfilled_by
    COMPONENT ||--o{ LOAN_ITEM : loaned_type
    LOAN_ITEM ||--o{ LOAN_EQUIPMENT : maps_to_unit
    EQUIPMENT_UNIT ||--o{ LOAN_EQUIPMENT : assignment_history
    LAB_STOCK ||--o{ INVENTORY_TRANSACTION : transaction_history
    EQUIPMENT_UNIT ||--o{ INVENTORY_TRANSACTION : transaction_history
    LOAN_ITEM o|--o{ INVENTORY_TRANSACTION : related_movement
    LOAN_ITEM o|--o{ INSPECTION : inspected_for
    EQUIPMENT_UNIT o|--o{ INSPECTION : inspected_unit
    LOAN_ITEM o|--o{ DAMAGE_REPORT : damage_context
    EQUIPMENT_UNIT o|--o{ DAMAGE_REPORT : affected_unit
    LOAN_ITEM ||--o{ FINE : assessed_for
    FINE ||--o{ DISPUTE : challenged_by
    USER ||--o{ NOTIFICATION : receives
    USER ||--o{ AUDIT_LOG : performs
    EQUIPMENT_UNIT o|--o{ MAINTENANCE_RECORD : maintenance
    LAB_STOCK o|--o{ MAINTENANCE_RECORD : stock_quarantine
```

## Notes
- Some relationships have additional consistency requirements that are enforced in service functions, not by the diagram alone.
- For `INSPECTION`, `DAMAGE_REPORT`, and `MAINTENANCE_RECORD`, exactly one of the alternative target foreign keys must be populated.
- Active reservations and active equipment assignments are enforced with conditional unique constraints where applicable.
