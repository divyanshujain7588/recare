# ClinicDesk: Clinic Management System

A clinic management web app for Indian clinics. It covers the full visit journey shared by the **Clinic Panel**
(Clinic Admin and Receptionist) and the **Doctor Panel**:

> Register patient → book appointment → check in → doctor calls the patient → consultation → prescription → bill → payment

Product plan: https://divyanshujain7588.github.io/clinic-management-product-plan/
Status: Phase 1 and Phase 2 complete. See [PROJECT_STATUS.md](./PROJECT_STATUS.md).

## Tech stack

- Next.js 16 (App Router, Turbopack), React 19, TypeScript (strict)
- Tailwind CSS v4, shadcn/ui (Radix), Lucide icons, Recharts
- Prisma 6 ORM with SQLite
- Zod 4 validation (server-side on every mutation)
- pdf-lib for prescription and invoice PDFs (pure JS, no native build)
- Custom session auth: scrypt password hashing, random session tokens stored hashed in the DB, `httpOnly` cookie
- Vitest for unit and integration tests

## Getting started

Requirements: Node.js 20.9+ and npm.

```bash
npm install
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
npm run setup               # applies migrations and seeds demo data
npm run dev                 # http://localhost:3000
```

> npm 11 blocks package install scripts unless approved. The approvals for Prisma and esbuild are saved in
> `package.json` (`allowScripts`). If `npm install` warns about install scripts, run `npm install-scripts ls`.

### Demo logins

All demo users share the password **`Clinic@123`**. All data is fictional.

| Role | Email | What to try |
|---|---|---|
| Clinic Admin | `admin@sanjeevani.test` | Clinic revenue, payment reversal, staff and settings |
| Receptionist | `reception@sanjeevani.test` | Register, book, check in, queue, billing, follow-ups |
| Doctor | `dr.arjun@sanjeevani.test` | General Physician, Mon–Sat, 10:00–13:00 and 17:00–20:00 (break in between) |
| Doctor | `dr.kavya@sanjeevani.test` | Pediatrician, Mon–Fri; has a leave day in the coming week |
| Doctor | `dr.rohan@sanjeevani.test` | Dermatologist, Tue/Thu/Sat/Sun |
| Clinic Admin, second clinic | `admin@arogya.test` | A separate clinic, used to show data isolation |

The seed creates dates relative to the day you run it. Run `npm run db:seed` again any time to reset the demo data to "today".
Each doctor who works today has completed visits, one patient in consultation and a few waiting, so the queue is live at any hour.

### Try the full journey (two browser windows)

1. Window A: sign in as **reception**. Patients → *Register patient*, then *Book appointment* (or Queue → *Walk-in check-in*).
2. Queue → *Check in*. The patient gets a token and status **Waiting**.
3. Window B (private window): sign in as the **doctor**. The dashboard and Live queue update within 10 seconds.
   *Call next patient* opens the consultation screen.
4. Record vitals and diagnosis, add medicines, *Issue prescription*, then *Complete consultation*. Download the prescription PDF.
5. Window A: Billing → *Ready to bill* → *Bill*. Add line items or a discount, create the invoice, *Record payment* (cash/UPI/card).
6. Both dashboards show the completed visit and the revenue. If a follow-up date was set, it appears under **Follow-ups** for booking.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generate route types and run `tsc --noEmit` |
| `npm test` | Vitest (uses a separate `prisma/test.db`, never the dev DB) |
| `npm run db:migrate` | Create/apply a migration in development |
| `npm run db:deploy` | Apply migrations (CI / production) |
| `npm run db:seed` | Wipe and re-seed demo data |
| `npm run db:studio` | Prisma Studio |

## Visit lifecycle

```
BOOKED ──check in──▶ CHECKED_IN ─▶ WAITING ──call next / start──▶ IN_CONSULTATION ──complete──▶ COMPLETED
   │                                   ▲  │ skip                                                    
   ├──▶ CANCELLED                      └──┘ (back to CHECKED_IN until re-queued)                  
   └──▶ NO_SHOW (booked time passed, never arrived)
```

