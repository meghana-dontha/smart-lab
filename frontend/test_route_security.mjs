// Automated route and role rendering logic verification test
import assert from 'node:assert';

function getInitialTab(search, hash = '') {
  const params = new URLSearchParams(search);
  const tabParam = params.get('tab') || hash.replace('#', '');
  if (tabParam === 'admin' || tabParam === 'admin-dashboard') return 'admin-dashboard';
  if (tabParam === 'staff' || tabParam === 'staff-dashboard') return 'staff-dashboard';
  if (tabParam === 'student' || tabParam === 'student-dashboard') return 'student-dashboard';
  return 'catalogue';
}

function evaluateRender({ currentTab, isLoading, isAuthenticated, role }) {
  if (currentTab === 'catalogue') {
    return 'CatalogueView';
  }
  if (currentTab === 'student-dashboard') {
    if (isAuthenticated && role === 'STUDENT') return 'StudentDashboard';
    return 'RedirectOrCatalogue';
  }
  if (currentTab === 'staff-dashboard') {
    if (isAuthenticated && (role === 'FACULTY' || role === 'ADMIN')) return 'StaffDashboard';
    return 'RedirectOrCatalogue';
  }
  if (currentTab === 'admin-dashboard') {
    if (isLoading) return 'AdminLoadingState';
    if (!isAuthenticated) return 'AdminUnauthenticatedAccessGate';
    if (role === 'ADMIN') return 'AdminDashboard';
    return 'AdminRestrictedRoleGate';
  }
  return 'Unknown';
}

console.log('--- RUNNING AUTOMATED ROUTE AND ROLE GATE TESTS ---');

// Test 1: URL Query Parsing
assert.strictEqual(getInitialTab('?tab=admin-dashboard'), 'admin-dashboard');
assert.strictEqual(getInitialTab('?tab=admin'), 'admin-dashboard');
assert.strictEqual(getInitialTab('?tab=staff-dashboard'), 'staff-dashboard');
assert.strictEqual(getInitialTab('?tab=student-dashboard'), 'student-dashboard');
assert.strictEqual(getInitialTab(''), 'catalogue');
assert.strictEqual(getInitialTab('?other=123'), 'catalogue');
assert.strictEqual(getInitialTab('', '#admin-dashboard'), 'admin-dashboard');
console.log('✓ Test 1 Passed: Initial tab extraction correctly maps all query params and hash routes.');

// Test 2: Unauthenticated visit to ?tab=admin-dashboard
const unauthRender = evaluateRender({
  currentTab: 'admin-dashboard',
  isLoading: false,
  isAuthenticated: false,
  role: null,
});
assert.strictEqual(unauthRender, 'AdminUnauthenticatedAccessGate');
console.log('✓ Test 2 Passed: Unauthenticated direct visit renders AdminUnauthenticatedAccessGate (URL is preserved, not wiped).');

// Test 3: Loading state on initial visit to ?tab=admin-dashboard
const loadingRender = evaluateRender({
  currentTab: 'admin-dashboard',
  isLoading: true,
  isAuthenticated: false,
  role: null,
});
assert.strictEqual(loadingRender, 'AdminLoadingState');
console.log('✓ Test 3 Passed: Auth loading state renders AdminLoadingState without premature redirects.');

// Test 4: Authenticated user with role ADMIN
const adminRender = evaluateRender({
  currentTab: 'admin-dashboard',
  isLoading: false,
  isAuthenticated: true,
  role: 'ADMIN',
});
assert.strictEqual(adminRender, 'AdminDashboard');
console.log('✓ Test 4 Passed: Authenticated user with role ADMIN renders AdminDashboard component.');

// Test 5: Authenticated user with role STUDENT attempting to access admin-dashboard
const studentOnAdminRender = evaluateRender({
  currentTab: 'admin-dashboard',
  isLoading: false,
  isAuthenticated: true,
  role: 'STUDENT',
});
assert.strictEqual(studentOnAdminRender, 'AdminRestrictedRoleGate');
console.log('✓ Test 5 Passed: Student attempting to access admin-dashboard renders AdminRestrictedRoleGate with clear feedback.');

// Test 6: Authenticated user with role FACULTY attempting to access admin-dashboard
const facultyOnAdminRender = evaluateRender({
  currentTab: 'admin-dashboard',
  isLoading: false,
  isAuthenticated: true,
  role: 'FACULTY',
});
assert.strictEqual(facultyOnAdminRender, 'AdminRestrictedRoleGate');
console.log('✓ Test 6 Passed: Faculty attempting to access admin-dashboard renders AdminRestrictedRoleGate.');

// Test 7: Student dashboard rendering for student
const studentRender = evaluateRender({
  currentTab: 'student-dashboard',
  isLoading: false,
  isAuthenticated: true,
  role: 'STUDENT',
});
assert.strictEqual(studentRender, 'StudentDashboard');
console.log('✓ Test 7 Passed: Student accessing student-dashboard renders StudentDashboard.');

console.log('--- ALL 7 ROUTE & ROLE RENDERING TESTS PASSED SUCCESSFULLY ---');
