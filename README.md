# GnosisLH

Gnosis Learning Hub · Smart Tuition Management.

Phase 1 provides an invite-only administrator workspace with MFA, a tenant-scoped Supabase foundation, and a responsive dashboard with empty operational metrics.

## Local setup

1. Install Node.js 24, npm, Docker, and the Supabase CLI.
2. Run `npm ci`, `supabase start`, and `supabase db reset` from the checkout. The reset applies to the local stack.
3. Copy `.env.example` to `.env.local`. Use the local API URL and publishable key from `supabase status`. If the local CLI lists the legacy anon key, it can be used for local integration.
4. Create or invite one administrator via Supabase Auth. Copy the resulting Auth user UUID and run the bootstrap SQL below as a database owner against the intended environment.
5. Run `npm run dev` and open [http://127.0.0.1:3000](http://127.0.0.1:3000). Use Supabase's local mail viewer to open the invitation/sign-in email. Complete the TOTP setup using an authenticator app.

| Runtime variable                       | Purpose             |
| -------------------------------------- | ------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Project API URL     |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public Supabase key |

Application runtime uses only these two values. `SUPABASE_TEST_SERVICE_ROLE_KEY` is a test-runner-only value for disposable fixtures. Keep the test key outside Vercel and application environment files.

## Administrator bootstrap

Set the UUID returned by Auth. Run once for each newly created institute after reviewing the destination.

```sql
begin;
with new_institute as (
  insert into public.institutes (name) values ('Gnosis Learning Hub') returning id
), new_profile as (
  insert into public.profiles (id, display_name)
  values ('REPLACE_WITH_INVITED_AUTH_USER_UUID', 'Rajesh Kamboj')
  returning id
), new_membership as (
  insert into public.institute_members (institute_id, profile_id, role)
  select i.id, p.id, 'administrator' from new_institute i cross join new_profile p
  returning institute_id, profile_id
), new_settings as (
  insert into public.app_settings (institute_id)
  select institute_id from new_membership
)
insert into public.audit_logs (institute_id, actor_id, action)
select institute_id, profile_id, 'institute.bootstrap' from new_membership;
commit;
```

## Verification

- `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm test`, `npm run build`
- `supabase test db` runs database tests against the local stack.
- For browser tests, start the disposable stack, supply both runtime variables and the local fixture administrator key as process variables, and build with those variables. Run `npx playwright install chromium` and `npm run test:e2e`. Screenshot output is under `test-results/screenshots/`.
- Use `npm run format` for repository formatting.

## Preview and production setup

For an approved preview, connect a separate Supabase project, apply the reviewed migrations, configure the Auth site URL and email templates, and set the two runtime variables in Vercel. Keep public sign-up and anonymous Auth disabled. Enable TOTP and configure HTTPS and approved email delivery. Use the live preview origin in the Auth Site URL. Install both email templates in `supabase/templates`; they target the fixed same-site confirmation route. Avoid enabling previews against production data.

Review the decision register and complete the hosted configuration and sign-in checks before a live launch.

- [System overview](docs/architecture/system-overview.md)
- [Database conventions](docs/architecture/database-conventions.md)
- [Phase 1 implementation](docs/implementation/phase-1.md)
- [Owner decision register](docs/decisions/decision-register.md)
