#!/usr/bin/env node
import process from 'node:process';
console.log('[NEXORA PREBUILD] Checking Nexora JSON Database runtime.');
if (Number(process.versions.node.split('.')[0]) !== 22) throw new Error(`Node.js 22.x is required; current version is ${process.versions.node}.`);
const isVercel=process.env.VERCEL==='1'||Boolean(process.env.VERCEL_ENV);
if(isVercel) console.log(`[NEXORA PREBUILD] Vercel deployment detected: ${process.env.VERCEL_URL||'request origin will be resolved dynamically'}.`);
for(const key of ['NEXORA_JSON_DATABASE_URL','NEXORA_JSON_DATABASE_WRITE_KEY','NEXORA_VAULT_ENCRYPTION_KEY']) {
 if(!process.env[key]) console.warn(`[NEXORA PREBUILD] ${key} is absent; stateful API will fail closed until configured.`);
}
if(process.env.NEXORA_VAULT_ENCRYPTION_KEY){const key=Buffer.from(process.env.NEXORA_VAULT_ENCRYPTION_KEY,'base64');if(key.length!==32)throw new Error('NEXORA_VAULT_ENCRYPTION_KEY must be base64-encoded 32-byte key.');}
if(process.env.NEXORA_JSON_DATABASE_URL){const url=new URL(process.env.NEXORA_JSON_DATABASE_URL);if(url.protocol!=='https:')throw new Error('NEXORA_JSON_DATABASE_URL must use HTTPS.');}
console.log('[NEXORA PREBUILD] No database provisioning or schema migration runs during build.');
