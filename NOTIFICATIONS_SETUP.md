# Setting up real prayer-time notifications

This turns NurDaily from a static site into a static site + two tiny
server functions. Your existing GitHub → Vercel setup stays the same;
you're just adding a Supabase project and a few files.

## What you're adding to the repo

```
/api/subscribe.js                  (new)
/api/send-prayer-notifications.js  (new)
package.json                       (new)
supabase_schema.sql                (not deployed — just run its contents once in Supabase)
```
Everything else (index.html, manifest.json, sw.js, icons) — just replace
with the new versions.

## Step 1 — Create a Supabase project
1. supabase.com → New project (free tier is fine).
2. Once it's created, go to **Project Settings → API**. Copy:
   - **Project URL**
   - **service_role key** (NOT the `anon` key — the service_role one, it's secret)
3. Go to **SQL Editor → New query**, paste the entire contents of
   `supabase_schema.sql`, but first edit the two placeholders near the
   bottom of that file:
   - `YOUR-PROJECT` → your Vercel domain (you'll have this after Step 3)
   - `YOUR-SECRET` → make up any random string, e.g. a long password
   
   (You can run this now with placeholder-looking values and come back
   to fix them after deploying, using `select cron.unschedule('nurdaily-prayer-notifications');`
   then re-running just that last `select cron.schedule(...)` block with
   the real values.)
4. Click Run.

## Step 2 — Generate a VAPID key pair
This is what lets your server prove to browsers it's allowed to push to them.
On your own computer (needs Node.js installed):
```
npx web-push generate-vapid-keys
```
It prints a **Public Key** and a **Private Key**. Save both.

## Step 3 — Add the new files to your repo and deploy
1. Add `/api/subscribe.js`, `/api/send-prayer-notifications.js`, and
   `package.json` to your repo (the `/api` folder must be at the repo
   root, same level as `index.html`).
2. Replace `index.html` and `sw.js` with the updated versions.
3. Push. Vercel will redeploy automatically (it'll notice `package.json`
   and run `npm install` for you — no action needed there).

## Step 4 — Set environment variables in Vercel
Vercel → your project → **Settings → Environment Variables**, add:

| Name | Value |
|---|---|
| `SUPABASE_URL` | from Step 1 |
| `SUPABASE_SERVICE_ROLE_KEY` | from Step 1 |
| `VAPID_PUBLIC_KEY` | from Step 2 |
| `VAPID_PRIVATE_KEY` | from Step 2 |
| `VAPID_SUBJECT` | `mailto:you@example.com` (any email/URL) |
| `CRON_SECRET` | the same random string you put in `supabase_schema.sql` |

Redeploy after adding these (Vercel → Deployments → ⋯ → Redeploy).

## Step 5 — Put the public key in the app
Open `index.html`, search for `VAPID_PUBLIC_KEY = ''`, and paste your
public key from Step 2 between the quotes. This one is meant to be
public — it's safe to ship in the HTML. The *private* key must only
ever live in Vercel's environment variables, never in a file you commit.

## Step 6 — Fix the Supabase cron URL
Now that you know your real Vercel domain, go back to Supabase → SQL
Editor and run:
```sql
select cron.unschedule('nurdaily-prayer-notifications');
```
then re-run the `select cron.schedule(...)` block from `supabase_schema.sql`
with your actual Vercel domain and the same `CRON_SECRET` value.

## Step 7 — Test it
1. Open your deployed site → Profile → turn on **Daily Reminders**.
   Your browser will ask for notification permission — allow it.
2. In Supabase → Table Editor → `push_subscriptions`, you should see a
   new row appear.
3. To confirm the cron job is actually running: SQL Editor →
   `select * from cron.job_run_details order by start_time desc limit 10;`
4. The easiest real test: temporarily set one prayer's fine-tune offset
   (Profile → Prayer Time Adjustments) so it lands on the current minute,
   save, and wait up to ~60 seconds.

## Notes / honest limitations
- Free Supabase projects pause after a week with no traffic. A
  once-a-minute cron job should count as traffic and keep it alive, but
  if notifications ever stop, check the Supabase dashboard for a
  "paused" banner and just click resume.
- Only works over HTTPS (your Vercel domain), never on a local file.
- iOS requires the site to be **added to the Home Screen** first —
  Safari does not deliver push notifications to a page in a normal
  browser tab, only to an installed PWA.
