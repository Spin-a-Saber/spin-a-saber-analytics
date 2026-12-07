# Supabase setup guide

About 20 minutes. You need a free Supabase account and, for step 6, Node.js (for the Supabase CLI).
Nothing here needs a credit card.

You'll handle three secret values. **Never paste them into a chat, a GitHub file, the website's
code or any Roblox script:**

| Secret | Where it lives | Who may see it |
|---|---|---|
| Database password | your password manager | you |
| `service_role` key | Supabase only (the Edge Function gets it automatically) | nobody else |
| Ingest key | Supabase Edge Function secret **and** Roblox Secret `sas_ingest_key` | the game server and the function |

The **anon / publishable key** and the **project URL** are *not* secret: they go in the website.
They can't read anything, because every table is locked and every dashboard function checks that
you're an admin.

## 1. Create the project

1. Go to [supabase.com](https://supabase.com) → **Start your project** → sign in with GitHub.
2. **New project**. Name: `spin-a-saber-analytics`. Pick the region closest to you (e.g. London).
3. Generate a strong database password and save it in your password manager. You won't need it for
   this guide.
4. Wait about 2 minutes for it to finish setting up.

## 2. Create the database

1. Left menu → **SQL Editor** → **New query**.
2. Open `supabase/migrations/001_init.sql` from this folder, copy all of it, paste it in, press **Run**.
   Then do the same with `supabase/migrations/002_games.sql` (it adds a game to every row, for
   Outer Rim Development's later games).
3. You should see "Success. No rows returned". It's safe to run again later.

## 3. Turn off public sign-ups

Left menu → **Authentication** → **Sign In / Providers** (may be called **Providers** or **Settings**):

- **Email**: on.
- **Allow new users to sign up**: **off**. Nobody can then create an account from the website.

## 4. Create your account and make it an admin

1. **Authentication** → **Users** → **Add user** → **Create new user**. Enter your email and a strong
   password, tick **Auto Confirm User**, then **Create user**.
2. **SQL Editor** → **New query**, then run this with your email in it:

   ```sql
   insert into public.admins (user_id, email)
   select id, email from auth.users where email = 'YOUR-EMAIL-HERE';
   ```

   It should say "1 row". Only accounts in this table can see the dashboard. To remove someone:
   `delete from public.admins where email = '...';`

## 5. Copy the two public values into the website

**Project Settings** → **API** (or **Data API**):

- **Project URL**: like `https://abcdefghijkl.supabase.co`
- **anon public** key (or **Publishable key**): a long string starting `eyJ` or `sb_publishable_`

Put them in `scripts/config.js`:

```js
export const SUPABASE_URL = "https://abcdefghijkl.supabase.co";
export const SUPABASE_ANON_KEY = "eyJ...";
```

**Never** use the `service_role` / secret key here.

Then **Authentication** → **URL Configuration** → **Site URL**: your GitHub Pages address (see the
deployment guide), e.g. `https://csylord.github.io/spin-a-saber-analytics/`.

## 6. Deploy the ingestion function

In a terminal, in this folder (the one with the `supabase` folder in it):

```bash
npx supabase login
npx supabase link --project-ref abcdefghijkl        # the part before .supabase.co
npx supabase functions deploy ingest --no-verify-jwt
```

`--no-verify-jwt` is required: Roblox servers can't sign in to Supabase, so the function checks
its own key instead.

## 7. Make the ingest key

Make a long random key **on your own computer** (it never needs to be typed by hand again):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Then store it in Supabase **without putting it in any file**:

```bash
npx supabase secrets set INGEST_KEY=<paste the key here>
```

(or Dashboard → **Edge Functions** → **Secrets** → add `INGEST_KEY`.)

Clear your terminal history afterwards if you pasted it on the command line.

## 8. Give the key to Roblox

1. [create.roblox.com](https://create.roblox.com) → **Spin a Saber** → **Secrets** (under Configure)
   → **Create Secret**. Name: `sas_ingest_key`. Secret: the key. Domain: `*.supabase.co`.
2. For Studio tests: in Studio, **Game Settings** → **Security** → **Secrets** (Local Secrets) with the
   same name and domain. Studio events are kept apart from live ones (the dashboard's **Studio
   tests** switch).
3. In Studio, open `ServerScriptService.Services.AnalyticsCollector` and set:

   ```lua
   Collector.URL = "https://abcdefghijkl.supabase.co/functions/v1/ingest"
   ```

   The URL isn't secret; the key is added by Roblox from the Secret.
4. **Game Settings** → **Security** → **Allow HTTP Requests**: on (it already is for the Discord report).

## 9. Test it

Without the key you should be refused:

```bash
curl -i -X POST "https://abcdefghijkl.supabase.co/functions/v1/ingest?key=wrong" -d '{}'
# -> 401 {"error":"unauthorised"}
```

Then press **Play** in Studio, wait a minute, open the website, sign in, and switch to **Studio
tests**. You should see your join, the server under **Servers**, and the game config under **Sabers**.
If not, check Studio's Output for `[AnalyticsCollector]` lines.

## Keeping the database small

Free projects have 500 MB. Each event is roughly 300–500 bytes, so about a million events. To delete
events older than 90 days, run in the SQL Editor (the typed tables are cleaned with them):

```sql
select public.purge_old_events(90);
```

To run it daily: **Integrations** → **Cron** → enable → new job, schedule `0 4 * * *`, SQL
`select public.purge_old_events(90);`. Only do this once you're happy with how much history you keep.

## Rotating the ingest key

Make a new key (step 7), set it in Supabase **and** the Roblox Secret, then restart live servers
(**Shut down all servers** on the Creator Dashboard). Batches sent between the two changes are refused
(401) and dropped, so change both within a minute or two.

## Already set up before the Outer Rim redesign?

Two steps, in this order:

1. **SQL Editor** → **New query** → paste all of `supabase/migrations/002_games.sql` → **Run**. Your
   existing data is kept and marked as Spin a Saber.
2. Redeploy the function so it accepts the game id: `npx supabase functions deploy ingest --no-verify-jwt`.

Then upload the new website files. Your `scripts/config.js` doesn't change.

