# Nexora Cloud Architecture — v0.6.0

## Runtime model

Nexora Cloud is a stateless Next.js control plane. It does not run PostgreSQL, SQLite, Supabase, Docker, or a local persistent volume.

- Application: Next.js 16 on Vercel Functions.
- Durable record store: the separate razzaqinspires/nexora-json-database repository.
- Write path: server-side HTTPS API request with a dedicated write key and optimistic Git blob SHA.
- Confidentiality: every private record is serialized and encrypted with AES-256-GCM before the API request. Git stores ciphertext envelopes only.
- Key custody: the 32-byte vault key, JSON Database write key, integration secrets, session pepper, and OTP pepper exist only as server-side encrypted environment variables.
- Version history: successful writes create Git commits; the database repository validation workflow checks dataset schema and integrity.

## Data flow

1. A trusted Library BFF or project client calls Nexora Cloud.
2. Nexora Cloud authenticates the request and validates its payload.
3. The service applies the mutation to the decrypted in-memory record set.
4. Every record is encrypted independently with AES-256-GCM and authenticated additional data binding the record ID and key version.
5. Nexora Cloud reads the current dataset SHA and submits a conditional update.
6. On a SHA conflict, it reloads, reapplies the mutation and retries a bounded number of times.
7. The JSON Database API commits the new ciphertext document to GitHub.
8. The resulting commit becomes the durable revision.

## Dataset

The nexora-private-vault dataset stores a single versioned collection of encrypted envelopes. Its public schema accepts only opaque record ID, cipher algorithm and key version, random IV, ciphertext, authentication tag, and timestamps. No plaintext profile, password hash, session token, OTP, API key, webhook secret, or personal information is allowed in that file.

## Security requirements

- Do not expose any secret through NEXT_PUBLIC_*, client bundles, logs, or error responses.
- Use HTTPS for both Vercel services.
- Use high-entropy independent secrets; keep an offline encrypted recovery copy of the vault key.
- Do not rotate the vault key without a versioned re-encryption migration.
- Keep registration disabled until OTP delivery and full end-to-end tests pass.
- Public repository history retains previous ciphertext revisions. Deletion from the latest dataset is not cryptographic erasure; use key rotation/cryptographic erasure policy for sensitive records.
- The Git-backed adapter is suitable for low-volume control-plane and personal-library metadata, not high-throughput transactional workloads or large binary media. Store media bytes in separate object storage and keep only metadata here.

## Operational limits

This is a Git-backed document store, not a relational database. Each write updates the versioned dataset document. Concurrent writes use optimistic SHA retries, but throughput and dataset size are constrained by GitHub Contents API and Vercel function limits. The adapter enforces a 700 KB serialized document ceiling and bounded conflict retries. Monitor commit frequency, document size, API rate limits, and retry exhaustion.

## Endpoints

- GET /api/v1/health — live read test against Nexora JSON Database.
- GET /api/v1/meta — deployment origin and API metadata.
- GET /api/v1/openapi.json — OpenAPI contract.
- POST /api/v1/admin/projects — register project and issue one-time API key.
- GET /api/v1/me — validate project API key.
- POST /api/v1/metrics/ingest and GET /api/v1/metrics/summary — encrypted telemetry metadata.
- /api/v1/library/* — member identity, sessions, OTP and social records.
- POST /api/v1/storage/objects — register object metadata; does not upload file bytes.
