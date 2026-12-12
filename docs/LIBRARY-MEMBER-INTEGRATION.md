# Nexora Cloud — Library Member Identity Integration (v0.5.0)

## API surface

The Library calls this service only through its same-origin BFF at `/api/nexora/*`. Every upstream request must carry `x-nexora-library-key`; member session tokens are returned only to the BFF and must never be logged.

- `POST /api/v1/library/auth/register` — create a member and issue a seven-day opaque session.
- `POST /api/v1/library/auth/login` — verify scrypt password hash and issue a session.
- `GET /api/v1/library/auth/me` — resolve the current member.
- `POST /api/v1/library/auth/logout` — revoke the current session.
- `GET /api/v1/library/auth/avatar` — return the authenticated member avatar.
- `POST /api/v1/library/auth/otp/request` — create a five-minute, six-digit WhatsApp challenge.
- `POST /api/v1/library/auth/otp/verify` — verify a challenge, limited to five attempts.
- `GET|POST /api/v1/library/social/posts` — authenticated member feed.
- `POST /api/v1/library/social/posts/:id/like` — toggle a like.
- `GET|POST /api/v1/library/social/posts/:id/comments` — list/create comments.

## Required server secrets

Set on Nexora Cloud only (never use a NEXT_PUBLIC_ prefix):

- `DATABASE_URL` — persistent PostgreSQL connection.
- `NEXORA_LIBRARY_INTEGRATION_KEY` — random shared secret, at least 32 characters.
- `NEXORA_SESSION_PEPPER` — stable random secret, at least 32 characters.
- `NEXORA_OTP_PEPPER` — stable random secret, at least 32 characters.
- `NEXORA_OTP_WEBHOOK_URL` — private HTTPS webhook on Whiskay-Bot.
- `NEXORA_OTP_WEBHOOK_SECRET` — shared webhook signing secret, at least 32 characters.
- `NEXORA_PUBLIC_REGISTRATION_ENABLED=false` until database migration, webhook and end-to-end tests pass.

The session and OTP peppers must be backed up securely and must not be rotated casually: rotation invalidates active sessions or outstanding OTPs. The webhook must validate the SHA-256 signature over the exact raw request body using constant-time comparison and return `{ "accepted": true }` only after the WhatsApp provider accepts the message.

## Database migration

Apply `db/migrations/003_library_identity.sql` once against the Nexora PostgreSQL database. The migration is additive and does not change existing cloud-project registry tables. Do not point Nexora at the Library database or share the Library schema. Provision a dedicated Nexora database before enabling the identity routes.

## Deployment order

1. Provision dedicated persistent PostgreSQL for Nexora Cloud and set `DATABASE_URL`.
2. Set all secrets above in Nexora Cloud Vercel Production/Preview as appropriate.
3. Apply migration 003 using the controlled migration runner.
4. Deploy Nexora Cloud and confirm `/api/v1/health` reports database connected and schema ready; update health checks to include identity tables before launch.
5. Deploy the private Whiskay-Bot OTP webhook and verify signature validation and delivery using an authorized test number.
6. Set Library `NEXORA_CLOUD_URL` and `NEXORA_LIBRARY_INTEGRATION_KEY` to the same Nexora deployment/key.
7. Test registration, login, session expiry/logout, OTP resend/expiry/attempt limits, avatar, and community actions end to end.
8. Only then set Library `NEXORA_PUBLIC_REGISTRATION_ENABLED=true`.

## Current boundary

A source test does not prove database persistence or WhatsApp delivery. Registration must remain disabled until the live checks above pass. Do not bypass OTP, disable SSO, or expose integration/session secrets to browser code.
