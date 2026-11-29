# ReCare: 5-minute office demo

What stakeholders should leave with: **one patient visit, from a WhatsApp booking to a paid bill, with the patient getting
everything on WhatsApp**, and medical data staying private to the doctor.

## Before the meeting (2 minutes)

```bash
npm run demo:reset        # fresh data for today
npm run build && npm start   # or: npm run dev
```

Open three browser windows side by side (use one normal and two private windows so the logins don't clash):

| Window | URL | Sign in as |
|---|---|---|
| 1. Patient phone | http://localhost:3000/demo/whatsapp | no login: pick **Asha Pawar** |
| 2. Reception | http://localhost:3000/login | `reception@sanjeevani.test` / `Clinic@123` |
| 3. Doctor | http://localhost:3000/login | `dr.arjun@sanjeevani.test` / `Clinic@123` |

Asha has no appointments yet, so the story starts clean. Dr. Arjun is the doctor to book with. If his hours for today are over,
book him for tomorrow and use the queue step with one of today's seeded patients instead.

## The script

**0:00 – Patient books on WhatsApp** (window 1)
Tap **Book appointment** → **Dr. Arjun Deshpande** → a date → a time → **Visit the clinic** → **Confirm booking**.
Point out: buttons, ticks (sent / delivered / read), "Booked!" reply. No app download, no AI: a fixed menu.

**0:45 – Reception sees it** (window 2)
**Appointments**: Asha is there with source WhatsApp. Open **Queue** → **Arriving today** → **Check in**. She gets a token.

**1:30 – Doctor calls the patient** (window 3)
Within 10 seconds the doctor's **Live queue** shows Asha waiting. Click **Call next patient**.
In the consultation: enter BP, temperature, a diagnosis, tap **7d** for follow-up. Add one medicine, **Issue prescription**,
then **Complete consultation**. Click **Download PDF** to show the prescription.

**2:45 – Patient receives the prescription** (window 1)
The chat shows "has issued your prescription" with a PDF and the thank-you message with **Rate your visit**.

**3:15 – Reception bills and takes payment** (window 2)
**Billing** → **Ready to bill** → **Bill** → add a line item or discount → **Create invoice** → **Record payment** (UPI).
Window 1 shows the bill and "We received …". The **Dashboard** now shows the visit and the collection.

**4:00 – Privacy and inbox** (window 2)
**WhatsApp inbox** → **With doctor**: a patient's medical question shows as 🔒 "Medical message", reception cannot read it.
(In window 3, **Patient questions** shows the full question to Dr. Arjun only.)

**4:30 – Reminders and plans** (sign in as `admin@sanjeevani.test`)
**Notifications** → **Run reminders now** sends appointment, follow-up and medicine reminders once (run it twice: 0 new).
**Settings › Plan**: click Basic / Pro / Pro Max to show what each includes; WhatsApp is in all three.
Also show the public landing page: https://divyanshujain7588.github.io/recare/

## Extra talking points (if asked)

- Type **STOP** in the patient chat: the clinic can no longer message her; **START** re-subscribes.
- Type "I have chest pain": the bot replies with the 112 emergency message and never gives medical advice.
- Reports (admin): revenue, payment methods, no-show rate, bookings by source, feedback, audit log.
- Doctors manage their own hours, breaks and leave; reception's calendar follows them.

## If something goes wrong

- Data looks stale or a time slot is in the past → `npm run demo:reset`.
- A window shows the wrong user → it shares cookies with another window; use a private window.
- The simulator says "not found" → `DEMO_MODE=true` must be in `.env`.
