# ReCare

Clinic management with WhatsApp built in, by HouseofTech Innovation.
ReCare connects the **reception desk**, the **doctors** and the **patients**. Patients never install an app: they book on WhatsApp,
and after the visit they get a thank-you, their digital prescription and their bill there.

- Landing page (live): https://divyanshujain7588.github.io/recare/
- Feature demo in the browser (live, fictional data, no server): https://divyanshujain7588.github.io/recare/demo/
  (`site/demo/index.html`: a static copy of the main flows for showing features; the real app is the Next.js code in this repo)
- Product plan: https://divyanshujain7588.github.io/clinic-management-product-plan/
- 5-minute office demo: [DEMO_GUIDE.md](./DEMO_GUIDE.md) · Status: [PROJECT_STATUS.md](./PROJECT_STATUS.md) · Hosting: [DEPLOYMENT_GCP.md](./DEPLOYMENT_GCP.md)

## Quick start

Requirements: Node.js 20.9+ and npm.

```bash
npm install
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
npm run setup               # migrations + office demo data
npm run dev                 # http://localhost:3000
```

Reset the demo data at any time (dates are relative to today):

```bash
npm run demo:reset
```

> npm 11 blocks package install scripts unless approved. Approvals for Prisma and esbuild are saved in `package.json` (`allowScripts`).

### Demo logins

All demo users share the password **`Clinic@123`**. Everything in the demo is fictional.

| Role | Email |
|---|---|
| Clinic Admin | `admin@sanjeevani.test` |
| Receptionist | `reception@sanjeevani.test` (second: `reception2@sanjeevani.test`) |
| Doctor (General Physician) | `dr.arjun@sanjeevani.test` |
| Doctor (Pediatrician, has a leave day) | `dr.kavya@sanjeevani.test` |
| Doctor (Dermatologist) | `dr.rohan@sanjeevani.test` |
| Patient | No login: open **http://localhost:3000/demo/whatsapp** and pick a patient (demo mode only) |

Use separate browser windows (or a private window) for reception, doctor and the patient simulator, since each keeps its own session.
Google sign-in appears on the login page once `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` are set (see DEPLOYMENT_GCP.md).

## Features

