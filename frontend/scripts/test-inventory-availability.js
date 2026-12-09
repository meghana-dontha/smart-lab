/**
 * Inventory Availability & Admin Summary Regression Test
 *
 * Verifies:
 * 1. Individual equipment availability calculation (available vs total count)
 * 2. Zero units in a lab ("Not stocked in this lab")
 * 3. Unavailable / damaged / on-loan units correctly excluded from available count
 * 4. Laboratory switching dynamically re-scopes equipment counts
 * 5. Admin dashboard summary calculations accurately separate bulk inventory from serialized units
 */

import assert from 'node:assert';

console.log('======================================================================');
console.log('PART 1: Individually Tracked Equipment Availability Calculation');
console.log('======================================================================');

function calculateEquipmentAvailability(componentId, selectedLabId, equipmentUnits) {
  const labEquipment = equipmentUnits.filter(
    (u) => u.component === componentId && (selectedLabId ? u.lab === selectedLabId : true)
  );
  const totalUnits = labEquipment.length;
  const availableUnits = labEquipment.filter((u) => u.status === 'AVAILABLE').length;

  if (totalUnits === 0) {
    return {
      statusText: 'Not stocked in this lab',
      badgeClass: 'badge-neutral',
      availableUnits: 0,
      totalUnits: 0,
      isAvailable: false,
    };
  }

  return {
    statusText: `${availableUnits} / ${totalUnits} Available`,
    badgeClass: availableUnits > 0 ? 'badge-available' : 'badge-danger',
    availableUnits,
    totalUnits,
    isAvailable: availableUnits > 0,
  };
}

// Mock dataset
const mockEquipment = [
  // Component 101 in Lab 1 (2 available, 1 damaged)
  { id: 1, component: 101, lab: 1, asset_tag: 'EQ-101-01', status: 'AVAILABLE' },
  { id: 2, component: 101, lab: 1, asset_tag: 'EQ-101-02', status: 'AVAILABLE' },
  { id: 3, component: 101, lab: 1, asset_tag: 'EQ-101-03', status: 'DAMAGED' },

  // Component 101 in Lab 2 (1 on-loan, 1 maintenance)
  { id: 4, component: 101, lab: 2, asset_tag: 'EQ-101-04', status: 'ON_LOAN' },
  { id: 5, component: 101, lab: 2, asset_tag: 'EQ-101-05', status: 'MAINTENANCE' },

  // Component 102 only in Lab 2 (1 available)
  { id: 6, component: 102, lab: 2, asset_tag: 'EQ-102-01', status: 'AVAILABLE' },
];

// Test 1: Available and damaged units in Lab 1
{
  const res = calculateEquipmentAvailability(101, 1, mockEquipment);
  assert.strictEqual(res.totalUnits, 3, 'Lab 1 should have 3 total units of Comp 101');
  assert.strictEqual(res.availableUnits, 2, 'Lab 1 should have 2 available units of Comp 101');
  assert.strictEqual(res.statusText, '2 / 3 Available');
  assert.strictEqual(res.badgeClass, 'badge-available');
  assert.strictEqual(res.isAvailable, true);
  console.log('✓ PASS: Component 101 in Lab 1 displays "2 / 3 Available" (badge-available)');
}

// Test 2: Unavailable units (all on loan or maintenance) in Lab 2
{
  const res = calculateEquipmentAvailability(101, 2, mockEquipment);
  assert.strictEqual(res.totalUnits, 2, 'Lab 2 should have 2 total units of Comp 101');
  assert.strictEqual(res.availableUnits, 0, 'Lab 2 should have 0 available units of Comp 101');
  assert.strictEqual(res.statusText, '0 / 2 Available');
  assert.strictEqual(res.badgeClass, 'badge-danger');
  assert.strictEqual(res.isAvailable, false);
  console.log('✓ PASS: Component 101 in Lab 2 displays "0 / 2 Available" (badge-danger)');
}

// Test 3: Zero units in Lab 1 for Component 102
{
  const res = calculateEquipmentAvailability(102, 1, mockEquipment);
  assert.strictEqual(res.totalUnits, 0, 'Lab 1 should have 0 units of Comp 102');
  assert.strictEqual(res.availableUnits, 0);
  assert.strictEqual(res.statusText, 'Not stocked in this lab');
  assert.strictEqual(res.badgeClass, 'badge-neutral');
  console.log('✓ PASS: Component 102 in Lab 1 displays "Not stocked in this lab" (badge-neutral)');
}

