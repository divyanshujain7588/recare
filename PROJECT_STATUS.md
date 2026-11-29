# Project status

**Phase 3 (final MVP phase): complete** · ReCare · last updated 2026-11-29

## Phase 3: implemented

### WhatsApp bot simulator (`/demo/whatsapp`, demo mode only)
- Pick a seeded patient; phone-style chat with bubbles, timestamps, reply buttons, PDF documents
- Sent / delivered / read ticks (delivery simulated when the "phone" shows the message)
- Messages stored in the shared database; returns 404 unless `DEMO_MODE=true`; only demo clinics; patient held in a signed cookie

### Bot flows (deterministic, no AI, no medical advice)
Book · view upcoming · reschedule · cancel · confirm from reminder · my bills · my prescriptions · talk to clinic
(appointments/bills or a question for the doctor) · feedback · STOP / START · emergency keywords → configured 112 message.
WhatsApp bookings create real appointments that appear in both panels.

### Notification engine
- Provider interface; `MockWhatsAppProvider` by default; `MetaCloudApiProvider` stub for later
- Events: appointment booked / rescheduled / cancelled, upcoming reminder, prescription issued, invoice generated, payment recorded,
  consultation completed (thank-you), follow-up due, medicine reminder
- Database queue with statuses (pending / sent / skipped / failed), unique dedupe keys, retries, consent re-check at send time
- Reminders on demand: admin **Run reminders now** (with look-ahead for demos), `npm run notifications:run`, or `POST /api/cron/reminders`
  for Cloud Scheduler. No hosted worker needed.

### Clinic WhatsApp inbox
Conversation list, search, status filters, unread counts (sidebar badge), chat window, reply, escalate to a doctor, resolve / reopen.
Medical messages, prescriptions and doctor replies are redacted for staff on the server. Doctors see only chats escalated to them.

### Admin
Staff management (with plan doctor limit), clinic profile, reports (revenue chart, payment summary, appointment analytics, feedback),
audit activity with search, notification settings, WhatsApp template preview, recent notification queue, plan tab.

### ReCare brand and plans (added on request)
- Name ReCare, logo and favicon
- Basic / Pro / Pro Max: one definition in `src/lib/plans.ts`; server-side gating; plan picker shows the selected plan's features
  (Settings › Plan and public `/pricing`); demo mode can switch plans; prices "coming soon"
- Static landing page with plan selector, **live on GitHub Pages**: https://divyanshujain7588.github.io/recare/
- Sign in with Google (OAuth code + PKCE, ID token signature checked, existing active staff only); off until credentials are set

### Demo mode and data
1 clinic, 1 admin, 2 receptionists, 3 doctors, 30 patients, 40 appointments, consultations, prescriptions (one corrected),
invoices and payments, WhatsApp conversations (bot booking, waiting for reception, escalated medical question, opted out), feedback.
`npm run demo:reset` restores it. See DEMO_GUIDE.md.

### UI refinements
Consistent shell and typography, loading / empty / error states, toasts, mobile layouts verified at 390 px (grid overflow fixed),
patient picker no longer covers the booking form, unused components removed, every nav link and button wired.

## Test results (2026-11-29)

| Check | Result |
|---|---|
| `prisma migrate deploy` + `npm run demo:reset` | ✔ 30 patients, 40 appointments |
| `npm run lint` | ✔ no warnings |
| `npm run typecheck` | ✔ |
| `npm test` (Vitest) | ✔ **97 tests** in 11 files |
| `npm run test:e2e` (Playwright, Chromium) | ✔ **13 tests** |
| `npm run build` | ✔ |
| Landing page | ✔ https://divyanshujain7588.github.io/recare/ returns 200 |

**End-to-end scenario (Playwright, `e2e/journey.spec.ts`)**: patient books on the WhatsApp simulator → reception sees it and checks in →
doctor sees the waiting patient, calls, consults, issues the prescription (PDF 200) → reception invoices and records payment (PDF 200) →
patient receives prescription, bill, payment and thank-you messages, opens the prescription PDF → admin runs reminders → follow-up reminder
arrives; second run sends nothing.

Also covered: unauthorized medical access (staff 403 on prescription PDFs, redacted inbox, role redirects), clinic isolation, invalid booking
(doctor on leave, slot taken mid-flow, stale buttons, another patient's appointment), duplicate notification prevention, STOP / START,
emergency disclaimer, simulator document ownership, plan gating (Basic locks, doctor limit), Google token verification, cron auth,
mobile layouts (clinic, doctor, simulator).

## Intentionally deferred

- **Real WhatsApp (Meta Cloud API)**: needs business verification and approved templates. The provider interface is ready.
- **Hosting the app**: GCP plan written (Cloud Run + Cloud SQL Postgres in `colorjoy-app`, asia-south1); waiting for approval because it costs money.
- **Google sign-in credentials**: needs an OAuth client created with the `@houseoftech.ai` account.
- **Pricing**: to be decided by management; plans show "Pricing coming soon".
- **Lab tests** (Pro Max): listed as coming soon, not built.
- **Paywall / Razorpay / GST subscription invoices, OTP login, policy pages**: excluded for the web app for now, per instruction.
- Custom domain (to be provided), audit log export, invoice cancellation / credit notes, multiple breaks per day.
