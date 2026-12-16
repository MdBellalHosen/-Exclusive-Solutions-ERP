# Deploying a test copy (Vercel + Neon)

This guide puts a **test and demo** copy of the ERP online for free, with a link you can open from any computer or phone. It takes about 20 minutes.

> **Test use only.** Vercel's free Hobby plan is for non-commercial personal use; commercial use needs a paid Pro plan ([Vercel fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines)). Use this copy with sample data while the ERP is being built. Before Exclusive Solutions keeps its real books in it, move to Vercel Pro or to the company VPS with Docker, as planned in the PRD.

## What you need

- This GitHub repository
- A free [Neon](https://neon.tech) account (the PostgreSQL database)
- A free [Vercel](https://vercel.com) account, signed up with GitHub
- Node.js 22 on your computer, for the one-time setup in step 3

## 1. Create the database on Neon

1. Sign in at [console.neon.tech](https://console.neon.tech) and choose **New project**.
2. Name it `exclusive-erp` and choose the region **AWS Asia Pacific (Singapore)**, closest to Dhaka.
3. On the project dashboard, click **Connect**, turn **Connection pooling** off (the build runs database migrations, which need a direct connection) and click **Copy snippet**. It looks like:

   ```text
   postgresql://USER:PASSWORD@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require
   ```

   This is your `DATABASE_URL`. Treat it like a password: never commit it or post it in an issue.

## 2. Create the Vercel project

1. In Vercel, choose **Add New → Project** and import `-Exclusive-Solutions-ERP` from GitHub.
2. Keep the detected framework (Next.js) and the default build settings. `vercel.json` already sets the build command, which applies database migrations before each production build.
3. Under **Environment Variables**, add these. Paste each one in its **Value** box, not the **Key** box:

   | Name | Value |
   | --- | --- |
   | `DATABASE_URL` | The Neon connection string from step 1 |
   | `BETTER_AUTH_SECRET` | A long random secret. Make one on any computer with Node.js: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
   | `CRON_SECRET` | Another long random secret, made the same way. The nightly books check and recurring drafts use it. |
   | `CHECKPOINT_DISABLE` | `1`. Turns off Prisma's update check, which can stall the build. |

4. Click **Deploy**. The first production build creates the database tables. When it finishes, Vercel shows the live link, for example `https://exclusive-solutions-erp.vercel.app`.

You do not need to set `BETTER_AUTH_URL` on Vercel: the app reads the production domain from Vercel. Set it only if you add a custom domain such as `erp.exclusivesolutionsltd.com`.

## 3. Add the company, chart of accounts and first Admin

### The easy way: from Vercel's settings

Every production build creates the company, chart of accounts and tax rates if the database has none yet. To have it create the first Admin too:

1. In Vercel, open the project → **Settings → Environment Variables** and add, for **Production**:

   | Name | Value |
   | --- | --- |
   | `INITIAL_ADMIN_EMAIL` | The Admin's email, for example `admin@example.com` |
   | `INITIAL_ADMIN_PASSWORD` | A password of at least 10 characters |

2. Open **Deployments**, choose the latest one, **⋯ → Redeploy**. The build log shows `Bootstrap: Admin … created.`
3. Sign in with that email and password (step 4).

An existing user is never changed by this. If you forgot the password, also add `INITIAL_ADMIN_RESET` = `1`, redeploy once, sign in, then **delete `INITIAL_ADMIN_RESET`** so later deploys do not reset it again. Once you can sign in, you can delete `INITIAL_ADMIN_PASSWORD` as well.

### Or from your computer

Run this once from the project folder on your computer, pointing at the Neon database.

PowerShell (Windows):

```powershell
$env:DATABASE_URL = "postgresql://...your Neon string..."
npm install
npm run db:seed
npm run create-user -- --email you@example.com --name "Your Name" --role ADMIN
```

Bash (macOS or Linux):

```bash
export DATABASE_URL="postgresql://...your Neon string..."
npm install
npm run db:seed
npm run create-user -- --email you@example.com --name "Your Name" --role ADMIN
```

`create-user` prints a temporary password once. Keep it safe.

### A demo copy (optional)

To show the ERP without touching the real books, use a second Neon branch (for example `demo`) and a second Vercel project or preview pointing at it. On that branch only:

```bash
export DATABASE_URL="postgresql://...the demo branch string..."
npm run db:seed
npm run seed:demo -- --confirm
```

It prints the demo users and their password. Never run it on the real database: demo entries cannot be deleted.

## 4. Sign in

Open the live link, sign in with that email and password, and turn on two-factor authentication when asked. Then put the link in the **Live demo** line at the top of the README.

## How updates go live

- Every merge into `main` deploys a new production version automatically.
- Every pull request gets its own preview link, posted on the pull request by Vercel. Previews use the same database but **do not run migrations**, so a preview of a pull request that changes the database can show errors until it is merged.
- To roll back, open the project in Vercel, pick an earlier deployment and choose **Promote to Production**. Database migrations are not rolled back.

## If something goes wrong

| Symptom | Fix |
| --- | --- |
| Build fails at `prisma migrate deploy` | Check `DATABASE_URL` in Vercel's environment variables, then redeploy. |
| Build sits at "Prisma schema loaded from prisma/schema.prisma" for minutes | Add the environment variable `CHECKPOINT_DISABLE` = `1` (it turns off Prisma's update check), then redeploy. The live project has it. |
| Migrations fail or hang over the pooled connection | Use Neon's direct connection string (Connect → turn **Connection pooling** off) for `DATABASE_URL`. |
| The site shows an error right after sign-in | Check that `BETTER_AUTH_SECRET` is set for the environment you opened, then redeploy. |
| "Invalid email or password" on the live link | No Admin exists in the Neon database yet, or the password is wrong. Use the Vercel settings in step 3 (with `INITIAL_ADMIN_RESET` = `1` for an existing email) and redeploy, or run `create-user` again with the same email; it resets the password. |
| Neon database is slow on the first request | Free Neon databases sleep when idle and take a moment to wake. |
