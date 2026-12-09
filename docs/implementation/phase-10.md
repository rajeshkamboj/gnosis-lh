# Phase 10 — Workspace redesign

## Design

Light mode uses a warm paper canvas and dark mode uses ink with slate surfaces. Teal indicates the brand, actionable links and selections. Blue denotes information, indigo denotes learning and exams, amber denotes pending attention, green denotes success, and red denotes errors. Neutral surfaces are shared by table headers, form sections and empty states. Color always has a label or icon alongside it. Token definitions are in `src/app/globals.css`. Shared patterns live in `ui/workspace-states`, `ui/workflow-progress`, `registry/filter-toolbar` and `registry/display`.

The CI browser suite captures Dashboard, Students and Attendance in both themes at 1440 and 390 pixels. It also checks reflow at 320, 768 and 1280 pixels. The theme unit test verifies normal-text contrast on the primary and semantic surfaces. Use synthetic fixtures for all design review.

## Flow changes

| Task                             | Earlier path                                                                                | Phase 10 path                                                                                                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open today’s register            | Dashboard → Attendance → choose batch → Open register.                                      | Dashboard → the scheduled batch’s Open register action. One click when the class is on the dashboard.                                                                                                               |
| Enrol after saving a student     | Student overview → Enrolments → placement.                                                  | Student overview → Add to batch, landing directly at placement.                                                                                                                                                     |
| Find a student                   | Full filter grid with search, grade, batch, school and status.                              | Search and batch stay visible. Other filters collapse under More filters. Active filters have labels and a clear action. The student opens from the same row link.                                                  |
| Record a fee                     | Open the student’s fees workspace, then find Collect fee.                                   | Open the student’s fees workspace and choose Record payment. The component retains the existing allocation, confirmation and receipt steps. Invoice preview is the primary action until billing policy is approved. |
| Find a recipient while composing | Search in a separate form, then return to the message. A full page search could lose edits. | Find the recipient within the compose form. The server still supplies scoped matches and the draft stays visible. Review recipients before preparing manual WhatsApp handoff.                                       |
| Read progress coverage           | Attendance rate was prominent. Recorded-class coverage was in explanatory text below it.    | Present among marked classes and attendance coverage are adjacent and equally prominent.                                                                                                                            |

## Data and verification

The dashboard uses the existing attendance month and daily totals functions, the current finance report and dashboard functions, and a bounded grade query. The grade aggregate is shown only when all active grades are present in the result. The recent activity feed selects only timestamps and a small allowlist of non-sensitive administrator events. Its output never includes audit reasons or change summaries.

No migration or new environment variable is needed. The finance posting and correction rules, exam publishing, date-based enrolments, tenant and MFA boundaries, offline download and queue, and WhatsApp consent and handoff continue to use the existing implementations. Before release, compare the preview captures at 200% browser zoom and on physical mobile devices. s’s before-unload protection for document navigation. Browser history behavior varies by client. Save before traversing history if the browser does not present that protection.

The browser artifact includes a dashboard navigation timing sample measured on synthetic CI data. Use it as a development sample alongside the Vercel preview and the Phase 9 request timing header. Timing under production load still needs to be measured on the eventual release candidate.
