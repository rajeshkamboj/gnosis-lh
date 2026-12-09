# Phase 9 — Release readiness

## Verification

- The release audit checks row-level security, invoker views, direct write grants, the authenticated RPC allowlist and journal balance. Existing pgTAP and browser tests exercise tenant isolation, MFA and retry behavior. Finance exports are session-protected downloads with private, no-store responses.
- The CI restore rehearsal runs after browser tests populate a disposable Supabase stack with synthetic records. It restores a custom-format logical database backup to a fresh database, compares the audit output and records dump and restore elapsed times. The workflow publishes only the evidence JSON and removes the temporary dump.
- The proxy exposes aggregate middleware duration via the Server-Timing header. Use it with Vercel request timing and Supabase query plans to distinguish auth refresh time from page rendering and database time.
- The production snapshot for this review had 39 public tables with RLS, no exposed public security-definer RPCs, no journals and no Storage objects. The synthetic restore exercises a populated ledger. Current production traffic and data volume do not establish a production performance baseline.

## Before the pilot

1. Record the approved Git SHA and previous Vercel deployment that can be restored. Confirm environment names, project URLs, region, callback URLs and invite-only authentication in the intended environment. Keep configuration values and secrets out of the release record.
2. Confirm the backup plan, retention, encrypted storage location, recovery-point and recovery-time objectives. Rehearse vendor-supported recovery on a separate approved target. If private Storage is introduced, back up its objects separately from the database and verify download access after recovery.
3. Run the supported Android, Windows and iOS installation and offline restart checks. Verify an administrator can complete enrolment, invoice, fee payment, partial refund, attendance, selective exam, report and export in an isolated pilot workspace. Confirm the ledger balances and compare cash, dues and advances with the pilot’s source totals.
4. Keep TuFee cutover deferred until exports have been inspected and B10 is approved. Keep live billing activation subject to the approved business settings in the decision register.
5. Obtain owner sign-off for the pilot scope, recovery defaults and release. Record the exact tested deployment and use that release candidate for promotion. Recheck sign-in, access isolation, receipt confirmation, audit visibility and reporting immediately after release.

## Recovery

If the application regresses, pause further rollout and roll back to the recorded deployment once migration compatibility is confirmed. Reconcile transactions written after cutover and verify pending attendance before reopening write access. A database restore may supersede later writes and requires its own owner approval and reconciliation. Record timing and the restored ledger checks for every quarterly rehearsal.
