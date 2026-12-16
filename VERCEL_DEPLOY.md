# Vercel Deployment — Nexora Cloud v0.6.0

## Architecture

Nexora Cloud is a stateless Next.js application. It uses the separate Nexora JSON Database API for durable records. PostgreSQL, SQLite, Supabase and local persistent database volumes are not part of the runtime.

The Nexora JSON Database project must be deployed separately and expose the private vault dataset API. The GitHub repository stores encrypted ciphertext envelopes only.

## Nexora JSON Database project

Configure the Vercel project linked to razzaqinspires/nexora-json-database:

- GITHUB_TOKEN — fine-grained GitHub token limited to this repository with Contents read/write.
- GITHUB_REPOSITORY_OWNER=razzaqinspires
- GITHUB_REPOSITORY_NAME=nexora-json-database
- GITHUB_BRANCH=main for Production.
- NEXORA_WRITE_KEY — random server-only write credential.

Do not expose GITHUB_TOKEN or NEXORA_WRITE_KEY to browser code. Preview deployments for the encrypted-vault branch must write to that branch, not main.

## Nexora Cloud project

Configure these server-only Vercel variables:

- NEXORA_JSON_DATABASE_URL — production HTTPS API base URL.
- NEXORA_JSON_DATABASE_WRITE_KEY — same value as NEXORA_WRITE_KEY on the database project.
- NEXORA_VAULT_ENCRYPTION_KEY — base64-encoded 32-byte AES key.
- NEXORA_VAULT_KEY_VERSION=1.
- NEXORA_ADMIN_TOKEN.
- NEXORA_LIBRARY_INTEGRATION_KEY.
- NEXORA_SESSION_PEPPER.
- NEXORA_OTP_PEPPER.
- NEXORA_OTP_WEBHOOK_URL.
- NEXORA_OTP_WEBHOOK_SECRET.
- NEXORA_PUBLIC_REGISTRATION_ENABLED=false until end-to-end tests pass.

Use sensitive/encrypted environment variable types for all keys. Never use NEXT_PUBLIC_ prefixes.

## Deploy and verify

1. Merge the Nexora JSON Database schema/API pull request.
2. Add GITHUB_TOKEN and NEXORA_WRITE_KEY to the database project.
3. Deploy the database project and verify GET /api/health and GET /api/v1/datasets/nexora-private-vault.
4. Configure the Cloud project secrets above.
5. Deploy Nexora Cloud from the approved production branch.
6. Verify GET /api/v1/health, project registration, encrypted record write, read-back, SHA conflict retry, and ciphertext-only repository contents.
7. Configure the Library BFF with NEXORA_CLOUD_URL and the same NEXORA_LIBRARY_INTEGRATION_KEY.
8. Deploy and verify the private WhatsApp OTP webhook.
9. Enable public registration only after all acceptance tests pass.

## GitHub token scope

Create a fine-grained personal access token restricted to the nexora-json-database repository. Grant only Contents: Read and write. Add it directly in Vercel Project Settings → Environment Variables as GITHUB_TOKEN for the required environments. Do not paste it into source code, commit it, or send it in chat.
