import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateProject } from '@/lib/auth';
import { findVaultRecord, putVaultRecord } from '@/lib/json-database';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const schema=z.object({objectKey:z.string().trim().min(1).max(1024),objectName:z.string().trim().min(1).max(255),contentType:z.string().trim().min(1).max(160).default('application/octet-stream'),sizeBytes:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),storageProvider:z.string().trim().min(1).max(80).default('local'),storageLocation:z.string().trim().min(1).max(160).default('local'),checksumSha256:z.string().regex(/^[a-f0-9]{64}$/i).optional(),databaseInstanceId:z.string().uuid().optional()});
type StorageObject={projectId:string;databaseInstanceId:string|null;objectKey:string;objectName:string;contentType:string;sizeBytes:number;storageProvider:string;storageLocation:string;checksumSha256:string|null};
export async function POST(request:Request){
 const project=await authenticateProject(request);if(!project)return NextResponse.json({error:'unauthorized'},{status:401});if(!project.scopes.includes('storage:write'))return NextResponse.json({error:'insufficient_scope',required:'storage:write'},{status:403});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:'invalid_request',details:parsed.error.flatten()},{status:400});
 try{const d=parsed.data;const old=await findVaultRecord<StorageObject>(r=>r.type==='storage-object'&&r.payload.projectId===project.id&&r.payload.objectKey===d.objectKey);const object=await putVaultRecord<StorageObject>('storage-object',{projectId:project.id,databaseInstanceId:d.databaseInstanceId??null,...d,checksumSha256:d.checksumSha256??null},old?.id);return NextResponse.json({ok:true,object:{id:object.id,object_key:d.objectKey,object_name:d.objectName,size_bytes:d.sizeBytes,storage_provider:d.storageProvider,storage_location:d.storageLocation,updated_at:object.updatedAt}},{status:201,headers:{'Cache-Control':'no-store'}});}catch(error){console.error('[NEXORA STORAGE] Object registration failed',error);return NextResponse.json({error:'storage_registry_unavailable'},{status:503});}
}
