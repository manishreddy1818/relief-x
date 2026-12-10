# RELIEF-X verification

## Commands

Run with Node.js 24 or later and npm.

```sh
npm ci
npm run lint
npm run build
npx playwright install chromium
npm test
npm audit
```

The build invokes strict TypeScript checking and Vite. `npm test` runs the domain and configuration suites in Node, then launches Chromium against a development server on port 5191. Playwright starts the test server itself to avoid using a different checkout. An existing Microsoft Edge installation on Windows can supply Chromium.

The backend suite uses the real migration SQL and ephemeral PostgreSQL through PGlite. The Deno commands also check the Edge Function and validate the request and provider boundaries.

```sh
deno check --no-config --no-lock --node-modules-dir=none supabase/functions/operations/index.ts
deno test --no-config --no-lock --node-modules-dir=none --allow-read supabase/tests/database.test.ts supabase/tests/operations.test.ts supabase/tests/providers.test.ts
```

To run the browser tests against the hosted **Simulation** deployment, set `RELIEF_TEST_BASE_URL` to `https://relief-x-publish.vercel.app/` and run `npm run test:ui`. The browser contexts use independent exercise storage. Shared mode needs the Auth, role and Realtime smoke test described in the [Supabase setup guide](supabase/README.md).

## What the checks cover

- Structured four-stage execution, advisory retries and complete retained run history.
- Resource limits, reserved stock, vehicle capacity, stale evidence, invalid coordinates, road and inventory replanning, and approval, dispatch, departure, arrival, failure and cancellation.
- Strict command schemas, byte-limited request bodies, provider schemas, public Vite config, RLS, mutation RPC grants, revision conflicts, idempotency and audit writes.
- All six screens at narrow widths, the offline map, skip-link navigation, dialog focus return, keyboard-accessible map risk changes, malformed browser cache recovery, notifications and field updates.

## Final release results

| Check | Result |
| --- | --- |
| Domain engine and orchestration | 23 passed |
| Browser configuration | 6 passed |
| Chromium browser workflows | 30 passed against the development server and 30 against the local production build |
| Deno and PostgreSQL | 14 passed, including the migrated database checks |
| Lint, strict TypeScript and production build | Passed |
| `npm audit` | Zero published advisories reported at verification time |

The browser and backend checks cover the public exercise workflow and the shared-mode contracts locally. The current Vercel deployment uses Simulation mode. Hosted Auth and Realtime require the configured Supabase smoke checks.
