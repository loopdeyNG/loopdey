# Put Loopdey on Vercel

The site is now ready for Vercel. It saves users, items, orders and photos in a **Postgres database**, not in a file, so nothing is lost when Vercel starts a fresh copy.

You need two things in Vercel:
1. a **project** with the site's files, and
2. a **Postgres database** connected to it.

Everything below happens on vercel.com, in your own account. I cannot log in for you.

---

## Step 1 — Add a Postgres database

1. In Vercel, open your project (make the project first with Step 2 if you do not have it).
2. Go to the **Storage** tab, then **Create Database**.
3. Choose **Postgres** (it is Neon, sold through Vercel). Pick the free plan and the region closest to Nigeria, for example Frankfurt or London.
4. Create it and press **Connect Project**. Choose your Loopdey project.
5. Vercel now adds the connection values to the project. You do not need to copy them by hand.

## Step 2 — Put the files in a project

The files are in `loopdey-vercel.zip` in this chat. Pick one way:

**Way A — GitHub (easy, no tools to install)**
1. Make a free account on github.com, then make a new **empty** repository called `loopdey`.
2. On the repository page press **Add file → Upload files**.
3. Unzip `loopdey-vercel.zip` on your computer, then drag the **contents** (not the zip) into the upload box. Press **Commit changes**.
4. In Vercel press **Add New → Project**, choose that repository, and press **Deploy**.

**Way B — Vercel command line**
Install Node.js on your computer, then in the unzipped folder run `npx vercel` and follow the questions.

Do **not** upload your `data` folder. The site starts with fresh demo data and an empty feed when the database is empty.

## Step 3 — Add two settings

In Vercel, open the project, then **Settings → Environment Variables**. Add these:

| Name | Value |
| --- | --- |
| `LOOPDEY_SECRET` | A long random text you make up, 30 or more letters and numbers. It signs the login cookies. |
| `PUBLIC_URL` | Your address, for example `https://loopdey.ng` (no slash at the end). Add it after Step 4 if you do not have it yet. |

`DATABASE_URL` comes from Step 1 by itself. Do not create it by hand.

Then, in **Deployments**, open the last deployment and press **Redeploy**, so the new settings are used.

## Step 4 — Connect your domain

1. Open the project, then **Settings → Domains**.
2. Type your domain and press **Add**. Add `www.yourdomain.com` too if you want it.
3. Vercel shows the DNS records to add. Put them in the DNS screen of the company where you bought the domain:
   - an **A record** for `@` with the IP Vercel shows, or
   - a **CNAME** for `www` with the address Vercel shows.
4. Wait. It can take minutes and up to 24 hours. Vercel turns a green **Valid Configuration** when the DNS is right.
5. HTTPS is automatic. Do nothing.

Then set `PUBLIC_URL` to your new address and redeploy.

## Step 5 — Test it

1. Open your address. The home page must load, with items in the feed.
2. Sign up as a new user.
3. Donate an item and add a photo. The photo must show on the card.
4. Log in as admin at `/admin` with `admin@loopdey.ng` / `Loopdey123`. The new item and user must be there.
5. Change the admin password, or remove the demo accounts, before you tell people about the site.

Payments: the site is still on demo payment. To take real money, add `PAYSTACK_SECRET_KEY` in **Settings → Environment Variables** with your `sk_test_...` key first, redeploy, and test one claim. Then swap in your `sk_live_...` key.

---

## What changed in the code

- `store.js` (new): saves the state and the photos. It uses a normal file on your own computer, and Postgres on Vercel (when `DATABASE_URL` is set).
- `api/index.js` (new): the entry point Vercel calls.
- `vercel.json` (new): sends every address to the app and packs the `files/` folder with it.
- `package.json` (new): the one outside package the site needs, `pg`, which talks to Postgres.
- `server.js`: reads the state at the start of each request and saves with `await`. It still runs with `node server.js` on your computer.

## Limits to know

- Vercel gives each request up to 30 seconds and a request body up to 4.5 MB. The site already shrinks photos in the browser, so a normal phone photo fits. A very large photo is refused.
- Photos are kept in the database. That is fine for a demo and for a small start. With thousands of photos, move them to Vercel Blob.
- Two people can still start a payment for the same item at the same moment. Only the first one to finish gets the item. This was true before, and it is still true.
