# Vercel deployment (BC Geometry Control)

## Repository and project

- **GitHub:** `ai-mehdi12/BC-Geometry-Control` (this app lives at the repository root / Vercel **Root Directory** `NextJS_App` if the monorepo layout applies — confirm in Vercel → Settings → General).
- **Deploy trigger:** push to the production branch (typically `main`). Vercel’s Git integration builds with `npm run build`.
- **Do not** commit `.env*`, `data/users.json`, `data/auth-sessions.json`, or backup folders.

## Prerequisites

- Neon **production** branch (separate from development).
- Production data promoted only after backup, migration, and `BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE=1`.
- Local development stays on the **development** branch (`BC_GEOMETRY_NEON_TARGET=development` in `.env.local`).

## Production environment variables (Vercel → Settings → Environment Variables)

| Variable | Production | Notes |
|----------|------------|--------|
| `DATABASE_URL` | Required | Neon **production** branch only. Never the development connection string. |
| `BC_GEOMETRY_PERSISTENCE` | `neon` | Required on Vercel (no local JSON writes). |
| `BC_GEOMETRY_SESSION_SECRET` | Required | Independent random secret (32+ bytes). Rotating invalidates all sessions. |
| `BC_GEOMETRY_NEON_TARGET` | `production` | Recommended on production. Omit `development`. |
| `NODE_ENV` | `production` | Set by Vercel; enables `Secure` session cookies. |

Optional: `BC_GEOMETRY_SESSION_TTL_HOURS`, bootstrap user vars (empty DB only).

Keep `DATABASE_URL_DEVELOPMENT` **only** on local machines (never in Vercel).

## Production Neon workflow

Run from a trusted machine **after** setting production env vars in the shell (not committed):

```bash
# 1. Inspect existing production data
DATABASE_URL="<production>" BC_GEOMETRY_NEON_TARGET=production npm run db:inspect

# 2. Backup in Neon Console (branch snapshot / PITR) before writes.

# 3. Apply migrations
DATABASE_URL="<production>" BC_GEOMETRY_NEON_TARGET=production npm run db:migrate:production
DATABASE_URL="<production>" BC_GEOMETRY_NEON_TARGET=production npm run db:verify-schema

# 4. Promote verified dev snapshot (JSON on disk must match dev Neon — run db:verify-import locally on dev first)
DATABASE_URL="<production>" BC_GEOMETRY_NEON_TARGET=production npm run db:import-json:production
DATABASE_URL="<production>" BC_GEOMETRY_NEON_TARGET=production BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE=1 npm run db:import-json:production -- --apply

# Sessions and rate limits are not imported; users sign in again on production.
```

`DATABASE_URL` must not equal `DATABASE_URL_DEVELOPMENT` when `BC_GEOMETRY_NEON_TARGET=production`.

## Build (CI / local)

```bash
npm test
npm run check:geometry
npm run build
```

Production builds use `turbopackIgnore` on JSON rollback filesystem access; runtime on Vercel uses Neon stores only when `BC_GEOMETRY_PERSISTENCE=neon`.

## After deploy

1. Open the production URL (Vercel → Domains).
2. Sign in (new sessions on production).
3. Smoke-test Supervisor / Surveyor / Viewer per `PROJECT_CONTEXT.md`.

## Ongoing updates

| Change | Action |
|--------|--------|
| Application code | Push to `main` → Vercel rebuilds |
| Schema | `db:migrate:production` against production `DATABASE_URL` |
| Engineering data | Controlled import or in-app Supervisor edits (Neon upserts) — no dev→prod URL swap |

## Rollback

- **App:** Vercel → Deployments → promote previous deployment.
- **Database:** Neon restore from snapshot; app rollback does not undo DB writes.