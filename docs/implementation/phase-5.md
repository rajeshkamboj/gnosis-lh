# Phase 5 — Examinations and student progress

Use **Exams** to enter exam details, verify the dated batch roster, freeze the selection, record marks or an explicit non-evaluated status, and publish. Full-batch mode starts with all eligible students selected. Selected-student mode starts empty. For an unpublished exam, returning to draft requires a reason and explicit confirmation before clearing draft results and the roster. Published corrections require a reason and add a publication revision. The earlier publication remains available in the administrator's exam view.

Student profiles and Reports link to published progress. Select a date range spanning up to 12 calendar months. The report includes attendance, equal-weight subject percentages, prior evaluated tests in the same subject, remarks, and source publication versions. Browser print produces the A4 PDF. The browser generates the PNG preview locally with at most five recent results. It excludes remarks, peer data and guardian contact details. The app does not initiate WhatsApp delivery in Phase 5.

B07 remains open. The proposal uses two decimal places for marks and displays percentages to two decimal places. Grade policy v1 uses thresholds A 90%, B 75%, C 60%, D 40% and E below 40%. Pass is exam-specific. Ranks are administrator-only with competition ties. Attendance applies the Phase 4 marked-class denominator, including leave. Guardian exports use the latest published version for the selected date range. Earlier exam publications remain available for administrator review.

## Rollout

Apply the reviewed examination migration after the attendance migration and before promoting the application build. The migration creates tenant-scoped tables, a privileged private write routine behind an invoker wrapper, and immutable publication snapshots. Each command verifies AAL2 and active tenant membership and uses a retry key and revision check. The tenant transaction lock serializes roster freeze with enrolment changes. Exam records, results and publication versions have no browser-role write grants.

Production migration history was previously reported out of sync with repository filenames. Reconcile that history independently before using a bulk database push. Test the migration and exam workflows on a disposable Supabase stack using synthetic fixtures.
