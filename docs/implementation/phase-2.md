# Phase 2 — Students and batches

Phase 2 introduces tenant-scoped student identity, status and archive history, the batch registry, effective weekly schedules, fee plans, agreed terms, and date-based enrolment rosters. Operational records use institute-local dates. Joining and last active dates are both included. An archived identity remains available in enrolment history.

## Review workflow

1. Apply migrations to a disposable Supabase stack. Invite and configure a synthetic administrator with MFA.
2. Create two synthetic batches and a student. Enrol the student in the first batch, close the placement, and rejoin after a gap. Compare the roster for the last active day, a gap day, and the rejoin day.
3. Review a transfer between batches. A rejected destination leaves the original enrolment intact.
4. Preview a batch closure and verify that the confirmed list matches its resulting roster.
5. Download the CSV or XLSX template. Preview an import using synthetic student identities, confirm selections, and repeat the import to exercise duplicate detection.
6. Confirm scope and owner review of the import preview and rejoin before moving to Finance.

## Database integrity

The registry commands require an active administrator with AAL2 and lock each institute’s registry writes in a consistent order. They use composite foreign keys to preserve tenant identity. Postgres exclusion constraints enforce non-overlapping dated terms and enrolments. Commands set revisions, write audit events and run within a single transaction. Direct writes and deletes are denied to the application role.

The migration is additive. If a release needs to be rolled back, restore the earlier app deployment while retaining the Phase 2 tables and audit history. Repair schema or data with a reviewed forward migration.

## Implementation boundaries

The Phase 2 import reads CSV and the first XLSX worksheet. Workbooks must use values for student data and keep within the published file and row limits. Student photo storage remains subject to the owner privacy and retention decision. Historical corrections record the previous dates. When Finance, Attendance or Exams data exists, the standalone correction command refuses changes until the linked correction procedures are available. A fee plan or agreed rate is a contract record. It creates no invoice, payment, balance, or journal entry. Keep the unresolved owner decisions, including privacy and migration cutover, in the decision register. Actual TuFee exports remain uninspected.
