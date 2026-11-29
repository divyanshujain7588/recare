# Project status

**Phase 1 (MVP): complete** · last updated 2026-11-29

## Phase 1: done

### Foundation
- Next.js 16 + TypeScript strict + Tailwind v4 + shadcn/ui, light theme (primary #2563EB, background #F8FAFC)
- Collapsible sidebar (remembered per device), mobile drawer, responsive desktop/tablet/mobile layouts
- Skeleton loading states, empty states, inline validation errors, toast notifications, error and 404 pages
- Prisma schema with migrations: Clinic, User, Session, DoctorProfile, DoctorAvailability, Patient, Appointment, QueueEntry,
  Consultation, Prescription, PrescriptionItem, Invoice, Payment, WhatsAppConversation, WhatsAppMessage, Notification, AuditLog
- Seed script with two fictional clinics, 5 staff + 1 second-clinic admin and doctor, 60 patients, ~400 appointments,
  consultations, prescriptions, invoices, payments and WhatsApp conversations

### Authentication and roles
- Login page, role-based redirect (admin/receptionist → Clinic Panel, doctor → Doctor Panel), sign out
- scrypt password hashing, DB-backed sessions with hashed tokens, secure cookies
- Server-side permission checks in pages, actions and services; clinic-level data isolation
- Audit log for logins and all mutations

### Clinic Panel
- **Dashboard:** today's appointments, registered patients, waiting now, completed today, pending bills, today's table,
  quick actions, 14-day appointment activity chart (with table view)
- **Patients:** register (auto patient ID per clinic, e.g. `SFC-00049`), age or DOB, gender, mobile, WhatsApp consent,
  search (name/mobile/ID), gender and consent filters, pagination, edit, profile with appointment history and bills.
  Duplicate check on name + mobile. No medical data is shown.
- **Appointments:** list (per day) and week calendar, doctor/status filters, book with patient search and live slot picker,
  in-person and online types, reschedule, cancel with reason, check-in from the list. Duplicate slot booking is blocked in
  the transaction and by a unique DB constraint.
- **Queue:** check in booked patients, walk-in check-in, automatic daily token per doctor, now-serving card per doctor,
  call next, send in, complete, skip, back to queue, remove, wait times, auto refresh every 30 s
- **Settings:** clinic profile (admin edits, receptionist read-only), staff list, add staff (doctors get a profile and default
  schedule), activate/deactivate (cannot deactivate yourself or the last admin), roles and permissions matrix

### Doctor Panel foundation
- Layout and navigation, dashboard with own appointments today, waiting count, current patient, 7-day chart
- Placeholder pages for live queue, appointments, patients & records, prescriptions, availability

### Quality
- `npm run lint`, `npm run typecheck`, `npm test` (41 tests), `npm run build` all pass
- Tests cover: permission matrix, slot generation, IST time handling, queue transitions, patient validation,
  duplicate and concurrent slot booking, reschedule/cancel, cross-clinic isolation, staff management permissions,
  inactive-user login, and that staff never receive diagnosis/notes/prescriptions

## Phase 2: next

### Doctor Panel
- Live queue for doctors (call next from the doctor's desk)
- Consultation screen: chief complaint, vitals, diagnosis, clinical notes, follow-up date
- Digital prescriptions with medicine templates; issued prescriptions are versioned, never edited
- Patient medical history timeline and report uploads
- Availability editor: weekly timings, breaks, leave days, slot length, online availability
- Doctor's own revenue view

### Clinic Panel
- Billing: create invoices, record payments (cash/UPI/card), partial payments, receipts; admin-only payment reversal
- Follow-up booking from a completed visit
- Admin revenue dashboard and audit log viewer
- Staff password reset and profile editing; receptionist "manage availability" permission toggle
- WhatsApp inbox for "Talk to clinic" hand-offs (medical questions routed to the doctor)

### WhatsApp bot (needs WhatsApp Business API approval)
- Send queued notifications: confirmation, reschedule, cancel, reminders
- Prescription PDF and bill delivery, medicine and follow-up reminders, STOP handling
- Booking, rescheduling and cancelling from chat; online consultation join links; feedback

### Platform
- Rate limiting and lockout on login; password change on first login
- PostgreSQL for production, backups, deployment pipeline
- End-to-end browser tests (Playwright)

## Known limitations
- Dates use a fixed IST offset; clinics outside India would need tz-aware conversion.
- Queue auto-refresh is polling (30 s), not real time.
- The patient picker in booking search returns the first 8 matches.
- In development, React logs a hydration warning for the hidden input inside Radix `Switch`/`Checkbox`
  (same styles, serialized differently). It does not affect behavior or production.