Built for **small clinics**. Three things come first:
1. **Easy patient register:** a register-book style list that replaces the Excel sheet. Add a patient in one line
   (name, mobile, age, M/F/O, Enter). Each row shows last visit, next follow-up and any bill due, with **Book** and **Collect** buttons.
   **Voice registration:** tap **Speak to register** and say it all at once, in English or Hindi, e.g. *"Ramesh Kumar, 45 years,
   male, mobile 98765 43210, save"*. The fields fill in, and "save" registers the patient. It uses the browser's own speech
   recognition (Chrome / Edge, no paid API; Chrome sends the audio to Google's speech service), needs https or localhost, and the parser
   is plain keyword rules (`src/lib/voice-patient.ts`). After saving: **Check in now** or **Book** in one tap; a number already in use
   shows who has it (family members can share one).
   **Smart voice (optional, Gemini):** the words are also recorded, and Gemini listens to the recording itself
   (`src/server/ai/gemini-patient.ts`, model `GEMINI_VOICE_MODEL`, default `gemini-flash-lite-latest`, ~2 s), so Indian names,
   Hinglish and numbers are understood even when the browser's text is wrong. It fills every register field and lists the fields it
   **guessed**: those turn orange with "filled X (heard Y), please edit if wrong", and a guessed form is never saved automatically.
   Works in browsers without speech-to-text too (Firefox, iPhone Safari) by recording only. Off until a Clinic Admin switches on
   "Smart voice registration" in Extra features, because the recording is sent to Google AI. Tap "Speak to register" asks the browser
   for microphone permission first. In end-to-end tests the app talks to a fake Gemini (`e2e/gemini-mock.ts`, `GEMINI_API_BASE`).
2. **Bill made on the spot:** when the doctor completes the visit, the bill (doctor's fee) is created automatically and sent on WhatsApp.
   Reception only taps **Collect ₹…** on the dashboard or register.
3. **Follow-up messages on WhatsApp:** a thank-you right after the visit, and a reminder **2 days before** the follow-up date.

The dashboard is kept light (today's patients, waiting, bills to collect, follow-ups) and every screen works on a phone.
Anything beyond that is an **extra feature, off by default**, that a Clinic Admin can switch on in **Settings › Clinic profile › Extra features**
(only the extras the plan includes can be switched on).

**Every plan (Basic = the MVP)**
- Patients: register (auto ID), search, edit, WhatsApp consent and STOP status
- Appointments: list and week calendar, doctor hours / breaks / leave respected, reschedule, cancel, no-show, double-booking blocked
- Queue: check-in with daily tokens, walk-ins, live sync with the doctor (polling)
- Doctor: dashboard with own revenue, live queue, consultation workspace (vitals, diagnosis, notes), medical history, availability editor
- Prescriptions: builder, preview, issue, PDF, version history; issued versions are immutable
- Billing: invoices with line items and discounts, cash / UPI / card payments, invoice PDF, admin-only payment reversal
- WhatsApp: menu bot (book, reschedule, cancel, my appointments / bills / prescriptions, talk to clinic), confirmations,
  appointment and medicine reminders, thank-you, prescription and bill delivery, clinic chat inbox, STOP / START, emergency 112 message
- Notification engine: provider interface with a mock WhatsApp provider, database queue with dedupe keys, consent checks
- Settings: clinic profile, staff (with plan doctor limit), roles and permissions, plan

Follow-ups (list + 2-day WhatsApp reminder) are in every plan. **Pro** makes these extras available: online consultations
(audio / video / chat with meeting links), clinical questions escalated to a doctor, reports and analytics, patient feedback.
**Pro Max** adds the audit log, notification controls, unlimited doctors and lab tests (coming soon). Plans are defined in
`src/lib/plans.ts`; a feature works only when the plan includes it **and** the clinic has switched it on (`Clinic.enabledFeatures`),
checked on the server. Prices are not decided yet.

## Architecture

```
Browser (Clinic Panel · Doctor Panel · WhatsApp simulator)
   │  React Server Components + server actions (Next.js 16)
   ▼
src/server/actions     auth check → service → revalidate
src/server/services    business rules, permission + plan checks, clinic scoping, audit log, transactions
src/server/whatsapp    deterministic bot, simulator (demo mode)
src/server/notifications  templates · queue + dedupe · provider (Mock / Meta Cloud API stub)
src/server/pdf         prescription and invoice PDFs (pdf-lib)
   ▼
Prisma ORM → SQLite (local / demo) · PostgreSQL on Cloud SQL (production, see DEPLOYMENT_GCP.md)
```

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack), React 19, TypeScript strict |
| UI | Tailwind CSS v4, shadcn/ui (Radix), Lucide, Recharts |
| Data | Prisma 6, SQLite locally |
| Validation | Zod on every mutation |
| Auth | Email + password (scrypt, DB sessions, httpOnly cookie) and Sign in with Google (OAuth code + PKCE, staff accounts only) |
| Tests | Vitest (unit + integration on a separate SQLite file), Playwright (end-to-end) |

### Security and privacy

- Permissions (`src/lib/auth/permissions.ts`) and plans (`src/lib/plans.ts`) are checked on the server in pages, actions, route handlers and services.
- Every query is scoped to the user's clinic.
- Medical data is doctor-only. Reception and admin never receive diagnosis, notes, prescriptions or medical WhatsApp messages
  (they see a redacted placeholder). An escalated question is visible only to the doctor it was escalated to.
- Prescription PDFs: doctors only (403 for staff). Simulator documents open only from the patient's own chat (signed cookie).
- Issued prescriptions are never edited; corrections are new versions. One invoice per visit; payments cannot exceed the balance.
- WhatsApp messages go only to opted-in patients. STOP is honoured immediately; START re-subscribes.
- The bot never gives medical advice. Emergency words return the configured message (must mention 112).
- Audit log for logins, record changes, sensitive views, PDF downloads, payments, settings and plan changes.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `npm run build` / `npm start` | Develop, build, serve |
| `npm run lint` · `npm run typecheck` | ESLint · route types + `tsc --noEmit` |
| `npm test` | Vitest (uses `prisma/test.db`) |
| `npm run test:e2e` | Playwright against a production build on port 3200 with `prisma/e2e.db` (run `npm run build` first; first time: `npx playwright install chromium`) |
| `npm run demo:reset` | Apply migrations and reseed the office demo |
| `npm run notifications:run [-- --days 7]` | Run the reminder check once (what Cloud Scheduler calls in production) |
| `npm run site:build` · `npm run site:publish` | Regenerate the landing page plans · publish `site/` to GitHub Pages (`gh-pages` branch) |
| `npm run db:migrate` · `npm run db:studio` | Prisma migrate (dev) · Prisma Studio |

## Environment

See `.env.example`. Key settings: `DEMO_MODE` (enables the simulator and demo hints; must be `false` in real deployments),
`WHATSAPP_PROVIDER=mock`, `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_ALLOWED_DOMAIN`, `APP_URL`, `CRON_SECRET`, `AUTH_SECRET`.

## Known limitations

- **WhatsApp is simulated.** The mock provider stores messages in the database; nothing reaches real phones. A Meta Cloud API provider
  needs business verification, approved templates and a webhook (outline in DEPLOYMENT_GCP.md).
- **Not hosted yet.** Only the landing page is live. The app runs locally; GCP deployment is prepared but needs approval.
- SQLite is for local demos only; production needs PostgreSQL (one-time migration baseline, see DEPLOYMENT_GCP.md).
- Online consultations use manually supplied meeting links; ReCare does not host calls.
- No payment gateway, paywall or GST invoices for the subscription (deliberately out of scope for now). Plans are set by HouseofTech
  (in demo mode the admin can switch plans to show features).
- Lab tests are listed for Pro Max but not built yet.
- Times use a fixed IST offset. Panels sync by polling every 5–15 seconds.
- In development React logs a harmless hydration warning for the hidden input inside Radix `Switch` / `Checkbox`.