- Check-in issues a daily per-doctor token and puts the patient in the doctor's queue (**WAITING**) in one transaction.
- Only the doctor completes a consultation. Completion closes the consultation, appointment and queue entry together.
- Online appointments (audio, video or chat) skip the physical queue: the doctor starts them from the Live queue.

## Project structure

```
prisma/
  schema.prisma          data model
  migrations/            SQL migrations (Phase 2 includes data steps for existing rows)
  seed.ts                fictional demo data
src/
  app/                   routes (UI only)
    login/
    clinic/              dashboard, patients, appointments, queue, billing, follow-ups, settings
    doctor/              dashboard, live queue, appointments, consultations/[id], patients, prescriptions, availability
    api/prescriptions/[id]/pdf, api/invoices/[id]/pdf   PDF downloads (role-checked)
  components/            ui/ (shadcn), layout/, shared/, and one folder per feature
  lib/
    auth/                password hashing, sessions, permission matrix
    validation/          Zod schemas
    scheduling.ts        slots, breaks, overlap, queue state machine (pure)
    billing.ts           invoice arithmetic in paise (pure)
    time.ts              IST date helpers
  server/
    services/            business logic + database access (framework-free, tested)
    actions/             server actions: auth check -> service -> revalidate
    pdf/                 PDF layout and documents
  proxy.ts               redirects signed-out users to /login (optimistic only)
tests/                   Vitest unit + integration tests
```

Layering: **UI** calls **server actions**, which authenticate the user and call **services**. Services validate input with Zod,
re-check permissions, scope every query to the user's clinic, use transactions for related writes, and write audit logs.

## Security and privacy model

- **Authentication:** scrypt (N=2^15) password hashes; 256-bit random session tokens; only the SHA-256 of the token is stored.
  Cookie is `httpOnly`, `SameSite=Lax`, `Secure` in production, 12-hour expiry (`SESSION_TTL_HOURS`).
- **Authorization:** one permission matrix (`src/lib/auth/permissions.ts`), checked in every page, server action, route handler
  and again inside every service. The UI only hides controls.
- **Clinic isolation:** every query filters by the signed-in user's `clinicId`. Another clinic's records return "not found".
- **Medical data is doctor-only.** Diagnosis, notes, vitals, medical history and prescriptions are never selected for admin or
  reception (including the follow-up list and invoices). A doctor can open a patient's record only if that patient has an
  appointment with them, and can write only to their own consultations. Prescription PDFs return 403 to staff.
- **Prescriptions are immutable once issued.** Corrections create a new version; the previous one becomes *Superseded*.
- **Billing:** one invoice per visit (unique constraint), payments cannot exceed the balance, only the Clinic Admin can reverse
  a payment (kept in history as *Reversed*). Doctors see only their own revenue; the admin sees the whole clinic.
- **Double booking** is checked in the booking transaction and guaranteed by a unique `slotKey` (doctor + start time).
  Slots respect working hours, breaks and leave days.
- **Audit log:** logins, patient changes, bookings, check-ins, queue changes, consultation views and edits, medical-history
  edits, prescription issue/PDF downloads, invoices, payments and reversals, settings and staff changes.
- **No automated medical advice:** the app never suggests diagnoses or treatment.

## Notes

- Times are stored in UTC and shown in IST (`Asia/Kolkata`, fixed +05:30). Money is stored in paise (integers).
- **WhatsApp is not connected.** Confirmations, prescriptions, bills and follow-up messages are written to the `Notification`
  table (`PENDING` with consent, `SKIPPED` without), with no medical content in the message body, ready for a future sender.
- **Online consultations** use manually supplied meeting links (any tool). ClinicDesk does not host calls; this is labelled in the UI.
- **No payment gateway.** Staff record cash, UPI or card payments received at the desk.
- Panels stay in sync by polling (re-rendering the page every 10–15 seconds while the tab is visible). No WebSockets.
- Next.js Cache Components is off: every screen is per-user and session-gated, so pages render per request.
- SQLite suits a single-clinic pilot. For multi-clinic production, switch the Prisma datasource to PostgreSQL.
