# SK Team Release Checklist

## Database

- [ ] All migrations applied with `supabase db push`
- [ ] RLS enabled on all user-owned tables
- [ ] Service-role key exists only in Cloudflare secrets
- [ ] Database backup or point-in-time recovery verified
- [ ] Payment callback tested in sandbox
- [ ] Duplicate callback credits an order only once

## Cloudflare

- [ ] `SUPABASE_SERVICE_ROLE_KEY` configured as secret
- [ ] `SK_PROVIDER_ENCRYPTION_KEY` configured as secret
- [ ] `SK_RUNNER_SECRET` configured with at least 32 random characters
- [ ] `SK_MEDIA_RUNNER_SECRET` configured with at least 32 random characters
- [ ] `SK_ZARINPAL_MERCHANT_ID` configured as secret
- [ ] `SK_PUBLIC_APP_URL=https://ai.skteam.ir`
- [ ] Production environment uses `SK_ZARINPAL_SANDBOX=false`
- [ ] WAF and shared rate-limiting rules enabled
- [ ] Observability enabled
- [ ] Custom domain and TLS verified

## Security

- [ ] Admin MFA enabled after authenticator enrollment
- [ ] Provider keys encrypted and never returned to browser
- [ ] Runner endpoints reject missing and invalid secrets
- [ ] Media output paths are owner-prefixed
- [ ] Audit events contain no API key, password or token
- [ ] Git history scanned for committed secrets
- [ ] Exposed secrets rotated before production launch

## Product

- [ ] Signup, signin and signout tested
- [ ] Provider Save → Test → Discover Models tested
- [ ] Admin bypass and daily quotas tested
- [ ] Chat fallback tested
- [ ] Agent SSE reconnect tested
- [ ] Tool and patch approval tested
- [ ] Credit reservation, capture and release tested
- [ ] Payment success, cancel and duplicate callback tested
- [ ] Voice unavailable state is clear when provider is absent
- [ ] Image, video and music jobs tested with a real worker
- [ ] Team invitation and membership tested
- [ ] Persian, English and Turkish layouts reviewed

## Release commands

```bash
npm run check
npm test
npm run build
node scripts/release-gate.mjs
npm run deploy
SK_SMOKE_BASE_URL=https://ai.skteam.ir node scripts/smoke-api.mjs
```

## Rollback

1. Stop new media and agent jobs.
2. Set the previous Worker deployment as active.
3. Do not reverse destructive migrations during an incident.
4. Disable the payment gateway if verification is failing.
5. Release active credit reservations after confirming jobs stopped.
6. Record the incident and affected order/job IDs.
