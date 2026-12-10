# RELIEF-X V3

An emergency response command centre for four configurable exercises. Coordinate flood, earthquake, cyclone, and supply disruption scenarios with a shared agent workflow and a human dispatch gate.

## Run the local exercise

With Node.js 24 and npm, run these commands from this directory.

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. The deterministic simulation runs without credentials. The browser stores changes separately for each scenario. Use **Operator profile → Reset this exercise** to restore a scenario and refresh its exercise evidence.

The production build writes the simulation to `dist/`. Run `npm run build` and `npm run preview` to serve it locally. The planning workflow and simplified map run offline. Detailed basemap tiles are fetched from Esri when available.

## Demo walkthrough

1. Select **Chennai Flood Response** and choose **Run agents**. Open **Agent Intelligence** to inspect the recorded stage inputs, outcomes, recommendations and execution durations.
2. Choose **Report update**. Select **Inner Ring Road**, set it to **Closed**, and enter a field note. Submit **Report & replan**.
3. In **Missions**, search **Velachery** and filter to **Awaiting approval**. Review the proposed route from **Taramani Depot** and its exercise evidence.
4. Select **Approve mission** to reserve the stock and vehicle. Use **Record exercise dispatch** to record the release, **Mark in transit** to record departure, and **Mark delivered** to record arrival. Operators can also record an arrival directly from Dispatched.
5. Use the notification bell to review unread updates and open the linked records. Use **Supply Network**, **Fleet**, or **Affected zones** to update inventory, readiness, or demand. Each update runs planning and appears in the activity feed.

## Architecture

- React, Vite, TypeScript, Tailwind CSS, shadcn-style Radix components, Lucide and Leaflet power the dashboard. Map overlays show exercise data. Fleet locations show assigned exercise depots or last recorded exercise locations. Closure pins approximate the affected route. Esri provides online basemap imagery and Natural Earth provides the bundled offline geographic overview.
- The shared TypeScript planner computes unmet demand, allocates available stock and vehicles, and scores known routes by current access evidence and reported hazards. Missing or stale evidence prevents approval and dispatch. Route or stock changes can invalidate existing approvals. In-transit cargo remains committed and affected missions are flagged for review.
- Controllers can record a new exercise access check from a route detail. The check requires a field note and existing closure and hazard reports still apply.
- In shared mode, a Supabase Edge Function verifies the session and role and validates commands. PostgreSQL commits a versioned state update, audit events and agent executions atomically, with idempotency keys and row-level security. Supabase Realtime refreshes other signed-in dashboards.
- Open-Meteo weather observations, OSRM routing estimates, and OpenAI structured advisory summaries are optional. The UI labels their external provenance. The planner uses deterministic constraints for allocations and clearance. All dispatches in this build are exercise records.

## Build and verify

```sh
npm run lint
npm run build
npx playwright install chromium
npm test
npm run preview
```

`npm test` runs the domain suite and browser tests. Playwright uses installed Microsoft Edge on Windows when it is available. For Supabase deployment, role provisioning, provider settings and the Deno/PostgreSQL tests, see [Shared exercise setup](supabase/README.md).

## Deploy on Vercel

Import this repository into Vercel with the repository root and Node.js 24.x. `vercel.json` configures the Vite build and `dist` output. With no environment variables, the site runs in Simulation mode and saves exercises in each browser.

For a shared exercise, deploy the Supabase migrations and Edge Function first. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Vercel before rebuilding. [Shared exercise setup](supabase/README.md)

See the implementation changes, test results and current limits in the [V3 release report](V3-REPORT.md).
