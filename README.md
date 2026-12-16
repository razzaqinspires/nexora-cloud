# NEXORA CLOUD — Encrypted Git-Backed Control Plane

**Razzaq Ventures · v0.6.0 · Internal / Proprietary**

Nexora Cloud is a stateless Next.js control plane for the Razzaq Ventures ecosystem. It stores application records through the separate Nexora JSON Database API. Every private record is encrypted with AES-256-GCM before it is committed to the public Git repository.

## Runtime stack

- Next.js 16.4.6 / React 19.3.1
- Vercel Functions for application hosting
- Nexora JSON Database for durable versioned JSON records
- GitHub commits for history, auditability and recovery
- AES-256-GCM for record-level confidentiality and integrity
- scrypt password hashing; SHA-256 digests for opaque sessions and OTP challenges

No PostgreSQL, SQLite, Supabase, Docker database, or persistent local filesystem is used by the Nexora Cloud runtime.

## Architecture

Library BFF / Project client
  -> Nexora Cloud API
  -> validate request and authorize scope
  -> decrypt encrypted vault records in server memory
  -> apply a bounded mutation
  -> encrypt every record with AES-256-GCM
  -> Nexora JSON Database HTTPS API
  -> conditional Git blob SHA update
  -> GitHub commit + schema validation workflow

The public repository stores ciphertext envelopes only. The encryption key and write key remain server-side environment secrets. Never expose them through NEXT_PUBLIC variables or client code.

## Setup

Install Node.js 22.x, then install the pinned dependencies:

    npm install

Configure the following variables in the Nexora Cloud Vercel project:

- NEXORA_JSON_DATABASE_URL — HTTPS base URL of Nexora JSON Database.
- NEXORA_JSON_DATABASE_WRITE_KEY — dedicated database API write key.
- NEXORA_VAULT_ENCRYPTION_KEY — base64-encoded 32-byte key.
- NEXORA_VAULT_KEY_VERSION=1.
- NEXORA_ADMIN_TOKEN — high-entropy admin secret.
- NEXORA_LIBRARY_INTEGRATION_KEY — shared only with the Library BFF.
- NEXORA_SESSION_PEPPER and NEXORA_OTP_PEPPER — independent secrets.
- NEXORA_OTP_WEBHOOK_URL and NEXORA_OTP_WEBHOOK_SECRET — private signed Whiskay-Bot webhook.
- NEXORA_PUBLIC_REGISTRATION_ENABLED=false until live acceptance tests pass.

For local development, place these values in an untracked .env.local file. Never commit secrets.

## Commands

    npm run dev
    npm run build
    npm start
    npm test
    npm run lint

## API surface

- GET /api/v1/health
- GET /api/v1/meta
- GET /api/v1/openapi.json
- POST /api/v1/admin/projects
- GET /api/v1/me
- POST /api/v1/metrics/ingest
- GET /api/v1/metrics/summary
- POST /api/v1/storage/objects
- /api/v1/library/auth/*
- /api/v1/library/social/*

## Security and recovery

- Password hashes, session digests, OTP digests, profile data, social content, API keys and telemetry are encrypted before persistence.
- OTP codes are sent through an HMAC-signed private webhook and are not stored in plaintext.
- The vault key must be backed up offline in a secure password manager or encrypted recovery medium. Loss of the key makes all ciphertext unreadable.
- Key rotation requires a versioned migration that can decrypt old envelopes and re-encrypt them using the new key.
- Git history retains old ciphertext. Removing a record from the latest document is not cryptographic erasure.
- Media binaries do not belong in the JSON vault. Use dedicated object storage for photos and videos.

## Capacity and operational limits

This architecture is intentionally low-volume. Each mutation reads and rewrites a single encrypted dataset document using optimistic SHA updates. GitHub API rate limits, Vercel function duration, the 700 KB vault ceiling, and conflict retries constrain throughput. It is not a high-write transactional database. Keep avatar payloads small and move media to object storage before production use.

## Deployment workflow

Changes pushed to the connected GitHub branch trigger a Vercel Preview deployment. Merge approved pull requests to the configured production branch to deploy production. The Nexora JSON Database repository has its own schema-validation workflow; the application deployment must not be considered ready until the database API health, read, conditional write, and subsequent read-back checks pass.

Registration remains disabled until the private WhatsApp webhook and all live tests are verified.

See docs/ARCHITECTURE.md and docs/LIBRARY-MEMBER-INTEGRATION.md.
