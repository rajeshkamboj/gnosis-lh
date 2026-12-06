# Phase 1 implementation

## Review scope

Administrator sign-in, mandatory TOTP, authenticated workspace, tenant read isolation, logout, responsive shell, styling tokens, dashboard empty states, Phase 1 PWA metadata, docs and automated verification.

## Acceptance checklist

- Reproduce local auth configuration and invite the single administrator.
- Open the sign-in link and verify TOTP before workspace access.
- Confirm a signed-in account without active membership sees Access unavailable.
- Confirm private route guards and tenant RLS after sign-out and revocation.
- Review desktop and mobile dashboard layouts and the theme modes.
- Run lint, TypeScript, production build, unit, database and browser checks. The browser job writes desktop and mobile images from its disposable database.
- Verify hosted invitation URLs, approved email sender, environment separation and Auth settings before any deployment.

Student and batch functionality starts after Phase 1 approval. Future module routes are clearly marked as planned. This phase includes no operational data import, financial posting or attendance synchronization.

## Browser captures

- [Desktop dashboard](screenshots/dashboard-desktop.png)
- [Mobile dashboard](screenshots/dashboard-mobile.png)

Both images are from the production build running against an isolated Supabase test stack. The administrator identity is synthetic and operational dashboard areas use empty states.
