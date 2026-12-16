# Nexora Cloud — Library Member Identity Integration (v0.6.0)

## API surface

The Library calls Nexora Cloud only through its same-origin BFF at /api/nexora/*. Every upstream request must carry x-nexora-library-key; member session tokens are returned only to the BFF and must never be logged.

- POST /api/v1/library/auth/register — create member and issue a seven-day opaque session.
- POST /api/v1/library/auth/login — verify scrypt password hash and issue session.
- GET /api/v1/library/auth/me — resolve current member.
- POST /api/v1/library/auth/logout — revoke current session.
- GET /api/v1/library/auth/avatar — return authenticated member avatar.
- POST /api/v1/library/auth/otp/request — create a five-minute WhatsApp challenge.
- POST /api/v1/library/auth/otp/verify — verify a challenge, limited to five attempts.
- GET|POST /api/v1/library/social/posts — authenticated member feed.
- POST /api/v1/library/social/posts/:id/like — toggle like.
- GET|POST /api/v1/library/social/posts/:id/comments — list/create comments.

## Server-side environment

Set only in Nexora Cloud Vercel project:
- NEXORA_JSON_DATABASE_URL — HTTPS base URL of the separate JSON Database deployment.
- NEXORA_JSON_DATABASE_WRITE_KEY — dedicated write key for the private vault API.
- NEXORA_VAULT_ENCRYPTION_KEY — base64-encoded 32-byte AES-256-GCM key.
- NEXORA_VAULT_KEY_VERSION=1 — active key version.
- NEXORA_LIBRARY_INTEGRATION_KEY — shared server-to-server key with Library.
- NEXORA_SESSION_PEPPER and NEXORA_OTP_PEPPER — independent random secrets.
- NEXORA_OTP_WEBHOOK_URL and NEXORA_OTP_WEBHOOK_SECRET — private signed Whiskay-Bot endpoint.
- NEXORA_PUBLIC_REGISTRATION_ENABLED=false until all live checks pass.

## Persistence and encryption

Member records, password hashes, sessions, OTP hashes, auth-rate events, posts, comments, reactions, project API keys, project metadata, metrics, and storage metadata are encrypted in the Nexora Cloud process before being written to the nexora-private-vault dataset. The repository contains ciphertext envelopes only.

Passwords are stored as scrypt hashes inside encrypted records. Session tokens are opaque random values; only their peppered SHA-256 digests are stored. OTP values are never stored in plaintext; only a digest is persisted and the code is delivered over the signed private webhook.

## Deployment order

1. Merge and deploy the encrypted-vault schema/API change in nexora-json-database.
2. Configure its server-side write key and verify its health and dataset read/write.
3. Configure all Nexora Cloud environment variables, including the same vault URL/write key and a separately generated 32-byte encryption key.
4. Deploy Nexora Cloud and confirm /api/v1/health reads the vault successfully.
5. Implement and deploy the private Whiskay-Bot OTP webhook. It must verify HMAC-SHA256 over the exact raw body using constant-time comparison and return accepted true only after the provider confirms delivery.
6. Configure Library NEXORA_CLOUD_URL and the same NEXORA_LIBRARY_INTEGRATION_KEY.
7. Test registration, duplicate prevention, login, session expiry/logout, OTP resend/expiry/attempt limits, avatar, posts, likes, comments, project registry, metrics and object metadata.
8. Only then enable public registration.

## Storage boundary

Git is not a transactional relational database. The adapter uses conditional Git SHA updates and bounded retries, but write throughput is limited by GitHub API rate limits and a single versioned dataset document. This is a low-volume control-plane store, not a media store. Avatar payloads and other large binary assets must be moved to object storage before production scale; the JSON vault has a strict document size limit. Registration remains disabled until the size and concurrency constraints are tested.
