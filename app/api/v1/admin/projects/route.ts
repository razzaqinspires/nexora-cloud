import { NextResponse } from 'next/server';
import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { isAdmin, sha256 } from '@/lib/auth';
import { mutateVaultRecords } from '@/lib/json-database';
import type { VaultRecord } from '@/lib/json-database';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const schema=z.object({name:z.string().trim().min(2).max(80),slug:z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(48),description:z.string().trim().max(300).optional().default(''),environment:z.enum(['development','staging','production']).optional().default('production')});
type Project={name:string;slug:string;description:string;environment:string;status:string};
type ApiKey={projectId:string;keyHash:string;keyPrefix:string;scopes:string[];revokedAt:string|null;lastUsedAt:string|null};
type ProjectResult={existing:boolean;project:{id:string;name:string;slug:string;description:string;environment:string;status:string};apiKey:string|null};
export async function POST(request:Request){
 if(!isAdmin(request))return NextResponse.json({error:'unauthorized'},{status:401});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:'invalid_request',details:parsed.error.flatten()},{status:400});
 try{
  const id=randomUUID(),apiKey='nx_live_'+randomBytes(32).toString('hex'),now=new Date().toISOString();
  const result=await mutateVaultRecords<ProjectResult>(records=>{
   const existing=records.find(r=>r.type==='cloud-project'&&(r.payload as Project).slug===parsed.data.slug);
   if(existing)return{records,result:{existing:true,project:{id:existing.id,...existing.payload as Project},apiKey:null}};
   const project:VaultRecord<Project>={id,type:'cloud-project',payload:{...parsed.data,status:'active'},createdAt:now,updatedAt:now};
   const key:VaultRecord<ApiKey>={id:randomUUID(),type:'project-api-key',payload:{projectId:id,keyHash:sha256(apiKey),keyPrefix:apiKey.slice(0,16),scopes:['project:read','metrics:write','storage:write'],revokedAt:null,lastUsedAt:null},createdAt:now,updatedAt:now};
   return{records:[...records,project,key],result:{existing:false,project:{id,...project.payload},apiKey}};
  });
  if(result.existing)return NextResponse.json({...result,message:'Project already exists. API key is not re-issued.'});
  return NextResponse.json({...result,warning:'Copy this key now. It is shown only once.'},{status:201});
 }catch(error){console.error('[NEXORA] Project registration failed:',error);return NextResponse.json({error:'storage_unavailable',message:'JSON database is unavailable. No project was registered.'},{status:503});}
}
