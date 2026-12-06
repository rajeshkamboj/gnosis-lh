# Phase 3 - Finance

The fees workspace adds student-level invoices, payment history, advance credit, print-ready receipts, tuition recognition and money corrections. It uses the existing tenant and administrator context. Pending dues and monthly gross confirmed receipts on the dashboard come from the ledger.

## Verify on a disposable stack

1. Apply Phase 1 to 3 migrations, then run `supabase test db`, `npm test` and the browser suite.
2. Add a synthetic administrator and student, batch and enrolment. Open Fees. A proposed invoice is visible in the preview, while posting requires an approved policy.
3. The database fixtures provision approved synthetic policy versions inside a rolled-back test. Review the February and March invoices, partial and advance payments, a refund, reversal, discount, release credit, and the reconciled invoice and cash totals.
4. For additional hands-on testing, a database owner may create a test-only row in `billing_policies` in a disposable environment. Label its approval reference as synthetic. Use the student's Fees tab to issue an invoice, record a payment, print the committed receipt, and review the balance and linked corrections.

## Approval and posting controls

Production rollout requires signed decisions B01–B04, B08 and B09, and review of the two-cycle reconciliation. The migration inserts no billing policy. A database owner records a reviewed effective-dated version with the authorization reference. There is no app-side override for an unapproved policy. Fee payments are recorded as confirmed transactions by the administrator. This phase has no payment gateway or automated bank verification.

Calendar monthly, anniversary monthly and contiguous explicit custom cycles are implemented. The calculator uses half-open date ranges, integer-paise rates, once-per-invoice half-up or half-even rounding, and deterministic distribution to line items. A custom cycle stores an exclusive ending date and its fixed rate. Policy changes must follow a valid old-cycle boundary. Optional admissions charging stays off while its scope and fee await approval.

Money writes use a tenant and student transaction lock, database command keys, explicit authorization and immutable documents. The journal entry and its balanced lines are committed in one transaction. Cash, UPI and bank clearing accounts are separate. UPI and bank receipts require a normalized tender reference. Refunds and reversals require a recent TOTP challenge and explicit confirmation before undoing allocations. Closing an already-billed enrolment recalculates affected invoices and returns excess applications to advance credit in the same transaction. Changes that would rebase already-posted joining dates or booked fee terms require a separate reviewed correction.

## Rollout and recovery

Use a disposable or dedicated preview database for testing. Do not activate a production policy with sample decisions. Calendar scheduling and recognition are operator-triggered in this phase. The print action uses the system PDF printer. TuFee balances, payment history and supporting records remain separate from Finance activation and depend on the approved migration plan.

If rollback is required, use a reviewed forward repair and reconcile posted entries. Historical receipts, posting identifiers and journal entries must be preserved. Reusing an idempotency key is safe for the same command and payload. A reused key with changed details is rejected.
