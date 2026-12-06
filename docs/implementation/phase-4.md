# Phase 4 - Attendance and Calendar

The register uses the institute's local date and the effective batch timetable. Eligibility includes the first and last enrolment dates. A rejoin uses the new placement. Present, Absent and Leave are explicit marks. Bulk Present affects unmarked students by default. Changes to a saved register require a reason.

The calendar shows month and agenda views, scoped holidays and register links. A holiday declaration previews affected registers by revision. The institute-wide holiday takes precedence over a batch holiday. Publishing a holiday over a saved register requires confirmation, cancels it in the same database transaction and retains the prior marks for audit. Withdrawing a holiday leaves the register cancelled until an administrator reopens it. Reopening starts a blank register.

Attendance reports display the batch monthly matrix and each student's class history. The proposed attendance rate includes leave in the marked denominator. Unmarked, cancelled and holiday dates are excluded from the rate. Dashboard coverage shows marked, eligible, absent and unmarked separately.

## Production sequence

Apply the Phase 4 migration after Phase 3 and before promoting the app. On an older schema the dashboard keeps its other totals, while the Attendance and Calendar routes indicate that the data update is pending. There is no data import, attendance seed or production write in the verification process.

## Verification

Run the existing CI suite against disposable Supabase. Review a dated roster, a two-tab save, a holiday cancellation and the monthly report using synthetic students. Owner review should cover B06, the proposed leave denominator, scheduled-only registers and the administrator holiday workflow. Device persistence and the offline outbox belong to Phase 8. Exam events are added in Phase 5.

## Integrity and recovery

The attendance command takes the shared registry lock, then the day guard, before reviewing the active holiday and register. Scoped mutation keys make exact retries safe. Membership, roster, holiday and revision checks run inside the transaction. Dates that would orphan active saved marks are blocked until the affected marks are reviewed and cleared with a reason. Revert the application release independently of the additive migration if needed. Preserve existing attendance and audit records during recovery.