// Test 4: Switching lab for Component 102 from Lab 1 to Lab 2
{
  const lab1Res = calculateEquipmentAvailability(102, 1, mockEquipment);
  const lab2Res = calculateEquipmentAvailability(102, 2, mockEquipment);

  assert.strictEqual(lab1Res.statusText, 'Not stocked in this lab');
  assert.strictEqual(lab2Res.statusText, '1 / 1 Available');
  assert.strictEqual(lab2Res.badgeClass, 'badge-available');
  console.log('✓ PASS: Laboratory switching dynamically updates availability from "Not stocked in this lab" to "1 / 1 Available"');
}

console.log('\n======================================================================');
console.log('PART 2: Admin Dashboard Summary Metric Distinction');
console.log('======================================================================');

function calculateAdminMetrics({ labStocks, equipmentUnits }) {
  const availableInventoryQuantity = labStocks.reduce(
    (sum, s) => sum + (s.available_quantity || 0),
    0
  );
  const totalInventoryQuantity = labStocks.reduce(
    (sum, s) => sum + (s.total_quantity || 0),
    0
  );

  const totalEquipmentUnits = equipmentUnits.length;
  const availableUnitsCount = equipmentUnits.filter((u) => u.status === 'AVAILABLE').length;
  const damagedUnitsCount = equipmentUnits.filter((u) => u.status === 'DAMAGED').length;
  const onLoanUnitsCount = equipmentUnits.filter((u) => u.status === 'ON_LOAN').length;

  return {
    bulk: {
      available: availableInventoryQuantity,
      total: totalInventoryQuantity,
      label: 'BULK INVENTORY',
      subtext: `Available of ${totalInventoryQuantity} total bulk stock units`,
    },
    serialized: {
      available: availableUnitsCount,
      total: totalEquipmentUnits,
      damaged: damagedUnitsCount,
      onLoan: onLoanUnitsCount,
      label: 'SERIALIZED EQUIPMENT',
      subtext: `Available of ${totalEquipmentUnits} registered physical units`,
    },
  };
}

const mockLabStocks = [
  { id: 1, lab: 1, component: 201, total_quantity: 100, available_quantity: 95 },
  { id: 2, lab: 2, component: 201, total_quantity: 50, available_quantity: 50 },
  { id: 3, lab: 1, component: 202, total_quantity: 200, available_quantity: 180 },
];

{
  const adminMetrics = calculateAdminMetrics({
    labStocks: mockLabStocks,
    equipmentUnits: mockEquipment,
  });

  // Bulk checks
  assert.strictEqual(adminMetrics.bulk.available, 325, 'Total available bulk should be 95+50+180=325');
  assert.strictEqual(adminMetrics.bulk.total, 350, 'Total bulk should be 100+50+200=350');
  assert.strictEqual(adminMetrics.bulk.label, 'BULK INVENTORY');
  assert.strictEqual(adminMetrics.bulk.subtext, 'Available of 350 total bulk stock units');

  // Serialized checks
  assert.strictEqual(adminMetrics.serialized.available, 3, 'Total available serialized units should be 3 (EQ-101-01, EQ-101-02, EQ-102-01)');
  assert.strictEqual(adminMetrics.serialized.total, 6, 'Total registered serialized units should be 6');
  assert.strictEqual(adminMetrics.serialized.damaged, 1, 'Total damaged units should be 1');
  assert.strictEqual(adminMetrics.serialized.onLoan, 1, 'Total on-loan units should be 1');
  assert.strictEqual(adminMetrics.serialized.label, 'SERIALIZED EQUIPMENT');
  assert.strictEqual(adminMetrics.serialized.subtext, 'Available of 6 registered physical units');

  // Distinction check: Bulk and serialized are NOT conflated
  assert.notStrictEqual(adminMetrics.bulk.available + adminMetrics.serialized.available, adminMetrics.bulk.available);
  assert.strictEqual(typeof adminMetrics.bulk.available, 'number');
  assert.strictEqual(typeof adminMetrics.serialized.available, 'number');
  console.log('✓ PASS: Admin Overview cleanly separates Bulk Inventory (325/350) and Serialized Equipment (3/6)');
  console.log('✓ PASS: Bulk inventory calculations use LabStock records without conflating equipment unit counts');
  console.log('✓ PASS: Serialized equipment summary reflects individual status lifecycles (available, damaged, on-loan)');
}

console.log('\n======================================================================');
console.log('ALL INVENTORY AVAILABILITY & ADMIN SUMMARY TESTS PASSED!');
console.log('======================================================================');
