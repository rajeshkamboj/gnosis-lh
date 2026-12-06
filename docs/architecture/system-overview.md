# System overview

GnosisLH uses Next.js App Router server components, strict TypeScript, Tailwind semantic tokens and shadcn/ui-style primitives. The workspace uses a dark teal desktop sidebar, responsive mobile bottom navigation and a System/Light/Dark theme preference. Recharts is reserved for database-backed reporting. The Phase 1 dashboard uses empty states for operational metrics.

Supabase SSR maintains the authentication session. Proxy refreshes cookies and maintains a private, uncached response. Authoritative server checks validate the account with Auth, require authenticator assurance level 2, and query for a currently active administrator membership. RLS independently enforces tenant and assurance checks for protected rows. Access uses a publishable key and the signed user session. There is no public account provisioning flow.

The initial user authenticates with the email link and a TOTP app. The site accepts email and invite links through a fixed confirmation endpoint. Production Auth settings must disable sign-ups and anonymous login. Link failures and membership failures have dedicated UI states. Authentication recovery remains operator-controlled.

Navigation uses the first active administrator institute ordered by ID. This deterministic default is for the initial one-institute workspace. Site navigation placeholders reflect later phases. The manifest and placeholder icons establish the PWA foundation. Offline functionality and a service worker are scheduled for Phase 8.
