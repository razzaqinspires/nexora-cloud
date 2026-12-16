import { NextResponse } from 'next/server';
import { listVaultRecords } from '@/lib/json-database';
export const runtime='nodejs';
export const dynamic='force-dynamic';
type Metric={projectId:string;databaseName:string;engine:string;provider:string;location:string;status:string;sizeBytes:number;openConnections:number;lastSeenAt:string};
type Project={name:string;slug:string};
type Ingest={projectId:string;receivedAt:string};
export async function GET(){
 if(process.env.NEXORA_METRICS_PUBLIC!=='true')return NextResponse.json({error:'metrics_endpoint_disabled',message:'Enable only behind private network access or an access gateway.'},{status:404,headers:{'Cache-Control':'no-store'}});
 try{
  const [metrics,objects,projects,ingests]=await Promise.all([listVaultRecords<Metric>('database-metric'),listVaultRecords('storage-object'),listVaultRecords<Project>('cloud-project'),listVaultRecords<Ingest>('metric-ingest')]);
  const now=Date.now(),online=metrics.filter(m=>Date.parse(m.payload.lastSeenAt)>now-180000),totalSizeBytes=metrics.reduce((n,m)=>n+m.payload.sizeBytes,0),byProject=new Map(projects.map(p=>[p.id,p.payload.name]));
  const topDatabases=[...metrics].sort((a,b)=>b.payload.sizeBytes-a.payload.sizeBytes).slice(0,3).map(m=>({...m.payload,projectName:byProject.get(m.payload.projectId)||'Unknown',sizeMB:m.payload.sizeBytes/1048576,status:Date.parse(m.payload.lastSeenAt)>now-180000?'online':'offline'}));
  const latest=[...ingests].sort((a,b)=>b.payload.receivedAt.localeCompare(a.payload.receivedAt))[0];
  return NextResponse.json({ok:true,generatedAt:new Date().toISOString(),totals:{databases:metrics.length,openDatabases:online.length,totalSizeBytes,totalSizeMB:totalSizeBytes/1048576,files:objects.length,lastUpdated:latest?.payload.receivedAt||null},topDatabases,sync:{lastIngest:latest?.payload.receivedAt||null,eventsLast24Hours:ingests.filter(i=>Date.parse(i.payload.receivedAt)>now-86400000).length},freshness:'online means agent reported within the last 3 minutes'},{headers:{'Cache-Control':'no-store, max-age=0'}});
 }catch(error){console.error('[NEXORA METRICS] Summary failed',error);return NextResponse.json({error:'metrics_unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
