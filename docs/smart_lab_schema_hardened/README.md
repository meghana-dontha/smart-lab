# Smart Lab Resource Management System — Hardened schema package

## What this package is
This is a hardened **schema design and Django model draft**, not a claim of production validation. It incorporates the agreed product scope and the six schema-hardening areas: stock reservations, partial approval, returns/damage/loss, authorization/policy snapshots, state transitions, and database validation.

## Recommended database workflow
Use PostgreSQL as the database server, but let Django migrations create and evolve the application tables. This avoids having a manually created schema drift away from Django's migration state.

1. Create an empty PostgreSQL database.
2. Create a Django project and an app named `inventory`.
3. Copy `models.py` into the app.
4. Add `inventory` to `INSTALLED_APPS`.
5. Set `AUTH_USER_MODEL = "inventory.User"` **before the first migration**.
6. Configure PostgreSQL and install a driver: `pip install "psycopg[binary]"`.
7. Run `python manage.py check`, `python manage.py makemigrations inventory`, inspect the generated migration, then run `python manage.py migrate`.
8. Only after migration success, connect Antigravity to the project and have it implement the service layer and tests.

## Important remaining implementation work
- This model file has not been run against an installed Django/PostgreSQL environment in this package-generation session. Run system checks and migrations before treating it as validated.
- The service layer must enforce cross-table invariants: request item component must match loan item component; request lab must match reservation stock lab; request lab/session lab must match; component tracking mode must match the inventory model; policy role must match requester role.
- Use `transaction.atomic()` and `select_for_update()` on the relevant LabStock or EquipmentUnit rows for reserve/issue/return operations.
- For bulk stock, calculate availability from physical stock, unavailable quantity, active loans, and active reservations without double-counting. Do not add an `available_quantity` field or property as a second source of truth.
- For equipment, use active EquipmentReservation and active LoanEquipment records; never rely on status alone without checking assignment/reservation history.
- Return handling must update loan quantities, equipment status, stock/transaction records, inspections, and damage records in one transaction.
- The partial uniqueness constraints require PostgreSQL and should be tested against PostgreSQL, not only SQLite.
- `Fine.idempotency_key` must be generated deterministically by the service layer for the same billing event, such as `overdue:<loan_item_id>:<period_start>`.
- `choices` are application-level validation; add DB check constraints for enum values if strict database enforcement is required.
- For the production app, implement state transition functions rather than allowing arbitrary status edits through serializers.
- Add explicit API permissions and object-level access checks.
- Seed example policies only as clearly labelled demo values; don't assume the college's real policy.

## Core design decisions
- One lab per request.
- One checkout per request for v1.
- A request has many items; each item has independent approval/decision.
- An item can have multiple historical waitlist entries, but at most one active/offered entry.
- Bulk stock and individually tracked equipment use different reservation mechanisms.
- Equipment assignments are historical rows; only one active assignment per physical unit is permitted.
- `quantity_returned` includes damaged returns; `quantity_damaged` is a subset. Lost quantity is not returned quantity.
- ML prediction tables are excluded until the core system is working and useful data exists.
