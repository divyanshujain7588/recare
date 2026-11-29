# Deploying ReCare on Google Cloud

Status: **prepared, not deployed.** Creating these resources costs money, so each step needs a yes from Ayush first
(HouseofTech rule: "Ask Ayush before adding any outside paid service"). Nothing here has been run.

The landing page is already live for free on GitHub Pages: https://divyanshujain7588.github.io/recare/
(`npm run site:publish` updates it). The app below needs a server and a database.

## Target (follows the HouseofTech SOP)

| Need | Use | Name (prefix every resource with the app name) |
|---|---|---|
| Project / account | `colorjoy-app`, your own `@houseoftech.ai` login | |
| Region | `asia-south1` (Mumbai) | |
| Web app | Cloud Run, CPU only during requests, min instances 0 | `recare-web` |
| Database | Cloud SQL for PostgreSQL. ReCare's data is relational (appointments ↔ invoices ↔ payments, unique slot constraints), so Firestore is not a fit. **The SOP says ask before using Cloud SQL.** | `recare-db` |
| Keys and passwords | Secret Manager, attached with `--set-secrets` | `RECARE_*` |
| Scheduled reminders | Cloud Scheduler → `POST /api/cron/reminders` | `recare-reminders` |
| Logs | Cloud Logging / Monitoring | |

Not used: OTP SMS, Razorpay, GST invoices, Play Store, Meta SDK (mobile-app items; out of scope for the web app).

## 0. Check the account (always)

```bash
gcloud auth login <you>@houseoftech.ai
gcloud config set project colorjoy-app
gcloud config list          # core/account must be @houseoftech.ai, project colorjoy-app
```

## 1. Switch the database to PostgreSQL

The repository runs on SQLite for local demos. Cloud Run's disk is temporary, so production needs Postgres:

1. In `prisma/schema.prisma` change `provider = "sqlite"` to `provider = "postgresql"`.
2. SQLite migrations do not apply to Postgres. Create one fresh baseline:
   ```bash
   mkdir -p prisma/migrations-pg/0_init
   npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations-pg/0_init/migration.sql
   ```
   then replace `prisma/migrations` with it (keep the SQLite folder on a branch if local SQLite demos are still needed).
3. Run the unit tests against a local Postgres before deploying.

## 2. Create resources (after approval)

```bash
# Database (smallest tier; enable deletion protection)
gcloud sql instances create recare-db --database-version=POSTGRES_16 --region=asia-south1 \
  --tier=db-f1-micro --deletion-protection
gcloud sql databases create recare --instance=recare-db
gcloud sql users create recare --instance=recare-db --password="<generated>"

# Secrets (never in code, git or chat)
printf '%s' "postgresql://recare:<password>@localhost/recare?host=/cloudsql/colorjoy-app:asia-south1:recare-db" \
  | gcloud secrets create RECARE_DATABASE_URL --data-file=-
openssl rand -hex 32 | gcloud secrets create RECARE_AUTH_SECRET --data-file=-
openssl rand -hex 32 | gcloud secrets create RECARE_CRON_SECRET --data-file=-
# Only if Google sign-in is used (see step 4):
printf '%s' "<client secret>" | gcloud secrets create RECARE_GOOGLE_CLIENT_SECRET --data-file=-
```

## 3. Deploy the app

Cloud Run builds the Next.js app from source with Google buildpacks (no Dockerfile needed):

```bash
gcloud run deploy recare-web --source . --region=asia-south1 --allow-unauthenticated \
  --min-instances=0 --cpu-throttling --memory=512Mi \
  --add-cloudsql-instances=colorjoy-app:asia-south1:recare-db \
  --set-env-vars=NODE_ENV=production,DEMO_MODE=false,WHATSAPP_PROVIDER=mock,APP_URL=https://<domain>,GOOGLE_CLIENT_ID=<id>,GOOGLE_ALLOWED_DOMAIN= \
  --set-secrets=DATABASE_URL=RECARE_DATABASE_URL:latest,AUTH_SECRET=RECARE_AUTH_SECRET:latest,CRON_SECRET=RECARE_CRON_SECRET:latest,GOOGLE_CLIENT_SECRET=RECARE_GOOGLE_CLIENT_SECRET:latest
```

Apply migrations once per release (from Cloud Shell or a Cloud Run job with the same secrets): `npx prisma migrate deploy`.
For a **demo** deployment instead, set `DEMO_MODE=true` and run `npm run db:seed` once; never seed a real clinic.

The domain will be decided later; map it with `gcloud run domain-mappings create` (or a load balancer) and update `APP_URL`.

## 4. Google sign-in

1. Console › APIs & Services › OAuth consent screen (in `colorjoy-app`): app name ReCare, support email support@houseoftech.ai.
2. Credentials › Create OAuth client ID › Web application.
   Authorized redirect URI: `https://<domain>/api/auth/google/callback` (and `http://localhost:3000/api/auth/google/callback` for local testing).
3. Put the client ID in `GOOGLE_CLIENT_ID` and the secret in Secret Manager (`RECARE_GOOGLE_CLIENT_SECRET`).

Google only proves the email. The person must already be an active staff member (added in Settings › Staff); there is no self sign-up.
Set `GOOGLE_ALLOWED_DOMAIN` to restrict sign-in to one Workspace domain if needed.

## 5. Scheduled reminders

```bash
gcloud scheduler jobs create http recare-reminders --location=asia-south1 \
  --schedule="*/15 * * * *" --time-zone="Asia/Kolkata" \
  --uri="https://<domain>/api/cron/reminders" --http-method=POST \
  --headers="Authorization=Bearer <value of RECARE_CRON_SECRET>"
```

Every reminder has a dedupe key, so running every 15 minutes never sends duplicates.

## 6. Real WhatsApp (later)

Only the mock provider is implemented. To go live: get WhatsApp Business API approval and approved templates (see `src/server/notifications/templates.ts`),
implement `MetaCloudApiProvider.send` in `src/server/notifications/provider.ts`, store the token in Secret Manager, add a webhook route for
delivery receipts and inbound messages (feeding `handleInbound`), then set `WHATSAPP_PROVIDER=meta-cloud-api`.

## Checklist after deploy

- [ ] `gcloud run services describe recare-web` shows min instances 0 and CPU throttling on
- [ ] `/login` loads; demo hints are hidden (`DEMO_MODE=false`)
- [ ] `/demo/whatsapp` returns 404
- [ ] Google sign-in works for a staff email and is refused for an unknown email
- [ ] Cloud Scheduler job succeeds (200) and logs show reminder counts
- [ ] Database has deletion protection; backups enabled
