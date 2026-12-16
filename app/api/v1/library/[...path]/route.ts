import { NextRequest, NextResponse } from 'next/server';
import { createHash, createHmac, randomBytes, randomInt, scrypt as scryptCallback, timingSafeEqual, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { findVaultRecord, listVaultRecords, mutateVaultRecords, putVaultRecord } from '@/lib/json-database';
import type { VaultRecord } from '@/lib/json-database';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const scrypt = promisify(scryptCallback);
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_BODY = 3 * 1024 * 1024;
const noStore = { 'Cache-Control': 'no-store' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });
type Member = { fullName:string; username:string; whatsappE164:string; birthDate:string; passwordHash:string; avatarMime:string|null; avatarBase64:string|null; whatsappVerifiedAt:string|null; status:'pending_verification'|'active'|'suspended' };
type Session = { memberId:string; tokenHash:string; expiresAt:string; lastSeenAt:string };
type Otp = { memberId:string; codeHash:string; expiresAt:string; attempts:number; consumedAt:string|null };
type AuthEvent = { subjectHash:string; eventType:string; createdAt:string };
type Post = { memberId:string; body:string; mediaUrl:string|null };
type Comment = { postId:string; memberId:string; body:string };
type Reaction = { postId:string; memberId:string };
const pepper = (name:'NEXORA_SESSION_PEPPER'|'NEXORA_OTP_PEPPER') => {
  const value=process.env[name]; if(!value||value.length<32) throw new Error(name+'_not_configured'); return value;
};
const digest=(value:string,secret:string)=>createHash('sha256').update(secret).update(':').update(value).digest('hex');
function safeEqual(a:string,b:string){const aa=Buffer.from(a),bb=Buffer.from(b);return aa.length===bb.length&&timingSafeEqual(aa,bb);}
function authorized(request:NextRequest){const expected=process.env.NEXORA_LIBRARY_INTEGRATION_KEY||'';const supplied=request.headers.get('x-nexora-library-key')||'';return expected.length>=32&&safeEqual(expected,supplied);}
function sessionToken(){return randomBytes(48).toString('base64url');}
async function hashPassword(password:string){const salt=randomBytes(16);const key=await scrypt(password,salt,64) as Buffer;return 'scrypt$'+salt.toString('base64url')+'$'+key.toString('base64url');}
async function verifyPassword(password:string,stored:string){const [scheme,saltText,keyText]=stored.split('$');if(scheme!=='scrypt'||!saltText||!keyText)return false;const expected=Buffer.from(keyText,'base64url');const actual=await scrypt(password,Buffer.from(saltText,'base64url'),expected.length) as Buffer;return actual.length===expected.length&&timingSafeEqual(actual,expected);}
async function readBody(request:NextRequest){const raw=await request.text();if(Buffer.byteLength(raw)>MAX_BODY)throw new Error('payload_too_large');return JSON.parse(raw||'{}') as Record<string,unknown>;}
function text(value:unknown,max:number){return typeof value==='string'?value.trim().slice(0,max):'';}
function profile(row:VaultRecord<Member>){const m=row.payload;return{id:row.id,fullName:m.fullName,username:m.username,whatsapp:m.whatsappE164,birthDate:m.birthDate,whatsappVerified:Boolean(m.whatsappVerifiedAt),hasAvatar:Boolean(m.avatarBase64),status:m.status};}
async function rateAllowed(subject:string,event:string,limit:number,minutes:number){
 const subjectHash=digest(subject,pepper('NEXORA_OTP_PEPPER'));const cutoff=Date.now()-minutes*60_000;
 return mutateVaultRecords(records=>{
  const events=records.filter(r=>r.type==='member-auth-event'&&(r.payload as AuthEvent).subjectHash===subjectHash&&(r.payload as AuthEvent).eventType===event&&(Date.parse((r.payload as AuthEvent).createdAt)>cutoff));
  if(events.length>=limit)return{records,result:false};
  const now=new Date().toISOString();return{records:[...records,{id:randomUUID(),type:'member-auth-event',payload:{subjectHash,eventType:event,createdAt:now},createdAt:now,updatedAt:now}],result:true};
 });
}
async function createSession(memberId:string){const token=sessionToken();const now=new Date().toISOString();await putVaultRecord<Session>('member-session',{memberId,tokenHash:digest(token,pepper('NEXORA_SESSION_PEPPER')),expiresAt:new Date(Date.now()+SESSION_TTL_MS).toISOString(),lastSeenAt:now});return token;}
async function currentMember(request:NextRequest){
 const raw=request.headers.get('authorization')?.replace(/^Bearer\s+/i,'').trim()||'';if(raw.length<40||raw.length>200)return null;
 const tokenHash=digest(raw,pepper('NEXORA_SESSION_PEPPER'));const session=await findVaultRecord<Session>(r=>r.type==='member-session'&&r.payload.tokenHash===tokenHash&&Date.parse(r.payload.expiresAt)>Date.now());if(!session)return null;
 const member=await findVaultRecord<Member>(r=>r.type==='member'&&r.id===session.payload.memberId&&r.payload.status!=='suspended');if(!member)return null;
 if(Date.now()-Date.parse(session.payload.lastSeenAt)>5*60_000)await putVaultRecord<Session>('member-session',{...session.payload,lastSeenAt:new Date().toISOString()},session.id);return member;
}
async function sendOtp(phone:string,code:string,challengeId:string){
 const url=process.env.NEXORA_OTP_WEBHOOK_URL,secret=process.env.NEXORA_OTP_WEBHOOK_SECRET;if(!url||!secret||secret.length<32)throw new Error('whatsapp_otp_provider_not_configured');
 const payload=JSON.stringify({to:phone,code,expiresInSeconds:300,challengeId,template:'nexora_library_verification'});const signature=createHmac('sha256',secret).update(payload).digest('hex');
 const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-nexora-webhook-signature':signature},body:payload,cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error('whatsapp_otp_delivery_failed');const result=await response.json().catch(()=>({})) as {accepted?:boolean};if(result.accepted!==true)throw new Error('whatsapp_otp_delivery_not_confirmed');
}
async function route(request:NextRequest,context:{params:Promise<{path:string[]}>}){
 if(!authorized(request))return json({error:'integration_unauthorized'},401);
 const path=(await context.params).path.join('/');
 try{
  if(path==='auth/register'&&request.method==='POST'){
   if(process.env.NEXORA_PUBLIC_REGISTRATION_ENABLED!=='true')return json({error:'registration_disabled'},403);
   const body=await readBody(request),fullName=text(body.fullName,100),username=text(body.username,24).toLowerCase(),whatsapp=text(body.whatsapp,16),birthDate=text(body.birthDate,10);
   const password=typeof body.password==='string'?body.password:'',confirm=typeof body.confirmPassword==='string'?body.confirmPassword:'',avatarDataUrl=typeof body.avatarDataUrl==='string'?body.avatarDataUrl:'';
   if(fullName.length<2||!/^[a-z][a-z0-9]{3,23}$/.test(username)||!/^\+[1-9][0-9]{7,14}$/.test(whatsapp)||!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)||password.length<12||password.length>128||!/[a-z]/.test(password)||!/[A-Z]/.test(password)||!/[0-9]/.test(password)||!/[^A-Za-z0-9]/.test(password)||password!==confirm)return json({error:'invalid_registration_data'},400);
   if(!await rateAllowed(whatsapp,'register',3,60))return json({error:'registration_rate_limited'},429);
   let avatarMime:string|null=null,avatarBase64:string|null=null;if(avatarDataUrl){const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(avatarDataUrl);if(!match)return json({error:'invalid_avatar'},400);const bytes=Buffer.from(match[2],'base64');if(!bytes.length||bytes.length>96*1024)return json({error:'avatar_too_large'},413);avatarMime=match[1];avatarBase64=bytes.toString('base64');}
   const passwordHash=await hashPassword(password),memberId=randomUUID(),token=sessionToken(),now=new Date().toISOString();
   const created=await mutateVaultRecords(records=>{
    if(records.some(r=>r.type==='member'&&((r.payload as Member).username===username||(r.payload as Member).whatsappE164===whatsapp)))return{records,result:false};
    const memberRecord:VaultRecord<Member>={id:memberId,type:'member',payload:{fullName,username,whatsappE164:whatsapp,birthDate,passwordHash,avatarMime,avatarBase64,whatsappVerifiedAt:null,status:'pending_verification'},createdAt:now,updatedAt:now};
    const sessionRecord:VaultRecord<Session>={id:randomUUID(),type:'member-session',payload:{memberId,tokenHash:digest(token,pepper('NEXORA_SESSION_PEPPER')),expiresAt:new Date(Date.now()+SESSION_TTL_MS).toISOString(),lastSeenAt:now},createdAt:now,updatedAt:now};
    return{records:[...records,memberRecord,sessionRecord],result:true};
   });
   if(!created)return json({error:'username_or_whatsapp_already_registered'},409);
   return json({created:true,sessionToken:token,verificationRequired:true},201);
  }
  if(path==='auth/login'&&request.method==='POST'){
   const body=await readBody(request),username=text(body.username,24).toLowerCase(),password=typeof body.password==='string'?body.password:'';if(!username||!password)return json({error:'invalid_credentials'},400);
   if(!await rateAllowed(username,'login',10,15))return json({error:'login_rate_limited'},429);
   const row=await findVaultRecord<Member>(r=>r.type==='member'&&r.payload.username===username);if(!row||row.payload.status==='suspended'||!await verifyPassword(password,row.payload.passwordHash))return json({error:'Username atau password tidak sesuai.'},401);
   return json({sessionToken:await createSession(row.id),user:profile(row)});
  }
  if(path==='auth/me'&&request.method==='GET'){const member=await currentMember(request);return member?json({user:profile(member)}):json({error:'unauthorized'},401);}
  if(path==='auth/logout'&&request.method==='POST'){const raw=request.headers.get('authorization')?.replace(/^Bearer\s+/i,'').trim()||'';if(raw){const hash=digest(raw,pepper('NEXORA_SESSION_PEPPER'));await mutateVaultRecords(records=>({records:records.filter(r=>r.type!=='member-session'||(r.payload as Session).tokenHash!==hash),result:true}));}return json({loggedOut:true});}
  if(path==='auth/avatar'&&request.method==='GET'){const member=await currentMember(request);if(!member||!member.payload.avatarBase64||!member.payload.avatarMime)return json({error:'avatar_not_found'},404);return new NextResponse(new Uint8Array(Buffer.from(member.payload.avatarBase64,'base64')),{status:200,headers:{'content-type':member.payload.avatarMime,'cache-control':'private, no-store','x-content-type-options':'nosniff'}});}
  if(path==='auth/otp/request'&&request.method==='POST'){
   const member=await currentMember(request);if(!member)return json({error:'unauthorized'},401);if(member.payload.whatsappVerifiedAt)return json({verified:true});if(!await rateAllowed(member.id,'otp_request',3,30))return json({error:'otp_rate_limited'},429);
   const code=String(randomInt(0,1000000)).padStart(6,'0'),codeHash=digest(member.id+':'+code,pepper('NEXORA_OTP_PEPPER')),challenge=await putVaultRecord<Otp>('member-otp',{memberId:member.id,codeHash,expiresAt:new Date(Date.now()+OTP_TTL_MS).toISOString(),attempts:0,consumedAt:null});
   try{await sendOtp(member.payload.whatsappE164,code,challenge.id);}catch{await putVaultRecord<Otp>('member-otp',{...challenge.payload,consumedAt:new Date().toISOString()},challenge.id);return json({error:'WhatsApp OTP tidak dapat dikirim saat ini.'},503);}
   return json({sent:true,expiresInSeconds:300});
  }
  if(path==='auth/otp/verify'&&request.method==='POST'){
   const member=await currentMember(request);if(!member)return json({error:'unauthorized'},401);const body=await readBody(request),code=text(body.code,6);if(!/^\d{6}$/.test(code))return json({error:'invalid_otp'},400);
   const challenge=(await listVaultRecords<Otp>('member-otp')).filter(r=>r.payload.memberId===member.id&&!r.payload.consumedAt&&Date.parse(r.payload.expiresAt)>Date.now()&&r.payload.attempts<5).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];if(!challenge)return json({error:'otp_expired_or_missing'},400);
   if(!safeEqual(challenge.payload.codeHash,digest(member.id+':'+code,pepper('NEXORA_OTP_PEPPER')))){await putVaultRecord<Otp>('member-otp',{...challenge.payload,attempts:challenge.payload.attempts+1,consumedAt:challenge.payload.attempts+1>=5?new Date().toISOString():null},challenge.id);return json({error:'otp_invalid'},400);}
   await putVaultRecord<Otp>('member-otp',{...challenge.payload,consumedAt:new Date().toISOString()},challenge.id);await putVaultRecord<Member>('member',{...member.payload,whatsappVerifiedAt:new Date().toISOString(),status:'active'},member.id);return json({verified:true});
  }
  if(path==='social/posts'&&request.method==='GET'){
   const member=await currentMember(request);if(!member)return json({error:'unauthorized'},401);const [posts,members,reactions]=await Promise.all([listVaultRecords<Post>('social-post'),listVaultRecords<Member>('member'),listVaultRecords<Reaction>('social-reaction')]);const byId=new Map(members.map(m=>[m.id,m.payload]));
   return json({posts:posts.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,50).map(p=>({id:p.id,body:p.payload.body,media_url:p.payload.mediaUrl,created_at:p.createdAt,username:byId.get(p.payload.memberId)?.username,full_name:byId.get(p.payload.memberId)?.fullName,likes:reactions.filter(r=>r.payload.postId===p.id).length,liked:reactions.some(r=>r.payload.postId===p.id&&r.payload.memberId===member.id)}))});
  }
  if(path==='social/posts'&&request.method==='POST'){const member=await currentMember(request);if(!member)return json({error:'unauthorized'},401);const body=await readBody(request),content=text(body.body,5000),mediaUrl=text(body.mediaUrl,2048);if(!content)return json({error:'post_required'},400);if(mediaUrl&&!/^https:\/\//i.test(mediaUrl))return json({error:'invalid_media_url'},400);const post=await putVaultRecord<Post>('social-post',{memberId:member.id,body:content,mediaUrl:mediaUrl||null});return json({post:{id:post.id,body:content,media_url:mediaUrl||null,created_at:post.createdAt}},201);}
  const reaction=/^social\/posts\/([0-9a-f-]{36})\/like$/.exec(path);
  if(reaction&&request.method==='POST'){const member=await currentMember(request);if(!member)return json({error:'unauthorized'},401);const key=member.id+':'+reaction[1];const liked=await mutateVaultRecords(records=>{const exists=records.some(r=>r.type==='social-reaction'&&(r.payload as Reaction).postId===reaction[1]&&(r.payload as Reaction).memberId===member.id);const next=exists?records.filter(r=>!(r.type==='social-reaction'&&(r.payload as Reaction).postId===reaction[1]&&(r.payload as Reaction).memberId===member.id)):[...records,{id:randomUUID(),type:'social-reaction',payload:{postId:reaction[1],memberId:member.id},createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}];return{records:next,result:!exists};});return json({liked});}
  const comments=/^social\/posts\/([0-9a-f-]{36})\/comments$/.exec(path);
  if(comments&&request.method==='GET'){const member=await currentMember(request);if(!member)return json({error:'unauthorized'},401);const [items,members]=await Promise.all([listVaultRecords<Comment>('social-comment'),listVaultRecords<Member>('member')]);const byId=new Map(members.map(m=>[m.id,m.payload]));return json({comments:items.filter(c=>c.payload.postId===comments[1]).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).slice(0,100).map(c=>({id:c.id,body:c.payload.body,created_at:c.createdAt,username:byId.get(c.payload.memberId)?.username,full_name:byId.get(c.payload.memberId)?.fullName}))});}
  if(comments&&request.method==='POST'){const member=await currentMember(request);if(!member)return json({error:'unauthorized'},401);const body=await readBody(request),content=text(body.body,2000);if(!content)return json({error:'comment_required'},400);const exists=await findVaultRecord<Post>(r=>r.type==='social-post'&&r.id===comments[1]);if(!exists)return json({error:'post_not_found'},404);const comment=await putVaultRecord<Comment>('social-comment',{postId:comments[1],memberId:member.id,body:content});return json({comment:{id:comment.id,body:content,created_at:comment.createdAt}},201);}
  return json({error:'not_found'},404);
 }catch(error){if(error instanceof SyntaxError)return json({error:'invalid_json'},400);if(error instanceof Error&&error.message==='payload_too_large')return json({error:'payload_too_large'},413);if(error instanceof Error&&error.message==='whatsapp_otp_provider_not_configured')return json({error:'WhatsApp OTP provider belum dikonfigurasi.'},503);console.error('[NEXORA] Library API failure:',error);return json({error:'service_unavailable',message:'Layanan identitas Nexora belum siap atau penyimpanan JSON tidak tersedia.'},503);}
}
export async function GET(request:NextRequest,context:{params:Promise<{path:string[]}>}){return route(request,context);}
export async function POST(request:NextRequest,context:{params:Promise<{path:string[]}>}){return route(request,context);}
