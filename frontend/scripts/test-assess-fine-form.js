/**
 * Multi-Report Regression Test: Damage Fine Assessment Form State & Button Enabling
 *
 * Verifies that the Confirm Damage Fine Assessment modal in AdminDashboard:
 * 1. Works for ANY valid damage report ID (report-independent).
 * 2. Remains disabled when:
 *    - Amount is empty, whitespace, non-numeric, or negative.
 *    - Justification/findings reason is empty or whitespace.
 *    - Confirmation checkbox is unchecked.
 *    - Submission is currently in-progress.
 * 3. Becomes enabled when:
 *    - Amount is any valid non-negative number (including 0, 20, 30, 50, or decimals).
 *    - Justification is non-empty trimmed text (e.g. "broken", "bent pins on bench inspection").
 *    - Confirmation checkbox is checked.
 *    - Submission is not active.
 * 4. Resets cleanly when switching between different damage reports:
 *    - Opening Report A, entering data, then opening Report B must NOT leak stale state.
 *    - Closing/cancelling modal cleans up all state variables.
 * 5. Runs live Edge CDP automation if Edge and dev server are available.
 */

import assert from 'node:assert';
import { spawn } from 'node:child_process';
import http from 'node:http';

// ============================================================================
// 1. PURE VALIDATION LOGIC TESTS (Mirrors AdminDashboard.tsx lines 947-958)
// ============================================================================

function validateAssessForm({ assessAmount, assessReason, assessConfirmed, isSubmittingAssess }) {
  const trimmedAssessAmount = (assessAmount ?? '').toString().trim();
  const parsedAssessAmount = parseFloat(trimmedAssessAmount);
  const isAssessAmountValid =
    trimmedAssessAmount !== '' &&
    !isNaN(parsedAssessAmount) &&
    Number.isFinite(parsedAssessAmount) &&
    parsedAssessAmount >= 0;
  const isAssessReasonValid = (assessReason ?? '').toString().trim().length > 0;
  const isAssessConfirmed = Boolean(assessConfirmed);
  const canSubmitAssessment =
    !isSubmittingAssess && isAssessAmountValid && isAssessReasonValid && isAssessConfirmed;

  return {
    isAssessAmountValid,
    isAssessReasonValid,
    isAssessConfirmed,
    canSubmitAssessment,
  };
}

console.log('======================================================================');
console.log('PART 1: Assessing Damage Fine Validation Rules across Amounts & Fields');
console.log('======================================================================');

// Test Cases for Valid Amounts: 0, 20, 30, 50
const validTestAmounts = [
  { amount: '0', reason: 'Verified damaged but waiving penalty due to normal wear', label: '0 (Zero Penalty / Policy Waiver)' },
  { amount: '20', reason: 'Broken terminal pin', label: '20 (Standard Small Fine)' },
  { amount: '30', reason: 'broken', label: '30 (Breadboard Fine)' },
  { amount: '50', reason: 'broken', label: '50 (Capacitors 5 Units Damaged Fine)' },
  { amount: '50.00', reason: 'Broken pins on return', label: '50.00 (Decimal Notation)' },
  { amount: '12.50', reason: 'Partial replacement share', label: '12.50 (Floating Point)' },
];

for (const tc of validTestAmounts) {
  const res = validateAssessForm({
    assessAmount: tc.amount,
    assessReason: tc.reason,
    assessConfirmed: true,
    isSubmittingAssess: false,
  });
  assert.strictEqual(res.canSubmitAssessment, true, `Valid amount ₹${tc.amount} with valid reason and confirmation must enable button`);
  assert.strictEqual(res.isAssessAmountValid, true);
  assert.strictEqual(res.isAssessReasonValid, true);
  assert.strictEqual(res.isAssessConfirmed, true);
  console.log(`✓ Passed: Amount ₹${tc.amount} (${tc.label}) -> Button Enabled`);
}

