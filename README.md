# ClinicDesk: Clinic Management System (Phase 1 MVP)

A clinic management web app for Indian clinics. Phase 1 covers the **Clinic Panel** (Clinic Admin and Receptionist) and the **Doctor Panel foundation**.
Product plan: https://divyanshujain7588.github.io/clinic-management-product-plan/

## Tech stack

- Next.js 16 (App Router, Turbopack), React 19, TypeScript (strict)
- Tailwind CSS v4, shadcn/ui (Radix), Lucide icons, Recharts
- Prisma 6 ORM with SQLite
- Zod 4 validation (server-side on every mutation)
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

| Role | Email | Lands on |
|---|---|---|
| Clinic Admin | `admin@sanjeevani.test` | Clinic Panel (full access) |
| Receptionist | `reception@sanjeevani.test` | Clinic Panel (no staff or settings changes) |
| Doctor | `dr.arjun@sanjeevani.test` | Doctor Panel (General Physician, Mon–Sat) |
| Doctor | `dr.kavya@sanjeevani.test` | Doctor Panel (Pediatrician, Mon–Fri) |
| Doctor | `dr.rohan@sanjeevani.test` | Doctor Panel (Dermatologist, Tue/Thu/Sat/Sun) |
| Clinic Admin, second clinic | `admin@arogya.test` | A separate clinic, used to show data isolation |

The seed creates dates relative to the day you run it. Run `npm run db:seed` again any time to reset the demo data to "today".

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

## Project structure

```
prisma/
  schema.prisma          data model (16 domain models + Session)
  migrations/            SQL migrations
  seed.ts                fictional demo data
src/
  app/                   routes (UI only)
    login/               sign-in
    clinic/              Clinic Panel: dashboard, patients, appointments, queue, settings
    doctor/              Doctor Panel: dashboard + Phase 2 placeholders
  components/
    ui/                  shadcn/ui primitives
    layout/              app shell, collapsible sidebar
    shared/              page header, stat card, badges, empty state, skeletons, form field
    patients/ appointments/ queue/ settings/ dashboard/   feature components
  lib/
    auth/                password hashing, sessions, permission matrix
    validation/          Zod schemas
    scheduling.ts        slot generation, overlap, queue state machine (pure)
    time.ts              IST date helpers
  server/
    services/            business logic + database access (framework-free, tested)
    actions/             server actions: auth check -> service -> revalidate
  proxy.ts               redirects signed-out users to /login (optimistic only)
tests/                   Vitest unit + integration tests
```

Layering: **UI** (`app/`, `components/`) calls **server actions** (`server/actions`), which authenticate the user and call
**services** (`server/services`). Services validate input with Zod, re-check permissions, scope every query to the user's clinic,
and write audit logs. Services never import Next.js, so they are tested directly against a SQLite test database.

## Security model

- **Authentication:** scrypt (N=2^15) password hashes; 256-bit random session tokens; only the SHA-256 of the token is stored.
  Cookie is `httpOnly`, `SameSite=Lax`, `Secure` in production, 12-hour expiry (`SESSION_TTL_HOURS`). Deactivating a user deletes their sessions.
- **Authorization:** one permission matrix (`src/lib/auth/permissions.ts`). Checked in every layout/page, every server action,
  and again inside every service. The UI only hides controls; it never enforces access.
- **Clinic isolation:** every query filters by the signed-in user's `clinicId`. Records from another clinic return "not found".
- **Medical privacy:** Clinic Panel queries use an explicit non-medical `select` (`PATIENT_BASIC_SELECT`). Diagnosis, notes and
  prescriptions are never loaded for admin or receptionist. A test asserts this.
- **Double booking:** checked in a transaction, and guaranteed by a unique `slotKey` column (doctor + start time) that is cleared on cancel.
- **Audit log:** logins, patient changes, bookings, check-ins, queue changes, settings and staff changes.

## Notes

- Times are stored in UTC and shown in IST (`Asia/Kolkata`, fixed +05:30).
- Money is stored in paise (integers).
- WhatsApp is **not** connected. Booking, reschedule and cancel create `Notification` rows (`PENDING` with consent, `SKIPPED` without)
  ready for a Phase 2 sender.
- Next.js Cache Components is turned off: every screen is per-user and session-gated, so pages render per request.
- SQLite is fine for a single-clinic pilot. For multi-clinic production, switch the Prisma datasource to PostgreSQL.

See [PROJECT_STATUS.md](./PROJECT_STATUS.md) for what is done and what is next.
