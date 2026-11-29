# Project status

**Phase 2: complete** · last updated 2026-11-29

The clinic-to-doctor journey works end to end on the shared database:
register → book → check in → doctor calls → consultation → prescription → bill → payment.

## Phase 2: done

### Doctor dashboard
- Today's appointments, waiting count, completed today, upcoming bookings, current consultation
- Own revenue today and this month (from recorded payments, reversals excluded)
- Today's schedule with Start/Open actions, upcoming list, 7-day chart, *Call next patient*
- Refreshes every 10 seconds

### Doctor availability
- Working days, start/end times, one break per day, appointment length (10/15/20/30 min), online on/off
- Leave dates (refused if the day already has bookings), 7-day slot preview
- Reception's slot picker and calendar use these hours, breaks and leave; the calendar shows hours/leave when filtered by doctor
- Saving reports how many existing bookings now fall outside the hours
- Overlaps blocked by server validation plus the unique `slotKey` constraint; Clinic Admin can also edit any doctor's schedule (service level)

### Live queue (both panels)
- Lifecycle `BOOKED → CHECKED_IN → WAITING → IN_CONSULTATION → COMPLETED`, plus `CANCELLED` and `NO_SHOW`
- Reception: check in, walk-in, send in, skip, re-queue, remove, mark no-show; cannot complete a consultation
- Doctor: call next, start (waiting or online), complete
- One consultation per doctor at a time; both panels sync by polling

### Consultation workspace
- Patient summary, visit lifecycle, token, previous visits with vitals and medicines, medical history (allergies highlighted, editable)
- Chief complaint, symptoms, BP, temperature, pulse, weight, diagnosis, clinical notes, follow-up date
- Save draft, complete (diagnosis required; record locks afterwards)
- No automated diagnosis or treatment suggestions

### Digital prescriptions
- Medicine rows (name, dosage, frequency, duration, timing, instructions), add/remove, advice, follow-up date and notes
- Preview, save draft, discard draft, issue, version history
- Issued versions are immutable; *Correct (new version)* creates v+1, and issuing it marks the old one *Superseded*
- PDF with clinic, doctor (qualification, registration no.), patient, date, vitals, diagnosis and medicines
- Doctor-only access; staff get 403; every PDF download is audited

### Billing and invoices
- Ready-to-bill list of completed visits; invoice with consultation fee, extra line items, discount, live totals
- One invoice per visit (unique constraint, concurrency-safe numbering)
- Unpaid / part paid / paid status; cash, UPI and card payments with references; overpayment blocked
- Payment history; reversal by Clinic Admin only, with reason
- Invoice PDF; search by invoice no., patient, ID or mobile; filter by status and date range
- Admin revenue cards on Billing and Dashboard; doctors see only their own revenue

### Follow-ups
- Follow-up dates set by doctors appear for reception (date, doctor, patient contact only)
- *Book follow-up* books a normal slot linked to the original visit; booked/overdue/due-today states

### Online consultation MVP
- Audio, video or chat mode on online bookings; optional meeting link (set by reception or the doctor)
- *Join consultation* opens the link; without a link the doctor can call the patient; clearly labelled as demo (no call engine)
- Same consultation and completion workflow as in-person visits

### Integration and quality
- Related writes run in transactions; notifications queued for WhatsApp (not sent)
- Audit records for sensitive views and all modifications
- 75 tests in 8 files, covering:
  - role-based access and cross-clinic isolation
  - appointment conflicts, availability, breaks and leave
  - prescription immutability
  - billing calculations and payment rules
  - unauthorized access to medical information
  - a full end-to-end workflow test
- `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` all pass
- The full journey was also run in a browser with the seeded accounts

## Phase 1 (done earlier)
Login and roles, patients, appointments (list + week calendar), queue, settings (clinic profile, staff, permissions),
dashboards, seed data and tests.

## Next (Phase 3 candidates)

- **WhatsApp bot:** send queued notifications, prescription/bill PDFs, reminders, booking from chat, STOP handling (needs WhatsApp Business API approval)
- **Clinic Panel:** audit log viewer, invoice cancellation/credit note workflow, GST invoices, staff password reset
- **Doctor Panel:** medicine and advice templates, report uploads, multiple breaks per day, doctor-initiated reschedule
- **Platform:** login rate limiting and lockout, password change on first login, PostgreSQL, backups, deployment pipeline, Playwright E2E tests in CI

## Known limitations

- Dates use a fixed IST offset; clinics outside India would need tz-aware conversion.
- Panel sync is polling (10–15 s), not push.
- One break per day in the availability editor (the data model supports more windows).
- Changing hours does not move existing bookings; reception reschedules them.
- In development, React logs a hydration warning for the hidden input inside Radix `Switch`/`Checkbox` (identical styles, serialized differently). It does not affect production.
