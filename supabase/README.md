# Shared exercise setup

With a Supabase project and the Supabase CLI installed, run from the RELIEF-X project directory.

```sh
supabase login
supabase link --project-ref <project-ref>
supabase db push
supabase functions deploy operations --use-api
```

Apply the mission lifecycle migration with `supabase db push` before deploying the updated `operations` Edge Function. It extends the command allowlist while preserving workspace snapshots and audit history.

Create an exercise account under Authentication → Users in the Supabase dashboard. Assign its role in the SQL Editor using its Auth user ID. The project shares the four scenarios with every member. Roles control operational actions.

```sql
insert into public.relief_memberships (user_id, role)
values ('<auth-user-id>', 'controller')
on conflict (user_id) do update set role = excluded.role;
```

| Role | Permissions |
| --- | --- |
| `viewer` | Read scenario snapshots and history |
| `operator` | Run planning, record field updates, manage planned drafts, and report mission departure, failure, or delivery |
| `controller` | All operator actions, plus route inspection attestations, pre-dispatch cancellation, approval, and dispatch |

An operator can hold a proposal as a planned draft and submit it after the engine checks the current route, cargo and vehicle. Controller approval reserves cargo and the vehicle. The separate dispatch action deducts stock and marks the mission dispatched. An operator can then record departure or a confirmed arrival. A failure report puts the vehicle in maintenance until an operator records its readiness. Log recovered cargo through an inventory update.

Controllers can record a new simulated route inspection with a note after exercise route evidence expires. The operation records the attestation in the audit trail and reruns planning with the latest corridor reports and hazard information. Reported closures continue to block affected routes.

Copy `.env.example` to `.env.local` and enter the project URL and publishable key. Set `VITE_SUPABASE_ANON_KEY` instead if using a legacy anon key. Rebuild the application after setting these Vite variables. Vite validates both public key slots before compiling. Edge Functions receive `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from Supabase. Store service credentials and optional provider keys as backend secrets.

## Optional external context and summaries

| Function environment variable | Effect |
| --- | --- |
| `RELIEF_ENABLE_OPEN_METEO=true` | Shows the latest Open-Meteo modelled current conditions at the exercise centre |
| `RELIEF_OSRM_URL` | Uses the configured OSRM server for a driving-distance and duration estimate |
| `OPENAI_API_KEY` | Enables structured, advisory agent summaries through the OpenAI Responses API |
| `RELIEF_OPENAI_MODEL` | Overrides `gpt-4.1-mini` with a model that supports structured responses |

Set optional values using `supabase secrets set --env-file <backend-env-file>`. Keep this file outside the frontend environment and deployment bundle. Weather and routing readings display their external source and timestamp. The OSRM estimate supplies distance and time context. Exercise evidence and the deterministic route assessment govern the fictional workflow. Dispatch records an exercise transition in the database.

## Verification

```sh
deno check --no-config --no-lock --node-modules-dir=none supabase/functions/operations/index.ts
deno test --no-config --no-lock --node-modules-dir=none --allow-read supabase/tests/database.test.ts supabase/tests/operations.test.ts supabase/tests/providers.test.ts
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/database.test.sql
```

The Deno suite runs the migrations and SQL assertions in ephemeral PostgreSQL using PGlite. To use a Supabase database, run the `psql` command as database owner on a fresh test database after migration. Its fixtures roll back on completion.

For a hosted smoke test, sign in as a controller, open the same scenario in a second session, run the agents, and see both sessions reach the same revision. Record a corridor closure, check the affected missions and alternate route evidence, then approve and dispatch an eligible proposal as separate actions. Verify `relief_commands`, `relief_events` and `relief_agent_executions` in the Table Editor. Repeat an approval attempt as an operator and verify the controller role is required.
