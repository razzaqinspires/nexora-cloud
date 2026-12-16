import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { isAdmin, sha256 } from '@/lib/auth';
import { findVaultRecord, putVaultRecord } from '@/lib/json-database';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const schema=z.object({name:z.string().trim().min(2).max(80),slug:z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(48),description:z.string().trim().max(300).optional().default(''),environment:z.enum(['development','staging','production']).optional().default('production')});
type Project={name:string;slug:string;description:string;environment:string;status:string};
type ApiKey={projectId:string;keyHash:string;keyPrefix:string;scopes:string[];revokedAt:string|null;lastUsedAt:string|null};
export async function POST(request:Request){
 if(!isAdmin(request))return NextResponse.json({error:'unauthorized'},{status:401});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:'invalid_request',details:parsed.error.flatten()},{status:400});
 try{
  const existing=await findVaultRecord<Project>(r=>r.type==='cloud-project'&&r.payload.slug===parsed.data.slug);
  if(existing)return NextResponse.json({project:{id:existing.id,...existing.payload},existing:true,apiKey:null,message:'Project already exists. API key is not re-issued.'});
  const project=await putVaultRecord<Project>('cloud-project',{...parsed.data,status:'active'});
  const apiKey='nx_live_'+randomBytes(32).toString('hex');
  await putVaultRecord<ApiKey>('project-api-key',{projectId:project.id,keyHash:sha256(apiKey),keyPrefix:apiKey.slice(0,16),scopes:['project:read','metrics:write','storage:write'],revokedAt:null,lastUsedAt:null});
  return NextResponse.json({project:{id:project.id,...project.payload},apiKey,existing:false,warning:'Copy this key now. It is shown only once.'},{status:201});
 }catch(error){console.error('[NEXORA] Project registration failed:',error);return NextResponse.json({error:'storage_unavailable',message:'JSON database is unavailable. No project was registered.'},{status:503});}
}
