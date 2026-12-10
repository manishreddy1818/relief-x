# RELIEF-X V3

Disaster response teams need to match changing demand, available stock, vehicles and verified route evidence before committing a relief delivery. RELIEF-X is an emergency operations command centre that coordinates that process across flood, earthquake, cyclone and supply disruption exercises.

## Executive summary

Four specialised stages share one operational state and form an auditable planning run. The app turns zone needs into constrained delivery proposals, reacts to road and inventory changes, then waits for a controller to approve and separately dispatch a mission. The public demo uses seeded scenarios and records exercise actions in each browser. [Live application](https://relief-x-publish.vercel.app/)

## Core workflow

| Challenge | How RELIEF-X addresses it |
| --- | --- |
| Incident and affected zones | The Command Centre and map show incident conditions, priority, population, shortages and field updates. |
| Supply and vehicle coordination | Supply Network compares demand, available stock and reservations. Fleet shows readiness, assignments and the source of each recorded location. |
| Route risk | The planner evaluates closure reports, route-wide evidence, hazards and geometry. Unverified routes cannot advance to dispatch. |
| Dynamic replanning | Road, inventory, zone and fleet updates revalidate commitments and issue revised proposals for human approval. |
| Review and accountability | The mission register separates approval, dispatch and arrival. Notifications and stage records link operators to the relevant evidence and audit. |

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

## Architecture and technology

- React, Vite, TypeScript, Tailwind CSS, shadcn-style Radix components, Lucide and Leaflet power the dashboard. Map overlays show exercise data. Fleet locations show assigned exercise depots or last recorded exercise locations. Closure pins approximate the affected route. Esri provides online basemap imagery and Natural Earth provides the bundled offline geographic overview.
- The shared TypeScript planner computes unmet demand, allocates available stock and vehicles, and scores known routes by current access evidence and reported hazards. Missing or stale evidence prevents approval and dispatch. Route or stock changes can invalidate existing approvals. In-transit cargo remains committed and affected missions are flagged for review.
- Controllers can record a new exercise access check from a route detail. The check requires a field note and existing closure and hazard reports still apply.
- In shared mode, a Supabase Edge Function verifies the session and role and validates commands. PostgreSQL commits a versioned state update, audit events and agent executions atomically, with idempotency keys and row-level security. Supabase Realtime refreshes other signed-in dashboards.
- Open-Meteo weather observations, OSRM routing estimates, and OpenAI structured advisory summaries are optional. The UI labels their external provenance. The planner uses deterministic constraints for allocations and clearance. All dispatches in this build are exercise records.

Situation Intelligence calculates remaining demand by priority. Supply Intelligence turns inventory and reservations into offers. Route Intelligence filters those offers using actual corridor reports and evidence. Mission Coordinator compares the eligible routes and available vehicles, then records proposals, selection factors, alternatives and remaining demand. The same orchestrator runs in the browser and on the Edge Function. [Architecture diagram, stage contracts and recorded traces](ARCHITECTURE.md)

In shared mode, PostgreSQL stores one versioned workspace per scenario plus commands, events and agent attempts. The mutation RPC validates revision and role within its transaction. The frontend receives a public key only, and Vite validates it at build time. [Security and configuration](SECURITY.md)

## Build and verify

```sh
npm run lint
npm run build
npx playwright install chromium
npm test
npm run preview
```

`npm test` runs domain, configuration and browser tests. Playwright uses installed Microsoft Edge on Windows when available. The Deno and PostgreSQL suite verifies Edge contracts, role enforcement, idempotency and audit. [Test methods and recorded results](TESTING.md)

## Deploy on Vercel

Import this repository into Vercel with the repository root and Node.js 24 or later. `vercel.json` configures the Vite build and `dist` output. With no environment variables, the site runs in Simulation mode and saves exercises in each browser.

For a shared exercise, deploy the Supabase migrations and Edge Function first. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Vercel before rebuilding. [Shared exercise setup](supabase/README.md)

See the implementation changes, test results and current limits in the [V3 release report](V3-REPORT.md).

## Known limitations

- The public demo is an exercise. Vehicle locations are assigned depots or last recorded exercise locations. Closure markers approximate affected routes, and dispatch records an exercise transition.
- The allocator uses a deterministic greedy policy. Optional weather and travel estimates provide context, and model summaries stay advisory.
- Shared Auth and Realtime require a provisioned Supabase project and authorised users. Notification read state remains local to each browser. [Shared exercise setup](supabase/README.md)
