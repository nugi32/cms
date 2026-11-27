# Schema-driven Headless CMS (Next.js 16 + MongoDB)

Sanity/Strapi-style: an authenticated admin ("studio") for editing content,
a read-only REST API, and a public website — all driven by one schema file.
User accounts, auth, and light/dark theming are all built in.

## How it works

You edit **only** `lib/schemas.ts`. Everything else reads that file at
runtime and follows automatically:

- **Admin sidebar** — one link per collection
- **Admin list page** (`/admin/[collection]`) — table columns from the first 4 fields
- **Admin create / edit forms** — rendered field-by-field by `DynamicForm.tsx`
- **Public site** (`/`, `/[collection]`, `/[collection]/[slug]`) — index +
  detail pages, fetched from the API
- **REST API** (`/api/[collection]`, `/api/[collection]/[id]`) — **GET only**
- **Login / register** — shown automatically for anyone hitting `/admin`
  without a session

Add a new collection or field → it's live in the admin, the public site,
and the API. No other file needs to change.

## Setup

1. Copy these files into your fresh `create-next-app` project (App Router).
   This **replaces** `app/layout.tsx` and `app/globals.css`, adds
   `middleware.ts` at the project root, and adds `lib/`, `app/api/`,
   `app/admin/`, `app/(site)/`, `components/`, `scripts/`.
2. Install dependencies:
   ```bash
   npm install mongodb next-auth@beta bcryptjs
   npm install -D dotenv
   ```
3. Copy `.env.local.example` to `.env.local` and fill in:
   - `MONGODB_URI` / `MONGODB_DB`
   - `AUTH_SECRET` — generate with `npx auth secret`
   - `GITHUB_ID` / `GITHUB_SECRET` — see [Auth setup](#auth-setup) below
4. Make sure Tailwind CSS is enabled (default in `create-next-app`);
   `globals.css` assumes Tailwind v4 (`@import "tailwindcss"`) — see the
   comment at the top of that file if your project is on v3.
5. Run the app:
   ```bash
   npm run dev
   ```
6. Visit `/admin` — you'll land on `/admin/login`, which (since no admin
   exists yet) links to **"Create the first admin account"**. Register
   there with an email + password, or just click "Continue with GitHub" —
   either one becomes the first admin automatically.

## Auth setup — no env whitelist, accounts live in MongoDB

There's no `ALLOWED_ADMIN_EMAILS` env var. Instead:

- **First run (bootstrap):** while the `admins` collection in MongoDB is
  empty, `/admin/register` is open — whoever signs up there (email +
  password) becomes the first admin. Signing in with GitHub while the
  collection is still empty works the same way and creates the first
  admin from your GitHub email.
- **After that:** `/admin/register` redirects to `/admin/login` — it's
  bootstrap-only, not an open sign-up page. New users are added from
  **`/admin/users`** (in the sidebar under "Account") by an existing admin,
  either with a password (email + password login) or without one
  (GitHub-only — they sign in with that exact email via OAuth).
