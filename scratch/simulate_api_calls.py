import os
import sys
import json
import django

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend"))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django.setup()

from rest_framework.test import APIRequestFactory, force_authenticate
from inventory.models import User, Lab, Component, LabStock, EquipmentUnit  # type: ignore
from inventory.views import LabViewSet, ComponentViewSet, LabStockViewSet, EquipmentUnitViewSet  # type: ignore

factory = APIRequestFactory()
student_user = User.objects.filter(role=User.Role.STUDENT).first()
admin_user = User.objects.filter(role=User.Role.ADMIN).first()

print(f"Testing with Student: {student_user.username if student_user else 'None'}")
print(f"Testing with Admin: {admin_user.username if admin_user else 'None'}")

# Student Catalogue flow:
print("\n--- STUDENT CATALOGUE API CALLS ---")
# 1. GET /api/v1/labs/
req = factory.get('/api/v1/labs/')
force_authenticate(req, user=student_user)
labs_resp = LabViewSet.as_view({'get': 'list'})(req)
labs_data = labs_resp.data.get('results', labs_resp.data) if isinstance(labs_resp.data, dict) else labs_resp.data
print(f"Labs count: {len(labs_data)}")
first_lab_id = labs_data[0]['id'] if labs_data else None
print(f"First lab ID (auto-selected by CatalogueView): {first_lab_id} ({labs_data[0]['name'] if labs_data else ''})")

# 2. GET /api/v1/components/
req = factory.get('/api/v1/components/')
force_authenticate(req, user=student_user)
comp_resp = ComponentViewSet.as_view({'get': 'list'})(req)
comp_data = comp_resp.data.get('results', comp_resp.data) if isinstance(comp_resp.data, dict) else comp_resp.data
print(f"Components count: {len(comp_data)}")

# 3. GET /api/v1/lab-stocks/?lab={first_lab_id}
req = factory.get(f'/api/v1/lab-stocks/?lab={first_lab_id}')
force_authenticate(req, user=student_user)
stocks_resp = LabStockViewSet.as_view({'get': 'list'})(req)
stocks_data = stocks_resp.data.get('results', stocks_resp.data) if isinstance(stocks_resp.data, dict) else stocks_resp.data
print(f"LabStocks for lab {first_lab_id} count: {len(stocks_data)}")
for s in stocks_data:
    print(f"  Stock for comp ID={s['component']}: total={s['total_quantity']}, unavail={s['unavailable_quantity']}, avail={s['available_quantity']}")

print("\nWhat Student Catalogue renders per component:")
for comp in comp_data:
    stock = next((s for s in stocks_data if s['component'] == comp['id']), None)
    is_bulk = comp['tracking_mode'] == 'BULK'
    if is_bulk:
        if stock:
            status = f"BULK: {stock['available_quantity']} / {stock['total_quantity']} Available"
        else:
            status = "BULK: Not stocked in this lab"
    else:
        status = "INDIVIDUAL: Serialized Unit (hardcoded badge-available, NO quantity)"
    print(f"  - [{comp['sku']}] {comp['name']}: {status}")

# Admin Dashboard flow:
print("\n--- ADMIN DASHBOARD API CALLS ---")
req = factory.get('/api/v1/lab-stocks/')
force_authenticate(req, user=admin_user)
admin_stocks_resp = LabStockViewSet.as_view({'get': 'list'})(req)
admin_stocks = admin_stocks_resp.data.get('results', admin_stocks_resp.data) if isinstance(admin_stocks_resp.data, dict) else admin_stocks_resp.data
print(f"Admin labStocks count: {len(admin_stocks)}")

req = factory.get('/api/v1/equipment/')
force_authenticate(req, user=admin_user)
admin_equip_resp = EquipmentUnitViewSet.as_view({'get': 'list'})(req)
admin_equip = admin_equip_resp.data.get('results', admin_equip_resp.data) if isinstance(admin_equip_resp.data, dict) else admin_equip_resp.data
print(f"Admin equipmentUnits count: {len(admin_equip)}")

total_inv_qty = sum(s.get('total_quantity', 0) for s in admin_stocks)
avail_inv_qty = sum(s.get('available_quantity', 0) for s in admin_stocks)
print(f"Admin Overview Available Inventory Metric: {avail_inv_qty} out of {total_inv_qty} total stock units")

avail_units = sum(1 for u in admin_equip if u.get('status') == 'AVAILABLE')
damaged_units = sum(1 for u in admin_equip if u.get('status') == 'DAMAGED')
print(f"Admin Equipment Units: {avail_units} available, {damaged_units} damaged, total {len(admin_equip)}")
