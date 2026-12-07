# Putting the dashboard online with GitHub Pages

The website is plain files (HTML, CSS, JavaScript): no build step, nothing to install. GitHub Pages
hosts it for free. About 10 minutes.

Before you start: do steps 1–5 of `SUPABASE_SETUP_GUIDE.md` so `scripts/config.js` has your project
URL and anon key. (Without them the site still works, in **sample mode** with made-up numbers and a
banner saying so.)

## What goes on GitHub

Everything in this folder **except** the `tests/node_modules` folder (the `.gitignore` already skips
it). There are **no secrets** in these files: the anon key in `config.js` is designed to be public,
and it can't read any data without an admin sign-in. Before every upload, check once:

- `scripts/config.js` has only `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `REFRESH_SECONDS`.
- No file contains `service_role`, your ingest key, or a database password.

## Option A: in the browser (no Git needed)

1. Go to [github.com/new](https://github.com/new). Name: `spin-a-saber-analytics`.
   Visibility: **Public** (Pages on private repos needs a paid plan; the code has nothing secret,
   and the data stays behind your sign-in). Leave everything else. **Create repository**.
2. On the new page click **uploading an existing file**.
3. Drag in everything from this folder **except** `tests/node_modules`. Keep the folder structure
   (drag the folders themselves, not their contents). **Commit changes**.
4. **Settings** → **Pages**. Source: **Deploy from a branch**. Branch: `main`, folder `/ (root)`. **Save**.
5. Wait a minute, refresh. The address appears at the top, like
   `https://csylord.github.io/spin-a-saber-analytics/`.

## Option B: with Git

```bash
cd SpinASaber_Analytics
git init
git add .
git commit -m "Spin a Saber analytics dashboard"
git branch -M main
git remote add origin https://github.com/<you>/spin-a-saber-analytics.git
git push -u origin main
```

Then step 4 above.

## After it's online

1. Supabase → **Authentication** → **URL Configuration** → **Site URL**: paste the Pages address.
2. Open the address, sign in with the account you made in Supabase.
3. You should land on **Overview**. "No access" means the account isn't in the `admins` table
   (Supabase guide, step 4).

## Updating the site

Change the files, then upload them again (Option A: **Add file** → **Upload files**, same names
overwrite) or `git add . && git commit -m "..." && git push`. Pages updates within a minute or two.
Hard-refresh the page (Ctrl+F5) if you still see the old version.

## Search engines

The page has `noindex` so it won't appear in Google. The address isn't secret, but without an admin
sign-in it shows nothing.

## Trying it locally first

```bash
cd SpinASaber_Analytics
python -m http.server 8000
```

Open <http://localhost:8000>. Add `?demo` to the address to see sample mode even with Supabase set up.
(Opening `index.html` by double-clicking won't work: browsers block modules from `file://`.)
