import { NextResponse } from 'next/server';
import { listVaultRecords } from '@/lib/json-database';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){
 try{
  const records=await listVaultRecords();
  const required=['cloud-project','project-api-key','member','member-session','member-otp','social-post','social-comment','social-reaction'];
  const available=new Set(records.map(r=>r.type));
  return NextResponse.json({ok:true,service:'nexora-cloud-control-plane',database:'nexora-json-database',storage:'encrypted-git-backed-json',schema:'ready',capabilities:{projectRegistry:available.has('cloud-project'),memberIdentity:available.has('member'),sessions:available.has('member-session'),whatsappOtp:available.has('member-otp'),social:available.has('social-post')},mode:process.env.VERCEL?'vercel-serverless':'node-server',version:'0.6.0',recordTypes:required.filter(type=>available.has(type)).length},{headers:{'Cache-Control':'no-store'}});
 }catch(error){return NextResponse.json({ok:false,service:'nexora-cloud-control-plane',database:'unavailable',schema:'not_checked',version:'0.6.0',error:process.env.NODE_ENV==='production'?'json_database_unavailable':error instanceof Error?error.message:'json_database_unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
