# RELIEF-X V3 release report

The V3 release was verified in the local preview at `http://127.0.0.1:4173/`. See the repository README for launch and deployment instructions.

## Screen upgrades

| Screen | Implemented |
| --- | --- |
| Command Centre | A compact incident header and a map that occupies 69% of the command grid at 1440 px. Critical alerts and the approval queue sit alongside it in the first viewport. Narrow screens put critical and approval shortcuts above the map. Routine metrics, missions and recent activity sit below the command area. |
| Operational map | Six Leaflet layers with keyboard-accessible markers, zoom, reset and expansion. Routes and their legend use the same risk colors and line patterns. Closure pins are labelled as approximate. Route details show distance, duration estimates, reports, evidence source, timestamp and uncertainty. A clock-based regression verifies that expired access evidence switches the assessment to **Unverified** while a reported closure stays **Blocked**. |
| Missions | A compact searchable register shows current risk and provides status and priority filters. Narrow rows keep status, risk and Review visible. The inspector groups the cargo, vehicle, route evidence and related runs, with eligible actions anchored at the bottom. Approval and dispatch remain separate controller actions. |
| Supply Network | Three resource-balance rows show on-hand, reserved, available, outstanding demand and shortfall. A searchable inventory table groups quantities by depot and retains the existing stock update form. |
| Fleet | Readiness counts sit beside the filters. The vehicle register compares capacity, mission assignment and last recorded location with its source. Maintenance and missing location information use text labels. |
| Affected Zones | Severity-ranked rows include district and estimated population. The selected assessment shows notes, requested and outstanding resources, and the existing assessment action. |
| Agent Intelligence | One vertical timeline per run with recorded outcomes, timestamps and measured duration where available. Expand a stage for attempts, inputs, recommendations, warnings and structured output. The stage record dialog remains available. The timeline distinguishes completed, failed, retried, explicitly skipped and unrecorded stages. |
| Notifications and shared layout | A chronological drawer with unread markers and links to operational records. Shared styles use Geist and IBM Plex Mono. Mobile details open full screen, and the wordmark stays on one line at 320 px. |

## Verification

| Check | Result |
| --- | --- |
| `npm test` | 17 domain tests and 23 Chromium browser tests passed. |
| `npm run lint` | Passed with exit code 0. |
| `npm run build` | TypeScript and Vite production build passed. |
| Supabase and PostgreSQL | The Edge Function type check and all 11 local tests passed, covering database role enforcement, revision checks, audit, command validation and provider contracts. |
| Built application | The same 23 browser tests passed against the production bundle, including agent executions, inventory and closure replanning, mission lifecycle, expired route evidence, notification links and the offline map. |
| Published preview | All six views fit without document overflow or browser exceptions at 320, 390, 590, 820, 1024 and 1440 px. Mission, depot, vehicle, zone and execution inspectors opened full screen at the narrow test widths. The published preview served the verified production files byte for byte. |
| V2 workspace continuity | An isolated browser opened the V3 preview with V2-saved data. Chennai's planned mission, Kutch's approved mission and notification read state were preserved. Submitting the held Chennai mission for approval advanced one revision and remained saved after reload. |

The React views, Leaflet integration, Supabase actions, storage keys and agent workflow were carried forward. All 21 protected database, Edge Function and workspace integration files match the V2 checkpoint. The checkpoint holds 88 verified files, including source and the working V2 build.

## Remaining limitations

- The local preview runs in exercise mode. Hosted Supabase sign-in and Realtime still need a smoke test against a configured hosted project.
- The timeline renders an explicit **Skipped** record when one exists. Producing that record during orchestration would require a backend change. The current orchestrator emits completed, retrying and failed records.
- Fleet locations use the existing recorded exercise data. Live fleet telemetry and notification read receipts shared across devices require backend integration.

## Changed and added release files

Paths are relative to the project root. The production build generates the `dist/` files.

| Area | Changed | Added |
| --- | --- | --- |
| Application shell | `src/App.tsx`, `src/index.css`, `src/main.tsx` | |
| Command Centre and map | `src/components/dashboard.tsx`, `src/components/OperationsMap.tsx`, `src/components/operations-map.css` | |
| Missions and detail views | `src/components/mission-details.tsx`, `src/components/detail.tsx`, `src/detail.css` | `src/components/missions.css`, `src/lib/route-evidence-time.ts` |
| Supply, Fleet and Zones | `src/components/registers.tsx`, `src/components/directories.css` | |
| Agent Intelligence | `src/components/agent-intelligence.tsx`, `src/components/agent-intelligence.css` | |
| Notifications | `src/components/notifications.tsx`, `src/components/notifications.css` | |
| Browser regressions | `tests/directories.spec.ts` | `tests/agents-v3.spec.ts`, `tests/layout-v3.spec.ts`, `tests/missions-v3.spec.ts` |
| Production build | `dist/index.html` | `dist/assets/index-Bli7lXoz.js`, `dist/assets/index-Bt6uuVwr.css` |
| Release documentation | | `V3-REPORT.md` |
