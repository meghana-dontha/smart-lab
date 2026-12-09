import os
import sys
import django

# Setup Django environment
BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend"))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django.setup()

from django.db.models import Count, Sum, F, Q
from inventory.models import (  # type: ignore
    Lab,
    Component,
    LabStock,
    EquipmentUnit,
    BulkReservation,
    EquipmentReservation,
    BorrowRequest,
    RequestItem,
    Loan,
    LoanItem,
    LoanEquipment,
    DamageReport,
)
from inventory.services import calculate_bulk_availability  # type: ignore

print("=== 1. DISTINCT COMPONENTS IN CATALOGUE ===")
total_components = Component.objects.count()
active_components = Component.objects.filter(is_active=True).count()
inactive_components = Component.objects.filter(is_active=False).count()
bulk_components = Component.objects.filter(tracking_mode=Component.TrackingMode.BULK).count()
individual_components = Component.objects.filter(tracking_mode=Component.TrackingMode.INDIVIDUAL).count()

print(f"Total Components: {total_components}")
print(f"  - Active: {active_components}, Inactive: {inactive_components}")
print(f"  - Bulk Tracking Mode: {bulk_components}")
print(f"  - Individual Tracking Mode: {individual_components}")
for c in Component.objects.all():
    print(f"    * ID={c.id}, SKU={c.sku}, Mode={c.tracking_mode}, Active={c.is_active}, Name={c.name}")

print("\n=== 2. LABORATORIES ===")
labs = Lab.objects.all()
for l in labs:
    print(f"  - Lab ID={l.id}, Name={l.name}, Active={l.is_active}")

print("\n=== 3. BULK LABSTOCK RECORDS ACROSS ALL LABORATORIES ===")
stocks = LabStock.objects.select_related('lab', 'component').all()
print(f"Total LabStock records: {stocks.count()}")
total_bulk_qty = stocks.aggregate(total=Sum('total_quantity'))['total'] or 0
total_bulk_unavail = stocks.aggregate(unavail=Sum('unavailable_quantity'))['unavail'] or 0
print(f"Total bulk quantity across all stocks: {total_bulk_qty}")
print(f"Total bulk unavailable quantity (stored in DB): {total_bulk_unavail}")

for s in stocks:
    calc_avail = calculate_bulk_availability(s)
    # Check active bulk reservations
    active_res = BulkReservation.objects.filter(lab_stock=s, status=BulkReservation.Status.ACTIVE).aggregate(r=Sum('quantity'))['r'] or 0
    # Check active loans
    active_loans = LoanItem.objects.filter(
        request_item__borrow_request__lab=s.lab,
        request_item__component=s.component,
        return_status__in=[LoanItem.ReturnStatus.NOT_RETURNED, LoanItem.ReturnStatus.PARTIALLY_RETURNED],
    ).aggregate(sum_outstanding=Sum(F("quantity_issued") - F("quantity_returned") - F("quantity_lost")))['sum_outstanding'] or 0

    print(f"  - Stock ID={s.id} | Lab={s.lab.name} (ID={s.lab.id}) | Comp={s.component.name} (ID={s.component.id}, Mode={s.component.tracking_mode}) | Total={s.total_quantity} | DB Unavail={s.unavailable_quantity} | Active Res={active_res} | Active Loans={active_loans} | Calculated Avail={calc_avail}")

print("\n=== 4. EQUIPMENT UNITS (INDIVIDUALLY TRACKED) ===")
units = EquipmentUnit.objects.select_related('lab', 'component').all()
print(f"Total Equipment Units: {units.count()}")
status_counts = EquipmentUnit.objects.values('status').annotate(count=Count('id'))
for sc in status_counts:
    print(f"  - Status {sc['status']}: {sc['count']}")

print("\nEquipment Units grouped by component and lab:")
units_grouped = EquipmentUnit.objects.values('component__name', 'component__id', 'lab__name', 'lab__id', 'status').annotate(count=Count('id')).order_by('component__name', 'lab__name')
for ug in units_grouped:
    print(f"  - Comp: {ug['component__name']} (ID={ug['component__id']}) | Lab: {ug['lab__name']} (ID={ug['lab__id']}) | Status: {ug['status']} | Count: {ug['count']}")

print("\n=== 5. CHECK COMPONENT TRACKING MODE VS STOCK/EQUIPMENT MISMATCHES ===")
for c in Component.objects.all():
    has_lab_stock = LabStock.objects.filter(component=c).exists()
    stock_count = LabStock.objects.filter(component=c).count()
    unit_count = EquipmentUnit.objects.filter(component=c).count()
    print(f"Component '{c.name}' (ID={c.id}, Mode={c.tracking_mode}): LabStock rows={stock_count}, EquipmentUnit rows={unit_count}")

print("\n=== 6. RESERVATIONS & LOANS CONSISTENCY ===")
active_bulk_res = BulkReservation.objects.filter(status=BulkReservation.Status.ACTIVE)
print(f"Active Bulk Reservations: {active_bulk_res.count()}")
for r in active_bulk_res:
    print(f"  - Res ID={r.id}, Stock={r.lab_stock_id}, Qty={r.quantity}, ReqItem={r.request_item_id}")

active_equip_res = EquipmentReservation.objects.filter(status=EquipmentReservation.Status.ACTIVE)
print(f"Active Equipment Reservations: {active_equip_res.count()}")
for r in active_equip_res:
    print(f"  - Res ID={r.id}, Unit={r.equipment_unit_id} (tag={r.equipment_unit.asset_tag}, status={r.equipment_unit.status}), ReqItem={r.request_item_id}")

active_loans = Loan.objects.filter(status__in=[Loan.Status.OPEN, Loan.Status.PARTIALLY_RETURNED])
print(f"Active Loans: {active_loans.count()}")
for l in active_loans:
    print(f"  - Loan ID={l.id}, Status={l.status}, Req={l.borrow_request_id}")
    for item in l.items.all():
        print(f"    * LoanItem ID={item.id}, Comp={item.component.name}, Issued={item.quantity_issued}, Returned={item.quantity_returned}, Lost={item.quantity_lost}, Damaged={item.quantity_damaged}, Status={item.return_status}")
        for le in item.equipment_assignments.all():
            print(f"      > LoanEquipment: Unit={le.equipment_unit.asset_tag}, UnitStatus={le.equipment_unit.status}, ReturnedAt={le.returned_at}")
