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

## Local production credentials

Vercel **Secret** env vars cannot be pulled into gitignored files as real values (`vercel env pull` writes `[SENSITIVE]` placeholders). Copy the Neon **production branch** connection string from the Neon Console (and `BC_GEOMETRY_SESSION_SECRET` from Vercel → Environment Variables) into `.env.production.local` using [docs/env.production.local.example](env.production.local.example). Run `npm run db:production:check` to confirm the URL is not a placeholder and the host differs from `.env.local` development.

## Production Neon workflow

Run from a trusted machine with `.env.production.local` configured (never commit):

```bash
# Preflight (hosts + placeholder check)
npm run db:production:check

# Schema on empty production branch (once)
npm run db:production:init

# Preferred data copy: development Neon → production (read-only on dev)
npm run db:promote:neon

# Neon Console: production branch snapshot before --apply
BC_GEOMETRY_PRODUCTION_BACKUP_ACK=1 BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE=1 npm run db:promote:neon -- --apply

# Alternate JSON path (only if data/*.json matches dev Neon: npm run db:verify-import)
npm run db:production:init -- --import
```

Manual steps (same guards) remain available: `db:inspect`, `db:migrate:production`, `db:verify-schema`, `db:import-json:production` with `BC_GEOMETRY_PRODUCTION_IMPORT_APPROVE=1` and `--apply`.

If production already has projects/users, set `BC_GEOMETRY_PRODUCTION_OVERWRITE_EXISTING=1` only after backup and explicit approval (upsert by id).

`sessions` and `rate limits` are not imported; users sign in again on production.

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

Migrations `004_bc_bridge_approvals` and `005_bcm_downstream_visibility` add empty tables. They do not rewrite projects, users, casting approvals, or surveys. Copy BC Bridge approval or Hide/Restore rows only when the Project, Package, and BCM match and the intended production setting is explicit. Do not bulk-copy development engineering data over a newer production branch.

On 2026-12-17 those two migrations were applied to production before release `276bf9a` (deployment `dpl_7Pb5ykNBc2z6VeN5KWZjsjpKttYJ`, functions in `sin1`). No approval or visibility rows were inserted. The production domain stayed [https://nextjs-app-nine-drab.vercel.app](https://nextjs-app-nine-drab.vercel.app).

## Rollback

- **App:** Vercel → Deployments → promote previous deployment.
- **Database:** Neon restore from snapshot; app rollback does not undo DB writes.