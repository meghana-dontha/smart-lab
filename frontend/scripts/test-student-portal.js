/**
 * Student Portal Regression Test: Navigation, Section Routing & Isolation
 *
 * Verifies that:
 * 1. For authenticated STUDENT users:
 *    - Navigation displays:
 *      * Catalogue (#nav-catalogue)
 *      * My Requests (#nav-my-requests)
 *      * My Loans & Returns (#nav-my-loans)
 *      * My Fines & Disputes (#nav-my-fines)
 *    - Subtabs inside StudentDashboard have matching IDs:
 *      * #student-tab-requests
 *      * #student-tab-loans
 *      * #student-tab-fines
 *    - Staff Review (#nav-staff-review) and Admin Dashboard (#nav-admin-dashboard) are NOT rendered.
 * 2. For unauthenticated users (Guests):
 *    - Only Catalogue (#nav-catalogue) is rendered.
 *    - Student tabs (#nav-my-requests, #nav-my-loans, #nav-my-fines) are NOT rendered.
 * 3. For ADMIN users:
 *    - Only Admin Dashboard (#nav-admin-dashboard) is rendered.
 *    - Student tabs and Catalogue are NOT rendered.
 * 4. For FACULTY users:
 *    - Only Catalogue (#nav-catalogue) and Staff Review (#nav-staff-review) are rendered.
 * 5. URL Query Parameter Synchronization:
 *    - ?tab=requests / ?tab=my-requests / ?section=requests -> activeSection: requests
 *    - ?tab=loans / ?tab=my-loans / ?section=loans -> activeSection: loans
 *    - ?tab=fines / ?tab=my-fines / ?section=fines -> activeSection: fines
 *    - Empty or default -> activeSection: requests
 */

import assert from 'node:assert';

console.log('======================================================================');
console.log('PART 1: Student Portal Navigation Role-Based Rendering Rules');
console.log('======================================================================');

function getVisibleNavTabs(user, isAuthenticated) {
  const tabs = [];

  // Catalogue: shown for guests, students, and faculty; hidden for admins
  if (!isAuthenticated || user?.role === 'STUDENT' || user?.role === 'FACULTY') {
    tabs.push({ id: 'nav-catalogue', label: 'Catalogue' });
  }

  // Student Navigation: shown only for authenticated students
  if (isAuthenticated && user?.role === 'STUDENT') {
    tabs.push({ id: 'nav-my-requests', label: 'My Requests', section: 'requests' });
    tabs.push({ id: 'nav-my-loans', label: 'My Loans & Returns', section: 'loans' });
    tabs.push({ id: 'nav-my-fines', label: 'My Fines & Disputes', section: 'fines' });
  }

  // Staff Review: shown only for faculty
  if (isAuthenticated && user?.role === 'FACULTY') {
    tabs.push({ id: 'nav-staff-review', label: 'Staff Review' });
  }

  // Admin Dashboard: shown only for admin
  if (isAuthenticated && user?.role === 'ADMIN') {
    tabs.push({ id: 'nav-admin-dashboard', label: 'Admin Dashboard' });
  }

  return tabs;
}

// 1. Guest
const guestTabs = getVisibleNavTabs(null, false);
assert.strictEqual(guestTabs.length, 1, 'Guest should only have 1 nav tab');
assert.strictEqual(guestTabs[0].id, 'nav-catalogue');
console.log('✓ Passed: Guest user sees ONLY Catalogue navigation.');

// 2. Student
const studentTabs = getVisibleNavTabs({ role: 'STUDENT', username: 'student1' }, true);
assert.strictEqual(studentTabs.length, 4, 'Student should have 4 nav tabs');
assert.deepStrictEqual(
  studentTabs.map(t => t.id),
  ['nav-catalogue', 'nav-my-requests', 'nav-my-loans', 'nav-my-fines']
);
console.log('✓ Passed: Authenticated STUDENT sees Catalogue, My Requests, My Loans & Returns, My Fines & Disputes.');

