# RELIEF-X security

The public Vercel demo runs in Simulation mode. Exercise changes stay in the current browser. Shared mode uses a separately configured Supabase project with Auth, PostgreSQL and Realtime.

## Trust boundaries

| Boundary | Enforcement |
| --- | --- |
| Browser build | Vite exposes only the documented project URL and public key names. It validates both key slots before compiling, accepts blank Simulation config, and rejects other key types without echoing values. Git excludes root and nested dotenv files while allowing examples. |
| Edge operations | The function verifies the bearer with Supabase Auth and looks up membership before reading or applying workspace operations. Zod parses strict command envelopes. A 16 KiB UTF-8 limit is enforced during reads. Provider data is validated and remains advisory. |
| Database | All five operational tables use RLS. Members can read shared exercise records under their policies. Service-only RPCs perform writes. The commit rechecks the actor role and revision, locks the workspace, and records command, state, events and executions atomically. |
| Mission actions | Operators can plan and record field updates. Controllers alone can approve, dispatch, cancel before dispatch and attest route-wide access. Departure checks current route evidence and vehicle readiness. |
| Retry handling | Request IDs bind to the actor and command within a scenario. Revision mismatches and a mismatched replay are rejected. An identical fetch retry reuses the same envelope. |

A viewer has read-only access. Signed-in users without membership cannot read exercise records. Members of this project deliberately share its four exercises. Membership is the access boundary, so separate organisations should use separate projects or introduce their own tenant policies before sharing real operational data.

## Configure shared mode

1. Create or select a Supabase project. Run `supabase link --project-ref <project-ref>`, `supabase db push`, then `supabase functions deploy operations --use-api` from the repository.
2. Create Auth users, then grant each user the appropriate row in `relief_memberships`. Use the viewer role for read-only review and controller only for authorised approval and dispatch. [Supabase role setup](supabase/README.md)
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the existing Vercel project. A legacy public anon JWT can use `VITE_SUPABASE_ANON_KEY`. Leave both public settings empty for the demonstration.
4. Keep service-role credentials and optional provider keys in Supabase Edge secrets. After redeploying, verify an authenticated refresh in two browser sessions and repeat approval as an operator to confirm the role gate.

The Edge Function verifies bearer tokens directly through Supabase Auth. The gateway JWT option is configured for compatibility with the project's signing methods. The function returns bounded error messages and logs operation names and error codes. The browser receives public project configuration only. The production demo currently uses empty Vercel environment configuration. Hosted Supabase Auth and Realtime tests require completing the setup above.