- **Both sign-in methods check the same source of truth**: `lib/auth.ts`'s
  `signIn` callback only lets a GitHub login through if that email already
  has an admin record (or it's still the bootstrap case) — a GitHub
  account alone is never enough.

GitHub OAuth app setup ([github.com/settings/developers](https://github.com/settings/developers)):
- Homepage URL: `http://localhost:3000` (or your real domain)
- Callback URL: `http://localhost:3000/api/auth/callback/github`

Put the client ID/secret in `GITHUB_ID` / `GITHUB_SECRET`.

How it's wired:
- `lib/admins.ts` — all user CRUD against the `admins` MongoDB collection
  (create with/without password, find, list, delete, count)
- `lib/auth.ts` — NextAuth (Auth.js v5) config: Credentials + GitHub
  providers, bootstrap + existing-user check in the `signIn` callback
- `middleware.ts` — redirects unauthenticated visits to `/admin/**`
  (except `/admin/login` and `/admin/register`) to the login page
- `app/admin/register/` — bootstrap-only registration (page + its own
  server action, since it needs to sign the new user in immediately)
- `app/admin/(dashboard)/users/page.tsx` — add/remove admins once you're
  signed in; this is the ongoing way to grant access, not the register page
- `scripts/create-admin.mjs` — optional CLI alternative (useful if you're
  locked out, or for scripting/CI)

## Light / dark mode

A toggle button (top-right of both the public site header and the admin
topbar) flips a `data-theme` attribute on `<html>`, persisted to
`localStorage`. `app/layout.tsx` includes a small inline script that reads
the saved preference (or the OS setting, on first visit) before paint, so
there's no flash of the wrong theme.

All colors are CSS variables in `app/globals.css` — `:root` holds the light
values, `[data-theme="dark"]` overrides them. Every component (admin and
public site) is built on these variables, so extending the palette or
adjusting a shade means editing variables in one place, not hunting through
components.

## Adding a new collection

Open `lib/schemas.ts` and add an entry, e.g.:

```ts
{
  name: "authors",
  label: "Authors",
  fields: [
    { name: "name", label: "Name", type: "text", required: true },
    { name: "bio", label: "Bio", type: "textarea" },
  ],
},
```

Save — "Authors" appears in the admin sidebar with a full list/create/edit
UI, a public `/authors` page, and `/api/authors` endpoints. No other code
needed.

## Supported field types

`text`, `textarea`, `richtext`, `number`, `boolean`, `date`, `select`
(needs `options: string[]`), `image` (stores a URL), `relation` (needs
`relationTo: "<collectionName>"`, optionally `titleField`).

To add a brand-new field type, touch two spots: the `renderField` switch in
`components/admin/DynamicForm.tsx`, and `validateAndCoerce` in
`lib/cms-service.ts`.

## API routes: generic + custom, side by side

Every collection automatically gets:

```
GET /api/posts                  -> { data: [...] }
GET /api/posts?status=published -> { data: [...] }   (equality filter, any field)
GET /api/posts?slug=my-post     -> { data: [...] }
GET /api/posts/:id              -> { data: {...} }
```

No write methods exist on these — see `app/api/[collection]/route.ts`.
Writes only happen through the admin's server actions
(`app/admin/actions.ts`), which call `lib/cms-service.ts` directly against
MongoDB, never over HTTP.

**To add your own route**, just add a normal Next.js route file:

```ts
// app/api/posts/featured/route.ts
import { NextResponse } from "next/server";
import { listItems } from "@/lib/cms-service";

export async function GET() {
  const items = await listItems("posts", { featured: "true" });
  return NextResponse.json({ data: items });
}
```

Next.js matches this static path before the generic dynamic one
(`/api/[collection]/[id]`), so it works with no registration step. This
exact example is included at that path. Optionally list it in
`lib/api-routes.ts` so it shows up on the **`/admin/api-routes`** reference
page in the studio.

## Locking the public API to specific frontends (JWT)

CORS only tells *browsers* which origins may read a response — `curl` or any
server ignores it. To really limit who gets your data, turn on JWT:

```env
API_JWT_ENABLED=true
API_JWT_SECRET=<32+ random chars, different from AUTH_SECRET>
```

1. Open **`/admin/api-clients`** (sidebar → Developer → API Clients) and create
   one token per frontend. The token is shown **once**; copy it into that
   frontend's server-side env (e.g. `CMS_API_TOKEN`).
2. Set `API_JWT_ENABLED=true` and restart. From now on every public API
   request needs `Authorization: Bearer <token>`, otherwise it gets `401`.
3. Revoke a frontend any time from the same page — its token stops working
   (up to ~30 s later on multi-instance deployments, because client lookups
   are cached briefly).

```bash
curl https://your-cms.example.com/api/posts \
  -H "Authorization: Bearer <token>"
```

Good to know:

- **`API_JWT_ENABLED=false` (default)** → behaviour is exactly as before
  (CORS only). You can create tokens while it's off and flip it on later.
- Covers `/api/[collection]`, `/api/[collection]/[id]`, `/api/posts/featured`
  and `/api/test`. CORS preflight (`OPTIONS`) is intentionally not gated,
  because browsers never send the `Authorization` header on it.
- JWT and CORS are **independent layers**. A browser frontend needs both: its
  origin on the CORS page *and* a valid token.
- Optional **origin lock** per token: if a browser sends a different `Origin`
  than the one the token was locked to, it gets `403`. Server-to-server calls
  have no `Origin` header, so the lock doesn't apply to them.
- Misconfiguration fails **closed**: `API_JWT_ENABLED=true` with a missing or
  short secret rejects every request (and logs why) instead of opening the API.
- The site's own pages (`app/(site)`) keep working: `lib/api.ts` attaches a
  short-lived internal token on server-side fetches.
- A token placed in browser JavaScript is readable by anyone using dev tools.
  Prefer calling the CMS from your frontend's **server** and keeping the token
  in a server-only env var.
- **New public routes:** call `guardApi(req)` first and wrap the response in
  `applyCorsHeaders(req, ...)` — both live in `lib/api-guard.ts`. See
  `app/api/posts/featured/route.ts`.
- `/api/jwt-clients` and `/api/keepalive` are reserved paths (don't name a
  collection `jwt-clients` or `keepalive`).

## MongoDB keep-alive (don't let the database go to sleep)

```env
MONGO_KEEPALIVE_ENABLED=true
MONGO_KEEPALIVE_INTERVAL_SEC=240   # default 240, minimum 30
KEEPALIVE_SECRET=<random string>   # only needed for /api/keepalive
```

- **Long-running server** (`next start`, Docker, VPS, Railway, Render…):
  `instrumentation.ts` starts a timer that sends a MongoDB `ping` every
  interval (and once at boot to warm the connection). Nothing else to set up.
- **Serverless (Vercel)**: timers don't survive between requests, so point an
  external scheduler at the endpoint instead (cron-job.org, UptimeRobot, a
  GitHub Actions schedule…):
  ```bash
  curl -H "Authorization: Bearer $KEEPALIVE_SECRET" https://your-cms.example.com/api/keepalive
  ```
  Send the secret as a header only. The `?key=<secret>` query form is
  disabled by default (it leaks into access logs); re-enable it with
  `KEEPALIVE_ALLOW_QUERY=true` only for pingers that can't set headers.
  Vercel Cron's `CRON_SECRET` is accepted when `KEEPALIVE_SECRET` is empty;
  note Vercel's Hobby plan only allows daily cron jobs, so use an external
  scheduler for a few-minute interval.
- Pick an interval comfortably shorter than your database's idle timeout.
- With `MONGO_KEEPALIVE_ENABLED=false` (default) nothing runs and
  `/api/keepalive` answers 404.
- Failed pings are logged (`[mongo-keepalive] ping failed…`) and never crash
  the app. Also, a failed first connection is no longer cached forever
  (`lib/mongodb.ts`), so once a sleeping database wakes up the next request
  connects normally without restarting the server.

## Next steps / things you'll likely want to add

- **Image upload** instead of pasting URLs (e.g. UploadThing, S3, Cloudinary)
- **Rich text editor** (TipTap, Lexical) swapped into the `richtext` case
- **Pagination** in `listItems` for large collections
- **Password reset / "forgot password"** flow — not included; today a
  locked-out user needs another admin (or `scripts/create-admin.mjs`) to help
- **Rate limiting** on the public API if it gets real traffic
- **Roles** (e.g. editor vs admin) if you need more than one access tier