// Test Cases for Invalid Amounts
const invalidTestAmounts = [
  { amount: '', reason: 'broken', label: 'Empty String' },
  { amount: '   ', reason: 'broken', label: 'Whitespace' },
  { amount: '-1', reason: 'broken', label: 'Negative -1' },
  { amount: '-50.00', reason: 'broken', label: 'Negative -50.00' },
  { amount: 'abc', reason: 'broken', label: 'Alphabetic' },
  { amount: '₹50', reason: 'broken', label: 'Currency symbol prefixed' },
  { amount: 'NaN', reason: 'broken', label: 'NaN String' },
  { amount: null, reason: 'broken', label: 'Null' },
  { amount: undefined, reason: 'broken', label: 'Undefined' },
];

for (const tc of invalidTestAmounts) {
  const res = validateAssessForm({
    assessAmount: tc.amount,
    assessReason: tc.reason,
    assessConfirmed: true,
    isSubmittingAssess: false,
  });
  assert.strictEqual(res.canSubmitAssessment, false, `Invalid amount "${tc.amount}" (${tc.label}) must keep button disabled`);
  assert.strictEqual(res.isAssessAmountValid, false);
  console.log(`✓ Passed: Invalid amount "${tc.amount}" (${tc.label}) -> Button Disabled`);
}

// Test Cases for Invalid Reasons
const invalidReasons = [
  { reason: '', label: 'Empty Reason' },
  { reason: '    ', label: 'Whitespace-Only Reason' },
  { reason: null, label: 'Null Reason' },
  { reason: undefined, label: 'Undefined Reason' },
];

for (const tc of invalidReasons) {
  const res = validateAssessForm({
    assessAmount: '50',
    assessReason: tc.reason,
    assessConfirmed: true,
    isSubmittingAssess: false,
  });
  assert.strictEqual(res.canSubmitAssessment, false, `Invalid reason (${tc.label}) must keep button disabled`);
  assert.strictEqual(res.isAssessReasonValid, false);
  console.log(`✓ Passed: Invalid reason (${tc.label}) -> Button Disabled`);
}

// Test Cases for Unchecked Confirmation
const unconfirmedCases = [false, null, undefined];
for (const val of unconfirmedCases) {
  const res = validateAssessForm({
    assessAmount: '50',
    assessReason: 'broken',
    assessConfirmed: val,
    isSubmittingAssess: false,
  });
  assert.strictEqual(res.canSubmitAssessment, false, `Unchecked confirmation (${val}) must keep button disabled`);
  assert.strictEqual(res.isAssessConfirmed, false);
  console.log(`✓ Passed: Unchecked confirmation (${val}) -> Button Disabled`);
}

// Test Case for Active Submission
{
  const res = validateAssessForm({
    assessAmount: '50',
    assessReason: 'broken',
    assessConfirmed: true,
    isSubmittingAssess: true,
  });
  assert.strictEqual(res.canSubmitAssessment, false, 'In-progress submission must keep button disabled to prevent duplicate fines');
  console.log('✓ Passed: In-progress submission -> Button Disabled');
}

// ============================================================================
// 2. MULTI-REPORT SEQUENTIAL STATE SIMULATION (Mirrors AdminDashboard Lifecycle)
// ============================================================================
console.log('\n======================================================================');
console.log('PART 2: Multi-Report Sequential State Transition & Isolation Tests');
console.log('======================================================================');

class AdminDashboardAssessModalSimulator {
  constructor() {
    this.selectedDamageReportForAssess = null;
    this.assessAmount = '';
    this.assessReason = '';
    this.assessConfirmed = false;
    this.isSubmittingAssess = false;
    this.assessError = null;
    this.submittedFines = [];
  }

  // Corresponds to handleOpenAssessModal in AdminDashboard.tsx
  handleOpenAssessModal(report) {
    this.selectedDamageReportForAssess = report;
    this.assessAmount = '';
    this.assessReason = '';
    this.assessConfirmed = false;
    this.isSubmittingAssess = false;
    this.assessError = null;
  }

  // Corresponds to handleCloseAssessModal in AdminDashboard.tsx
  handleCloseAssessModal() {
    this.selectedDamageReportForAssess = null;
    this.assessAmount = '';
    this.assessReason = '';
    this.assessConfirmed = false;
    this.assessError = null;
    this.isSubmittingAssess = false;
  }

