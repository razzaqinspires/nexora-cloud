import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { authenticateProject } from '@/lib/auth';
import { mutateVaultRecords } from '@/lib/json-database';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const schema=z.object({agent:z.string().trim().min(1).max(80).default('nexora-metrics-agent'),databases:z.array(z.object({sourceKey:z.string().trim().min(1).max(160),databaseName:z.string().trim().min(1).max(128),engine:z.enum(['postgresql','mysql','mariadb','mongodb','sqlite','redis','other']).default('postgresql'),provider:z.string().trim().min(1).max(80).default('self-hosted'),location:z.string().trim().min(1).max(120).default('unknown'),sizeBytes:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),openConnections:z.number().int().nonnegative().max(1000000).default(0),totalConnections:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).default(0),metadata:z.record(z.string(),z.unknown()).optional().default({})})).max(100)});
type Metric={projectId:string;sourceKey:string;databaseName:string;engine:string;provider:string;location:string;status:'online'|'offline';sizeBytes:number;openConnections:number;totalConnections:number;lastSeenAt:string;collectedAt:string;metadata:Record<string,unknown>};
type Ingest={projectId:string;agent:string;databaseCount:number;payloadBytes:number;receivedAt:string};
export async function POST(request:Request){
 const project=await authenticateProject(request);if(!project)return NextResponse.json({error:'unauthorized'},{status:401});if(!project.scopes.includes('metrics:write'))return NextResponse.json({error:'insufficient_scope',required:'metrics:write'},{status:403});
 const parsed=schema.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:'invalid_request',details:parsed.error.flatten()},{status:400});
 try{
  const now=new Date().toISOString(),payloadBytes=Buffer.byteLength(JSON.stringify(parsed.data));
  await mutateVaultRecords(records=>{
   const incoming=new Map(parsed.data.databases.map(item=>[item.sourceKey,item]));
   const next=records.filter(r=>!(r.type==='database-metric'&&(r.payload as Metric).projectId===project.id));
   for(const item of parsed.data.databases){const existing=records.find(r=>r.type==='database-metric'&&(r.payload as Metric).projectId===project.id&&(r.payload as Metric).sourceKey===item.sourceKey);next.push({id:existing?.id||randomUUID(),type:'database-metric',payload:{projectId:project.id,...item,status:'online',lastSeenAt:now,collectedAt:now},createdAt:existing?.createdAt||now,updatedAt:now});}
   for(const old of records.filter(r=>r.type==='database-metric'&&(r.payload as Metric).projectId===project.id)){if(!incoming.has((old.payload as Metric).sourceKey)&&Date.parse((old.payload as Metric).lastSeenAt)<Date.now()-180000)next.push({...old,payload:{...(old.payload as Metric),status:'offline',openConnections:0},updatedAt:now});else if(!incoming.has((old.payload as Metric).sourceKey))next.push(old);}
   next.push({id:randomUUID(),type:'metric-ingest',payload:{projectId:project.id,agent:parsed.data.agent,databaseCount:parsed.data.databases.length,payloadBytes,receivedAt:now} satisfies Ingest,createdAt:now,updatedAt:now});
   return{records:next,result:true};
  });
  return NextResponse.json({ok:true,accepted:parsed.data.databases.length,project:project.slug,receivedAt:now},{headers:{'Cache-Control':'no-store'}});
 }catch(error){console.error('[NEXORA METRICS] Ingest failed',error);return NextResponse.json({error:'metrics_ingest_failed'},{status:503});}
}
