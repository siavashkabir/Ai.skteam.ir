# SK Intelligent Assistant

React (Vite) + Hono on **Cloudflare Workers** (single Worker with Static Assets) + Supabase (Auth, Postgres, Storage).

* `client/` React app (built to `dist/public`)
* `server/` Hono API (`server/worker.ts` is the entry), pure logic in `server/lib/` and `server/chatCore.ts` (unit tested)
* `supabase/migrations/` SQL, run in order
* `wrangler.toml` Cloudflare configuration

Scripts: `pnpm dev` (Vite) + `pnpm dev:worker` (wrangler dev) · `pnpm check` · `pnpm test` · `pnpm build` · `pnpm deploy`.
Deployment guide (Persian): `docs/CLOUDFLARE-DEPLOY-fa.md`. API reference: `docs/API-v1.md`. Roadmap: `docs/ROADMAP-fa.md`.
