import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const routePath='app/api/v1/library/[...path]/route.ts';
assert.ok(existsSync(routePath),'Library identity API route must exist');
const route=readFileSync(routePath,'utf8');
for(const token of ['NEXORA_LIBRARY_INTEGRATION_KEY','NEXORA_SESSION_PEPPER','NEXORA_OTP_PEPPER','NEXORA_OTP_WEBHOOK_URL','NEXORA_OTP_WEBHOOK_SECRET','auth/register','auth/login','auth/me','auth/logout','auth/otp/request','auth/otp/verify','scrypt','timingSafeEqual','library_member_sessions','library_social_posts']) {
 assert.ok(route.includes(token),`missing identity contract: ${token}`);
}
const migration=readFileSync('db/migrations/003_library_identity.sql','utf8');
for(const table of ['library_members','library_member_sessions','library_member_otp_challenges','library_member_auth_events','library_social_posts','library_social_comments','library_social_reactions']) assert.ok(migration.includes(table),`missing migration table: ${table}`);
assert.ok(!route.includes('NEXT_PUBLIC_NEXORA'),'integration secrets must never be public');
console.log('PASS: Nexora Library identity routes, secret boundaries, OTP controls, sessions, and social schema are present.');
console.log('NOTE: This is a source-contract test; database, WhatsApp delivery and live login require deployment verification.');
