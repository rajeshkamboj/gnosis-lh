# Phase 6 — Communication and notifications

Communication supports single students, selected students, current batches, all active students and active students with outstanding fees. A guardian decision must be recorded for the current number before any student is eligible. A shared number is combined for group notices. Fee, receipt and progress cards stay student-specific.

The draft stores the template, scope, recipient reference and a fingerprint. The export action rechecks the current number, guardian decision, published assessment or financial source. Refresh the review when those change. Fee cards use live invoice balances. Receipt cards require an exact uncorrected payment. Progress cards use the latest published individual assessment. Private text is omitted from the WhatsApp URL. Exported files are generated on demand and never stored in a public bucket.

Download PNG and Copy message support desktop and browsers without a file share sheet. Native sharing is offered when the browser supports the PNG file. In either path the administrator verifies the number and completes the message in WhatsApp. Prepared, Handed off and Confirmed sent describe manual operator actions. Birthdays stay in the internal notification inbox alongside upcoming exams, holidays and recent manual handoffs.

## Owner review

B11 covers guardian consent and retention, approved notice content, institute contact details and UPI identity. The migration creates an empty communications configuration. Until an administrator records guardian consent for the current number, the recipient is skipped. A payment QR is optional and requires an administrator to explicitly attest the payee. Scan a sample with the intended UPI app before using the card with guardians. Father names and guardian contact details are omitted from exported cards.

Apply the migration after Phases 4 and 5, verify its RLS and RPC grants, and deploy the matching application. Supabase migration history for earlier releases may differ from repository filenames. Review that separately before a bulk push.