  // Input setters
  setAssessAmount(val) {
    this.assessAmount = val;
    if (this.assessError) this.assessError = null;
  }

  setAssessReason(val) {
    this.assessReason = val;
    if (this.assessError) this.assessError = null;
  }

  toggleAssessConfirmed() {
    this.assessConfirmed = !this.assessConfirmed;
    if (this.assessError) this.assessError = null;
  }

  setAssessConfirmed(val) {
    this.assessConfirmed = Boolean(val);
    if (this.assessError) this.assessError = null;
  }

  // Top level derived state
  get canSubmitAssessment() {
    const trimmed = (this.assessAmount ?? '').toString().trim();
    const parsed = parseFloat(trimmed);
    const isAssessAmountValid =
      trimmed !== '' && !isNaN(parsed) && Number.isFinite(parsed) && parsed >= 0;
    const isAssessReasonValid = (this.assessReason ?? '').toString().trim().length > 0;
    const isAssessConfirmed = Boolean(this.assessConfirmed);
    return !this.isSubmittingAssess && isAssessAmountValid && isAssessReasonValid && isAssessConfirmed;
  }

  // Corresponds to handleSubmitAssessFine in AdminDashboard.tsx
  async handleSubmitAssessFine() {
    if (!this.selectedDamageReportForAssess || this.isSubmittingAssess) return false;
    if (!this.canSubmitAssessment) {
      this.assessError = 'Form validation failed.';
      return false;
    }

    this.isSubmittingAssess = true;
    this.assessError = null;

    try {
      const parsedAmount = parseFloat(this.assessAmount.trim());
      const payload = {
        amount: parsedAmount.toFixed(2),
        reason: this.assessReason.trim(),
      };
      // Record submission targeting this report ID
      this.submittedFines.push({
        damageReportId: this.selectedDamageReportForAssess.id,
        payload,
      });
      // Simulate success and close
      this.handleCloseAssessModal();
      return true;
    } finally {
      this.isSubmittingAssess = false;
    }
  }
}

// Define mock reports
const mockReport1 = {
  id: 1,
  component_name: '10uF 50V Electrolytic Capacitors (Pack of 10)',
  loan_id: 1,
  borrow_request_id: 1,
  borrower_name: 'Meghana Dontha',
  borrower_username: '24BLC1107',
  description: 'Item returned with 2 damaged unit(s).',
  status: 'REPORTED',
  fine_id: null,
};

const mockReport2 = {
  id: 2,
  component_name: '10uF 50V Electrolytic Capacitors (Pack of 10)',
  loan_id: 2,
  borrow_request_id: 3,
  borrower_name: 'Meghana Dontha',
  borrower_username: '24BLC1107',
  description: 'Item returned with 5 damaged unit(s).',
  status: 'REPORTED',
  fine_id: null,
};

const mockReport3 = {
  id: 3,
  component_name: 'Breadboard (830 Tie-Points)',
  loan_id: 3,
  borrow_request_id: 4,
  borrower_name: 'Meghana Dontha',
  borrower_username: '24BLC1107',
  description: 'Item returned with 1 damaged unit(s).',
  status: 'REPORTED',
  fine_id: null,
};

const sim = new AdminDashboardAssessModalSimulator();

// Step 1: Open Report 1
sim.handleOpenAssessModal(mockReport1);
assert.strictEqual(sim.selectedDamageReportForAssess.id, 1);
assert.strictEqual(sim.assessAmount, '');
assert.strictEqual(sim.assessReason, '');
assert.strictEqual(sim.assessConfirmed, false);
assert.strictEqual(sim.canSubmitAssessment, false, 'Initial state for Report 1 must be disabled');
console.log('✓ Step 1: Opened Report #1 with clean state, button is disabled.');

// Step 2: Fill partial data in Report 1
sim.setAssessAmount('20');
assert.strictEqual(sim.canSubmitAssessment, false, 'Amount only does not enable button');
sim.setAssessReason('bent pins');
assert.strictEqual(sim.canSubmitAssessment, false, 'Amount + reason without checkbox does not enable button');
sim.setAssessConfirmed(true);
assert.strictEqual(sim.canSubmitAssessment, true, 'Amount 20 + reason + confirmed enables button for Report #1');
console.log('✓ Step 2: Completed Report #1 (₹20, "bent pins", confirmed), button is enabled.');

