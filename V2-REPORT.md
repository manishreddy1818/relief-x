# RELIEF-X V2 upgrade report

## Delivered

- The Command Centre now has a responsive navigation shell, incident context, six state-derived KPIs and actionable operational alerts. Pending Approvals opens the filtered mission register.
- The Leaflet map offers six independent layers, keyboard-accessible detail links, zoom, reset and expansion. Route details show distance, ETA, reported closures, evidence uncertainty and a 1–4 ordinal risk score. Unverified evidence stays unscored and blocks approval or dispatch.
- Agent Intelligence groups execution attempts by run and shows actual stage inputs, output JSON, recommendations, warnings and measured durations where recorded. Mission details link to the execution runs that proposed those missions.
- The mission register adds priority filters and comprehensive records. Planned drafts can return to approval. Controller approval reserves cargo and the vehicle. The separate dispatch action releases cargo, and operators can record departure, arrival or failure. Controllers can cancel eligible missions before dispatch. A failed mission puts its vehicle in maintenance until a readiness update.
- Supply and Fleet directories provide search, filters, allocation and readiness context, stock shortages and recorded exercise placement. Notifications use workspace events, current alerts and execution records and link to the relevant records.

## Files changed

| Area | Files added or updated |
| --- | --- |
| Shell and dashboard | `src/App.tsx`, `src/index.css`, `src/detail.css`, `src/components/dashboard.tsx`, `src/components/detail.tsx`, `src/components/ui/operation-detail.tsx`, `src/lib/presentation.ts`, `src/lib/utils.ts` |
| Operational map | `src/components/OperationsMap.tsx`, `src/components/operations-map.css` |
| Agents and missions | `src/components/agent-intelligence.tsx`, `src/components/agent-intelligence.css`, `src/components/mission-details.tsx`, `src/lib/execution-history.ts` |
| Directories and notifications | `src/components/registers.tsx`, `src/components/directories.css`, `src/components/notifications.tsx`, `src/components/notifications.css`, `src/lib/operations-directory.ts`, `src/lib/operational-signals.ts` |
| Domain and backend | `supabase/functions/_shared/relief/model.ts`, `engine.ts`, `planning.ts`, `scenarios.ts`, `supabase/functions/operations/handler.ts`, `request.ts`, `supabase/migrations/20261210000200_mission_lifecycle.sql` |
| Tests | `tests/directories.spec.ts`, `tests/overview-v2.spec.ts`, `tests/workflow.spec.ts`, `supabase/tests/database.test.sql`, `database.test.ts`, `engine.test.ts`, `operations.test.ts` |
| Release | `README.md`, `supabase/README.md`, `V2-REPORT.md`, `package.json`, `package-lock.json`, rebuilt `dist/` |

## Verification

- The V1 inspection compared all 47 delivered source files against the work copy and ran all 27 baseline checks.
- V2 verification covers 17 domain tests, 16 browser tests and 11 Deno/PostgreSQL tests, plus frontend lint and production build, and Edge Function type checking.
- The browser tests exercise scenario selection, agent runs, field updates, closure replanning, activity and notification links, approval, dispatch, arrival, cancellation, failure and stale approval. The 320 px navigation sweep checks every view for horizontal document overflow. Production smoke tests covered the desktop dashboard, recorded agent stages and mobile notification dialog.
- A local integration run passed the actual Edge handler and both migrations through PostgreSQL. It checked role enforcement, revision conflicts, idempotent replay, closure replanning, route inspection, draft submission, approval, dispatch, transit and delivery.

## Operational limits and deployment

- The packaged preview operates in simulation mode. Fleet markers represent assigned exercise depots or last recorded exercise locations. Closure markers approximate locations along affected routes. Live vehicle locations and precise closure coordinates require backend data feeds.
- Notification read state is scoped to the browser, operator and scenario. Shared read receipts across devices require backend persistence.
- Hosted rollout requires `supabase db push`, followed by deployment of the updated `operations` Edge Function. The added migration extends command authorization using the existing tables and audit records. Hosted Supabase Auth and Realtime still need verification on a configured project. [Shared exercise setup](supabase/README.md)
