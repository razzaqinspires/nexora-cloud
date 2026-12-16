import { createHash, timingSafeEqual } from 'node:crypto';
import { findVaultRecord, putVaultRecord } from '@/lib/json-database';
type Project={slug:string;name:string;description:string;environment:string;status:string};
type ApiKey={projectId:string;keyHash:string;keyPrefix:string;scopes:string[];revokedAt:string|null;lastUsedAt:string|null};
export function sha256(value:string){return createHash('sha256').update(value).digest('hex');}
function safeEqual(a:string,b:string){const aa=Buffer.from(a),bb=Buffer.from(b);return aa.length===bb.length&&timingSafeEqual(aa,bb);}
export function isAdmin(request:Request){const configured=process.env.NEXORA_ADMIN_TOKEN||'',supplied=request.headers.get('x-nexora-admin-token')||'';return configured.length>=32&&safeEqual(configured,supplied);}
export async function authenticateProject(request:Request){
 const raw=request.headers.get('authorization')?.replace(/^Bearer\\s+/i,'').trim();if(!raw||!raw.startsWith('nx_live_'))return null;
 const key=await findVaultRecord<ApiKey>(r=>r.type==='project-api-key'&&r.payload.keyHash===sha256(raw)&&!r.payload.revokedAt);if(!key)return null;
 const project=await findVaultRecord<Project>(r=>r.type==='cloud-project'&&r.id===key.payload.projectId&&r.payload.status==='active');if(!project)return null;
 if(!key.payload.lastUsedAt||Date.now()-Date.parse(key.payload.lastUsedAt)>5*60_000)await putVaultRecord<ApiKey>('project-api-key',{...key.payload,lastUsedAt:new Date().toISOString()},key.id);
 return{id:project.id,slug:project.payload.slug,name:project.payload.name,description:project.payload.description,environment:project.payload.environment,status:project.payload.status,key_id:key.id,scopes:key.payload.scopes};
}