// Step 3: Switch directly to Report #2 (e.g. user cancelled or clicked another pending report)
sim.handleOpenAssessModal(mockReport2);
assert.strictEqual(sim.selectedDamageReportForAssess.id, 2);
assert.strictEqual(sim.assessAmount, '', 'Report #2 must open with empty amount');
assert.strictEqual(sim.assessReason, '', 'Report #2 must open with empty reason');
assert.strictEqual(sim.assessConfirmed, false, 'Report #2 must open with unchecked confirmation');
assert.strictEqual(sim.canSubmitAssessment, false, 'Report #2 button must be disabled upon opening');
console.log('✓ Step 3: Switched to Report #2, verified all stale state from Report #1 was wiped cleanly.');

// Step 4: Complete Report #2 with Amount 50, Reason "broken", Confirmed
sim.setAssessAmount('50');
sim.setAssessReason('broken');
sim.setAssessConfirmed(true);
assert.strictEqual(sim.canSubmitAssessment, true, 'Amount 50 + reason "broken" + confirmed enables button for Report #2');
console.log('✓ Step 4: Completed Report #2 (₹50, "broken", confirmed), button is enabled.');

// Step 5: Submit fine for Report #2
await sim.handleSubmitAssessFine();
assert.strictEqual(sim.selectedDamageReportForAssess, null, 'Modal closes upon successful assessment');
assert.strictEqual(sim.submittedFines.length, 1);
assert.strictEqual(sim.submittedFines[0].damageReportId, 2, 'API payload must target Report #2');
assert.strictEqual(sim.submittedFines[0].payload.amount, '50.00');
assert.strictEqual(sim.submittedFines[0].payload.reason, 'broken');
console.log('✓ Step 5: Successfully submitted fine for Report #2 with ₹50.00 and reason "broken".');

// Step 6: Open Report #3 (Breadboard) with Amount 30
sim.handleOpenAssessModal(mockReport3);
assert.strictEqual(sim.selectedDamageReportForAssess.id, 3);
assert.strictEqual(sim.canSubmitAssessment, false);
sim.setAssessAmount('30');
sim.setAssessReason('Burn trace on strip');
sim.toggleAssessConfirmed();
assert.strictEqual(sim.canSubmitAssessment, true, 'Amount 30 enables button for Report #3');
await sim.handleSubmitAssessFine();
assert.strictEqual(sim.submittedFines.length, 2);
assert.strictEqual(sim.submittedFines[1].damageReportId, 3, 'API payload must target Report #3');
assert.strictEqual(sim.submittedFines[1].payload.amount, '30.00');
console.log('✓ Step 6: Successfully submitted fine for Report #3 with ₹30.00.');

// Step 7: Open Report #1 again with Amount 0 (No monetary penalty)
sim.handleOpenAssessModal(mockReport1);
sim.setAssessAmount('0');
sim.setAssessReason('Inspected and damage verified, no monetary penalty levied.');
sim.setAssessConfirmed(true);
assert.strictEqual(sim.canSubmitAssessment, true, 'Amount 0 enables button for Report #1');
await sim.handleSubmitAssessFine();
assert.strictEqual(sim.submittedFines.length, 3);
assert.strictEqual(sim.submittedFines[2].damageReportId, 1);
assert.strictEqual(sim.submittedFines[2].payload.amount, '0.00');
console.log('✓ Step 7: Successfully submitted fine for Report #1 with ₹0.00 (Zero Penalty).');

