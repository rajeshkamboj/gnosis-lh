# Database conventions

- Store reviewed migrations in `supabase/migrations`, using UTC timestamp prefixes. Generate new migration files with the Supabase CLI. Apply changes to the local stack first, reset and run pgTAP. Use forward migrations for committed changes.
- Tenant-owned tables carry `institute_id` as a required foreign key. Future cross-tenant-sensitive joins use tenant-inclusive foreign keys, even when IDs are UUIDs.
- This migration creates institutes, profiles, institute memberships, minimal settings and an append-only application audit foundation. Profiles reference Auth identities. Tenant tables use RLS and explicit grants. Administrators read permitted rows through active memberships at AAL2. The browser roles receive no foundation mutating privileges.
- New application routines must be inaccessible by default and receive only explicit EXECUTE grants. Prefer invoker execution, and recheck tenant and capability for transactional writes. Supabase-managed schemas and functions have their own permissions.
- Store instants as `timestamptz` and business-local dates as `date`. The launch environment defaults to INR, Asia/Kolkata and en-IN. Future financial values use integer minor units and append-only source events.
- Bootstrap is an operator action with the database-owner role, performed after an Auth user is invited. Login never creates an institute or grants roles. Verify membership changes and keep credentials out of code and browser bundles.
