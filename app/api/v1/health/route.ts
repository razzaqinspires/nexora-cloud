import { NextResponse } from 'next/server';
import { listVaultRecords } from '@/lib/json-database';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){
 try{
  const base=(process.env.NEXORA_JSON_DATABASE_URL||'').replace(/\\/+$/,'');
  if(!base)throw new Error('NEXORA_JSON_DATABASE_URL_not_configured');
  const upstream=await fetch(`${base}/api/health`,{cache:'no-store',signal:AbortSignal.timeout(8000)});
  const health=await upstream.json().catch(()=>({})) as {writeReady?:boolean};
  if(!upstream.ok||health.writeReady!==true)return NextResponse.json({ok:false,service:'nexora-cloud-control-plane',database:'unavailable_for_writes',storage:'encrypted-git-backed-json',schema:'not_checked',mode:'vercel-serverless',version:'0.6.0',action:'Configure Nexora JSON Database GITHUB_TOKEN and NEXORA_WRITE_KEY before enabling stateful APIs.'},{status:503,headers:{'Cache-Control':'no-store'}});
  const records=await listVaultRecords();
  const required=['cloud-project','project-api-key','member','member-session','member-otp','social-post','social-comment','social-reaction'];
  const available=new Set(records.map(r=>r.type));
  return NextResponse.json({ok:true,service:'nexora-cloud-control-plane',database:'nexora-json-database',storage:'encrypted-git-backed-json',schema:'ready',capabilities:{projectRegistry:available.has('cloud-project'),memberIdentity:available.has('member'),sessions:available.has('member-session'),whatsappOtp:available.has('member-otp'),social:available.has('social-post')},mode:'vercel-serverless',version:'0.6.0',recordTypes:required.filter(type=>available.has(type)).length},{headers:{'Cache-Control':'no-store'}});
 }catch(error){return NextResponse.json({ok:false,service:'nexora-cloud-control-plane',database:'unavailable',schema:'not_checked',version:'0.6.0',error:process.env.NODE_ENV==='production'?'json_database_unavailable':error instanceof Error?error.message:'json_database_unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