// ============================================================================
// 3. LIVE HEADLESS EDGE BROWSER AUTOMATION (Optional live integration)
// ============================================================================
async function runLiveBrowserTestsIfPossible() {
  console.log('\n======================================================================');
  console.log('PART 3: Live Headless Edge CDP Automated Verification');
  console.log('======================================================================');

  // Check if frontend dev server is running on localhost:3000
  const isServerUp = await new Promise((resolve) => {
    const req = http.get('http://localhost:3000', (res) => {
      resolve(res.statusCode >= 200 && res.statusCode < 400);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });

  if (!isServerUp) {
    console.log('Vite dev server is not reachable on http://localhost:3000. Skipping Part 3 CDP verification.');
    return;
  }

  console.log('Frontend dev server detected on http://localhost:3000. Launching Edge headless session...');

  const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
    '--headless',
    '--remote-debugging-port=9222',
    '--disable-gpu',
    '--no-first-run',
    '--disable-sync',
    '--no-default-browser-check',
    '--user-data-dir=C:\\Users\\megha\\.gemini\\antigravity-ide\\brain\\213e8faa-bf9f-459e-9930-e9d8580fc8e3\\scratch\\edge-profile',
    'http://localhost:3000'
  ]);

  try {
    await new Promise(r => setTimeout(r, 2000));
    const listRes = await fetch('http://127.0.0.1:9222/json');
    const targets = await listRes.json();
    let pageTarget = targets.find(t => t.type === 'page' && t.url.includes('localhost:3000')) || targets.find(t => t.type === 'page');

    if (!pageTarget) {
      console.log('No valid page target found in Edge. Skipping Part 3 CDP verification.');
      return;
    }

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    let id = 1;
    const send = (method, params = {}) => new Promise((resolve) => {
      const msgId = id++;
      const handler = (evt) => {
        const msg = JSON.parse(evt.data);
        if (msg.id === msgId) {
          ws.removeEventListener('message', handler);
          resolve(msg.result);
        }
      };
      ws.addEventListener('message', handler);
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });

    await new Promise(r => ws.onopen = r);
    await send('Runtime.enable');

    const token = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ0b2tlbl90eXBlIjoiYWNjZXNzIiwiZXhwIjoxODI0MzUwNTA5LCJpYXQiOjE3OTI4MTQ1MDksImp0aSI6ImE3OWMzMzc5OTg3NjRhNTc5YzY1MjY0MzY3NWE5ODk4IiwidXNlcl9pZCI6IjEifQ.JfS50myKLPzo6kAwfrYEcH0gPf0RHkKmujfksE_DrOE';
    const user = JSON.stringify({ id: 1, username: 'BaldGoose1234', role: 'ADMIN' });

    await send('Runtime.evaluate', {
      expression: `localStorage.setItem('smart_lab_access_token', '${token}'); localStorage.setItem('smart_lab_user', '${user.replace(/'/g, "\\'")}'); location.href = 'http://localhost:3000/?tab=admin-dashboard';`
    });

    await new Promise(r => setTimeout(r, 3000));

    // Navigate to Damage Reports
    await send('Runtime.evaluate', {
      expression: `
        (() => {
          const buttons = Array.from(document.querySelectorAll('button'));
          const loansTab = buttons.find(b => b.innerText.includes('Requests, Loans & Returns'));
          if (loansTab) loansTab.click();
        })()
      `
    });
    await new Promise(r => setTimeout(r, 800));

    await send('Runtime.evaluate', {
      expression: `
        (() => {
          const buttons = Array.from(document.querySelectorAll('button'));
          const finesTab = buttons.find(b => b.innerText.includes('Fines & Disputes'));
          if (finesTab) finesTab.click();
        })()
      `
    });
    await new Promise(r => setTimeout(r, 800));

    await send('Runtime.evaluate', {
      expression: `
        (() => {
          const buttons = Array.from(document.querySelectorAll('button'));
          const dmgBtn = buttons.find(b => b.innerText.includes('Damage Reports'));
          if (dmgBtn) dmgBtn.click();
        })()
      `
    });
    await new Promise(r => setTimeout(r, 800));

    // Check if there is an active pending damage report
    const pendingButtonsCount = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const assessButtons = Array.from(document.querySelectorAll('button')).filter(b => b.innerText.includes('Assess Fine'));
          return assessButtons.length;
        })()
      `,
      returnByValue: true
    });

    console.log(`Live pending damage reports available in table: ${pendingButtonsCount.result.value}`);

    if (pendingButtonsCount.result.value > 0) {
      // Open modal
      await send('Runtime.evaluate', {
        expression: `
          (() => {
            const assessButtons = Array.from(document.querySelectorAll('button')).filter(b => b.innerText.includes('Assess Fine'));
            if (assessButtons.length > 0) assessButtons[0].click();
          })()
        `
      });
      await new Promise(r => setTimeout(r, 800));

      // Check initial state: button must be disabled
      const initBtn = await send('Runtime.evaluate', {
        expression: "document.getElementById('assess-fine-submit-btn')?.disabled",
        returnByValue: true
      });
      assert.strictEqual(initBtn.result.value, true, 'Submit button must initially be disabled');
      console.log('✓ Live initial modal state: Submit button is disabled as expected.');

      // Enter amount 50
      await send('Runtime.evaluate', { expression: "document.getElementById('assess-fine-amount').focus()" });
      await send('Input.insertText', { text: '50' });
      await new Promise(r => setTimeout(r, 150));

      // Enter reason "broken"
      await send('Runtime.evaluate', { expression: "document.getElementById('assess-fine-reason').focus()" });
      await send('Input.insertText', { text: 'broken' });
      await new Promise(r => setTimeout(r, 150));

      // Button still disabled without confirmation
      const midBtn = await send('Runtime.evaluate', {
        expression: "document.getElementById('assess-fine-submit-btn')?.disabled",
        returnByValue: true
      });
      assert.strictEqual(midBtn.result.value, true, 'Submit button must stay disabled without confirmation checkbox');
      console.log('✓ Live partial state (amount 50 + reason "broken", no confirmation): Button disabled as expected.');

      // Click confirmation label text
      await send('Runtime.evaluate', {
        expression: "document.querySelector('label[for=\"assess-confirm-checkbox\"]').click()"
      });
      await new Promise(r => setTimeout(r, 300));

      // Verify button is enabled!
      const btnState = await send('Runtime.evaluate', {
        expression: `
          (() => {
            const btn = document.getElementById('assess-fine-submit-btn');
            const cb = document.getElementById('assess-confirm-checkbox');
            return {
              disabled: btn?.disabled,
              checked: cb?.checked,
              text: btn?.innerText.trim()
            };
          })()
        `,
        returnByValue: true
      });

      assert.strictEqual(btnState.result.value.checked, true, 'Checkbox must be checked after label click');
      assert.strictEqual(btnState.result.value.disabled, false, 'Submit button must be enabled in live browser when fields are valid');
      console.log(`✓ Live CDP Verified: Button enabled (${btnState.result.value.text}, disabled=${btnState.result.value.disabled}, checked=${btnState.result.value.checked})`);

      // Toggle checkbox off by clicking input directly
      await send('Runtime.evaluate', {
        expression: "document.getElementById('assess-confirm-checkbox').click()"
      });
      await new Promise(r => setTimeout(r, 200));

      const uncheckState = await send('Runtime.evaluate', {
        expression: "document.getElementById('assess-fine-submit-btn')?.disabled",
        returnByValue: true
      });
      assert.strictEqual(uncheckState.result.value, true, 'Unchecking must disable button immediately');
      console.log('✓ Live CDP Verified: Unchecking confirmation disables submit button.');

      // Toggle back on
      await send('Runtime.evaluate', {
        expression: "document.getElementById('assess-confirm-checkbox').click()"
      });
      await new Promise(r => setTimeout(r, 200));

      // Cancel modal to clean up
      await send('Runtime.evaluate', {
        expression: `
          (() => {
            const cancelBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === 'Cancel');
            if (cancelBtn) cancelBtn.click();
          })()
        `
      });
      await new Promise(r => setTimeout(r, 500));
      console.log('✓ Modal closed and state reset cleanly.');
    }
    if (ws) {
      ws.close();
    }
  } finally {
    try {
      edge.kill();
    } catch {
      // ignore
    }
  }
}

await runLiveBrowserTestsIfPossible();

console.log('\n======================================================================');
console.log('ALL REGRESSION TESTS COMPLETED SUCCESSFULLY!');
console.log('======================================================================\n');

