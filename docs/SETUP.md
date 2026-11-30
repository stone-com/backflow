# Setup

## 1. Run it on your computer (local Supabase)

Needs: Node.js 20+, Docker Desktop (running).

```bash
npm install
npx supabase start          # first run downloads Docker images (several minutes)
cp .env.example .env.local  # then paste the "API_URL" and "ANON_KEY" values that `supabase start` printed
npm run dev                 # http://localhost:5173
```

`supabase start` applies every migration in `supabase/migrations/` and loads `supabase/seed.sql`, which creates two dev logins:

| Email | Password | Role |
| --- | --- | --- |
| owner@lbf.local | password123 | Owner |
| tester@lbf.local | password123 | Tester |

Useful commands:

```bash
npx supabase db reset        # wipe the local database and re-run migrations + seed
npx supabase status          # show URLs and keys again
npx supabase stop
npm test                     # unit tests
npm run db:test              # database/RLS tests on a plain Postgres (set PGHOST/PGPORT/PGUSER)
```

Local Supabase Studio (a database browser) is at http://127.0.0.1:54323 while the stack is running.
Emails sent locally (invites, magic links) show up in Mailpit at http://127.0.0.1:54324.

## 2. Hosted Supabase project (when you're ready for real use)

1. Create a project at https://supabase.com (free tier is fine while testing; move to Pro before real customer data, for daily backups).
2. Link and push the schema:
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   npx supabase functions deploy invite-user
   npx supabase functions deploy geocode-sites   # free US Census geocoder by default; set GEOCODER=google + GOOGLE_MAPS_API_KEY to use Google
   ```
3. In the dashboard: **Authentication → Providers → Email**: turn **off** "Allow new users to sign up". People only get in by invite.
4. **Authentication → URL Configuration**: set Site URL to where the app is hosted (and add `http://localhost:5173` as a redirect URL for development).
5. **Authentication → Users → Add user**: create the owner's login (email + password).
6. **SQL Editor**, run once:
   ```sql
   select app.bootstrap_organization('Lacey Backflow & Irrigation', 'owner-email@example.com', 'Owner Name');
   ```
   This creates the company, makes that login the owner, and adds the starter purveyor list (all in test mode).
7. Put the project's URL and **anon** key in `.env.local` (or in your hosting provider's environment variables). Never put the service role key in the frontend.
8. For invite emails from a real domain, set up custom SMTP (e.g. Resend) under **Project Settings → Auth → SMTP**. The built-in sender is rate-limited and meant for testing.
9. **Report emails to water systems** (M-E):
   1. Create a Resend account (https://resend.com), add and verify the company's sending domain, create an API key.
   2. Set the secrets and deploy the function:
      ```bash
      npx supabase secrets set RESEND_API_KEY=re_xxx EMAIL_FROM="Lacey Backflow <reports@yourdomain.com>"
      npx supabase functions deploy send-submission
      ```
      Without `RESEND_API_KEY` the function sends nothing and only logs the email.
   3. Every purveyor starts in **test mode**: reports are emailed to the owner (Settings → Company → owner notification email,
      or the owner's login email). Approve one test, check the email, then switch that purveyor live in **Settings → Purveyors**.
10. **Daily Auto jobs**: enable **pg_cron** under **Database → Extensions** (before `db push` if you can). If the migrations already ran,
    run this once in the SQL Editor: `select cron.schedule('lbf-daily-auto-renew', '15 13 * * *', 'select app.daily_auto_renew()');`
    (5:15 AM Pacific in winter, 6:15 AM in summer).

## 3. Hosting the app

Any static host works (Vercel, Netlify, Cloudflare Pages): build command `npm run build`, output folder `dist`,
and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as environment variables. Configure the host to serve
`index.html` for unknown paths (single-page app).

## 4. Quick demo on GitHub Pages

To click around the app without running anything locally:

1. Create a **new, separate** Supabase project for the demo (free tier). Don't use it for real customer data.
2. In that project's **SQL Editor**, paste and run the output of `scripts/demo-setup-sql.sh` (all migrations plus demo data,
   in one transaction). It creates `owner@lbf.local` and `tester@lbf.local`, password `password123`.
3. In GitHub: **Settings → Pages → Source: GitHub Actions**. Then **Settings → Secrets and variables → Actions → Variables**:
   add `SUPABASE_URL` and `SUPABASE_ANON_KEY` from the demo project's **Project Settings → API** (the anon/public key only).
4. Run the "Deploy to GitHub Pages" workflow (Actions tab), or push to `main`. The app is at `https://<owner>.github.io/backflow/`.
5. In the demo project: **Authentication → URL Configuration**, add that address as the Site URL.

Email sending, geocoding and invites need the Edge Functions, which the demo doesn't deploy; the rest works.