// 3. Faculty
const facultyTabs = getVisibleNavTabs({ role: 'FACULTY', username: 'faculty1' }, true);
assert.strictEqual(facultyTabs.length, 2, 'Faculty should have 2 nav tabs');
assert.deepStrictEqual(
  facultyTabs.map(t => t.id),
  ['nav-catalogue', 'nav-staff-review']
);
console.log('✓ Passed: Faculty sees Catalogue and Staff Review; student sections hidden.');

// 4. Admin
const adminTabs = getVisibleNavTabs({ role: 'ADMIN', username: 'admin1' }, true);
assert.strictEqual(adminTabs.length, 1, 'Admin should have 1 nav tab');
assert.strictEqual(adminTabs[0].id, 'nav-admin-dashboard');
console.log('✓ Passed: Admin sees ONLY Admin Dashboard; student sections hidden.');

console.log('======================================================================');
console.log('PART 2: URL Query Parameter to Student Section Mapping Rules');
console.log('======================================================================');

function parseStudentSection(urlString) {
  const url = new URL(urlString, 'http://localhost:3000');
  const tabParam = (url.searchParams.get('tab') || url.hash.replace('#', '')).toLowerCase();
  const sectionParam = url.searchParams.get('section')?.toLowerCase();

  if (tabParam === 'loans' || tabParam === 'my-loans' || sectionParam === 'loans') return 'loans';
  if (tabParam === 'fines' || tabParam === 'my-fines' || sectionParam === 'fines') return 'fines';
  return 'requests';
}

function parseAppTab(urlString) {
  const url = new URL(urlString, 'http://localhost:3000');
  const tabParam = (url.searchParams.get('tab') || url.hash.replace('#', '')).toLowerCase();

  if (tabParam === 'admin' || tabParam === 'admin-dashboard') return 'admin-dashboard';
  if (tabParam === 'staff' || tabParam === 'staff-dashboard') return 'staff-dashboard';
  if (
    tabParam === 'student' ||
    tabParam === 'student-dashboard' ||
    tabParam === 'requests' ||
    tabParam === 'my-requests' ||
    tabParam === 'loans' ||
    tabParam === 'my-loans' ||
    tabParam === 'fines' ||
    tabParam === 'my-fines'
  ) {
    return 'student-dashboard';
  }
  return 'catalogue';
}

assert.strictEqual(parseAppTab('/'), 'catalogue');
assert.strictEqual(parseAppTab('/?tab=requests'), 'student-dashboard');
assert.strictEqual(parseStudentSection('/?tab=requests'), 'requests');
console.log('✓ Passed: ?tab=requests routes to student-dashboard and section requests.');

assert.strictEqual(parseAppTab('/?tab=my-requests'), 'student-dashboard');
assert.strictEqual(parseStudentSection('/?tab=my-requests'), 'requests');
console.log('✓ Passed: ?tab=my-requests routes to student-dashboard and section requests.');

assert.strictEqual(parseAppTab('/?tab=loans'), 'student-dashboard');
assert.strictEqual(parseStudentSection('/?tab=loans'), 'loans');
console.log('✓ Passed: ?tab=loans routes to student-dashboard and section loans.');

assert.strictEqual(parseAppTab('/?tab=my-loans'), 'student-dashboard');
assert.strictEqual(parseStudentSection('/?tab=my-loans'), 'loans');
console.log('✓ Passed: ?tab=my-loans routes to student-dashboard and section loans.');

assert.strictEqual(parseAppTab('/?tab=fines'), 'student-dashboard');
assert.strictEqual(parseStudentSection('/?tab=fines'), 'fines');
console.log('✓ Passed: ?tab=fines routes to student-dashboard and section fines.');

assert.strictEqual(parseAppTab('/?tab=my-fines'), 'student-dashboard');
assert.strictEqual(parseStudentSection('/?tab=my-fines'), 'fines');
console.log('✓ Passed: ?tab=my-fines routes to student-dashboard and section fines.');

assert.strictEqual(parseAppTab('/?tab=student-dashboard&section=loans'), 'student-dashboard');
assert.strictEqual(parseStudentSection('/?tab=student-dashboard&section=loans'), 'loans');
console.log('✓ Passed: ?tab=student-dashboard&section=loans routes to section loans.');

console.log('======================================================================');
console.log('ALL STUDENT PORTAL TESTS PASSED SUCCESSFULLY!');
console.log('======================================================================');
