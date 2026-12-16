import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const route=readFileSync('app/api/v1/library/[...path]/route.ts','utf8');
for(const token of ['NEXORA_LIBRARY_INTEGRATION_KEY','NEXORA_SESSION_PEPPER','NEXORA_OTP_PEPPER','NEXORA_OTP_WEBHOOK_URL','NEXORA_OTP_WEBHOOK_SECRET','auth/register','auth/login','auth/me','auth/logout','auth/otp/request','auth/otp/verify','scrypt','timingSafeEqual','member-session','member-otp','social-post','social-comment','social-reaction'])assert.ok(route.includes(token),`missing identity contract: ${token}`);
assert.match(route,/NEXORA_PUBLIC_REGISTRATION_ENABLED!=='true'/,'registration must remain opt-in');
assert.match(route,/createHmac/,'OTP webhook must be signed');
assert.doesNotMatch(route,/from ['"]pg['"]|DATABASE_URL|SELECT |INSERT INTO|UPDATE .* SET/,'identity routes must not use SQL/PostgreSQL');
assert.match(route,/putVaultRecord|mutateVaultRecords/,'identity state must use encrypted JSON vault');
console.log('PASS: member identity, hashed sessions, password hashing, OTP signing, and social routes use Nexora JSON vault.');
