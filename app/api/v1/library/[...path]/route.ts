import { NextRequest, NextResponse } from 'next/server';
import { createHash, createHmac, randomBytes, randomInt, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db } from '@/lib/db';
import type { PoolClient } from 'pg';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const scrypt = promisify(scryptCallback);
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_BODY = 3 * 1024 * 1024;
const noStore = { 'Cache-Control': 'no-store' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });
const pepper = (name: 'NEXORA_SESSION_PEPPER' | 'NEXORA_OTP_PEPPER') => {
  const value = process.env[name];
  if (!value || value.length < 32) throw new Error(name + '_not_configured');
  return value;
};
const digest = (value: string, secret: string) => createHash('sha256').update(secret).update(':').update(value).digest('hex');
function safeEqual(a: string, b: string) {
  const aa = Buffer.from(a); const bb = Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}
function authorized(request: NextRequest) {
  const expected = process.env.NEXORA_LIBRARY_INTEGRATION_KEY || '';
  const supplied = request.headers.get('x-nexora-library-key') || '';
  return expected.length >= 32 && safeEqual(expected, supplied);
}
function sessionToken() { return randomBytes(48).toString('base64url'); }
async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64) as Buffer;
  return 'scrypt$' + salt.toString('base64url') + '$' + key.toString('base64url');
}
async function verifyPassword(password: string, stored: string) {
  const [scheme, saltText, keyText] = stored.split('$');
  if (scheme !== 'scrypt' || !saltText || !keyText) return false;
  const expected = Buffer.from(keyText, 'base64url');
  const actual = await scrypt(password, Buffer.from(saltText, 'base64url'), expected.length) as Buffer;
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
async function readBody(request: NextRequest) {
  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BODY) throw new Error('payload_too_large');
  return JSON.parse(raw || '{}') as Record<string, unknown>;
}
function text(value: unknown, max: number) { return typeof value === 'string' ? value.trim().slice(0, max) : ''; }
function profile(row: Record<string, unknown>) {
  return {
    id: row.id, fullName: row.full_name, username: row.username, whatsapp: row.whatsapp_e164,
    birthDate: row.birth_date, whatsappVerified: Boolean(row.whatsapp_verified_at),
    hasAvatar: Boolean(row.avatar_bytes), status: row.status,
  };
}
async function createSession(memberId: string, executor: Pick<PoolClient, 'query'> = db()) {
  const token = sessionToken();
  await executor.query(
    'INSERT INTO library_member_sessions(member_id,token_hash,expires_at) VALUES($1,$2,$3)',
    [memberId, digest(token, pepper('NEXORA_SESSION_PEPPER')), new Date(Date.now() + SESSION_TTL_MS)]
  );
  return token;
}
async function currentMember(request: NextRequest) {
  const raw = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() || '';
  if (raw.length < 40 || raw.length > 200) return null;
  const result = await db().query(
    `SELECT m.* FROM library_member_sessions s JOIN library_members m ON m.id=s.member_id
     WHERE s.token_hash=$1 AND s.expires_at>NOW() AND m.status <> 'suspended' LIMIT 1`,
    [digest(raw, pepper('NEXORA_SESSION_PEPPER'))]
  );
  if (!result.rowCount) return null;
  await db().query('UPDATE library_member_sessions SET last_seen_at=NOW() WHERE token_hash=$1', [digest(raw, pepper('NEXORA_SESSION_PEPPER'))]);
  return result.rows[0] as Record<string, unknown>;
}
async function rateAllowed(subject: string, event: string, limit: number, minutes: number) {
  const hash = digest(subject, pepper('NEXORA_OTP_PEPPER'));
  const result = await db().query(
    'SELECT COUNT(*)::int AS count FROM library_member_auth_events WHERE subject_hash=$1 AND event_type=$2 AND created_at>NOW()-($3::text || \' minutes\')::interval',
    [hash, event, minutes]
  );
  if ((result.rows[0]?.count ?? 0) >= limit) return false;
  await db().query('INSERT INTO library_member_auth_events(subject_hash,event_type) VALUES($1,$2)', [hash,event]);
  return true;
}
async function sendOtp(phone: string, code: string, challengeId: string) {
  const url = process.env.NEXORA_OTP_WEBHOOK_URL;
  const secret = process.env.NEXORA_OTP_WEBHOOK_SECRET;
  if (!url || !secret || secret.length < 32) throw new Error('whatsapp_otp_provider_not_configured');
  const payload = JSON.stringify({ to: phone, code, expiresInSeconds: 300, challengeId, template: 'nexora_library_verification' });
  const signature = createHmac('sha256', secret).update(payload).digest('hex');
  const response = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-nexora-webhook-signature': signature },
    body: payload, cache: 'no-store', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('whatsapp_otp_delivery_failed');
  const result = await response.json().catch(() => ({})) as { accepted?: boolean };
  if (result.accepted !== true) throw new Error('whatsapp_otp_delivery_not_confirmed');
}
async function route(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  if (!authorized(request)) return json({ error: 'integration_unauthorized' }, 401);
  const path = (await context.params).path.join('/');
  try {
    if (path === 'auth/register' && request.method === 'POST') {
      if (process.env.NEXORA_PUBLIC_REGISTRATION_ENABLED !== 'true') return json({ error: 'registration_disabled' }, 403);
      const body = await readBody(request);
      const fullName = text(body.fullName, 100), username = text(body.username, 24).toLowerCase();
      const whatsapp = text(body.whatsapp, 16), birthDate = text(body.birthDate, 10);
      const password = typeof body.password === 'string' ? body.password : '';
      const confirm = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
      const avatarDataUrl = typeof body.avatarDataUrl === 'string' ? body.avatarDataUrl : '';
      if (fullName.length < 2 || !/^[a-z][a-z0-9]{3,23}$/.test(username) || !/^\+[1-9][0-9]{7,14}$/.test(whatsapp) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || password.length < 12 || password.length > 128 ||
          !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password) || password !== confirm) {
        return json({ error: 'invalid_registration_data' }, 400);
      }
      if (!await rateAllowed(whatsapp, 'register', 3, 60)) return json({ error: 'registration_rate_limited' }, 429);
      let avatarMime: string | null = null, avatarBytes: Buffer | null = null;
      if (avatarDataUrl) {
        const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(avatarDataUrl);
        if (!match) return json({ error: 'invalid_avatar' }, 400);
        avatarMime = match[1]; avatarBytes = Buffer.from(match[2], 'base64');
        if (!avatarBytes.length || avatarBytes.length > 2 * 1024 * 1024) return json({ error: 'avatar_too_large' }, 413);
      }
      const passwordHash = await hashPassword(password);
      const client = await db().connect();
      let token: string;
      try {
        await client.query('BEGIN');
        const inserted = await client.query(
          `INSERT INTO library_members(full_name,username,whatsapp_e164,birth_date,password_hash,avatar_mime,avatar_bytes)
           VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [fullName,username,whatsapp,birthDate,passwordHash,avatarMime,avatarBytes]
        );
        token = await createSession(String(inserted.rows[0].id), client);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally { client.release(); }
      return json({ created: true, sessionToken: token, verificationRequired: true }, 201);
    }
    if (path === 'auth/login' && request.method === 'POST') {
      const body = await readBody(request);
      const username = text(body.username,24).toLowerCase();
      const password = typeof body.password === 'string' ? body.password : '';
      if (!username || !password) return json({ error: 'invalid_credentials' }, 400);
      if (!await rateAllowed(username, 'login', 10, 15)) return json({ error: 'login_rate_limited' }, 429);
      const found = await db().query('SELECT * FROM library_members WHERE username=$1 LIMIT 1',[username]);
      const row = found.rows[0] as Record<string, unknown> | undefined;
      if (!row || row.status === 'suspended' || !await verifyPassword(password,String(row.password_hash || ''))) return json({ error: 'Username atau password tidak sesuai.' }, 401);
      const token = await createSession(String(row.id));
      return json({ sessionToken: token, user: profile(row) });
    }
    if (path === 'auth/me' && request.method === 'GET') {
      const member = await currentMember(request);
      return member ? json({ user: profile(member) }) : json({ error: 'unauthorized' }, 401);
    }
    if (path === 'auth/logout' && request.method === 'POST') {
      const raw = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() || '';
      if (raw) await db().query('DELETE FROM library_member_sessions WHERE token_hash=$1',[digest(raw,pepper('NEXORA_SESSION_PEPPER'))]);
      return json({ loggedOut: true });
    }
    if (path === 'auth/avatar' && request.method === 'GET') {
      const member = await currentMember(request);
      if (!member || !member.avatar_bytes || !member.avatar_mime) return json({ error: 'avatar_not_found' },404);
      return new NextResponse(new Uint8Array(Buffer.from(member.avatar_bytes as Buffer)),{status:200,headers:{'content-type':String(member.avatar_mime),'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
    }
    if (path === 'auth/otp/request' && request.method === 'POST') {
      const member = await currentMember(request);
      if (!member) return json({ error: 'unauthorized' },401);
      if (member.whatsapp_verified_at) return json({ verified: true });
      if (!await rateAllowed(String(member.id),'otp_request',3,30)) return json({ error: 'otp_rate_limited' },429);
      const code = String(randomInt(0,1000000)).padStart(6,'0');
      const codeHash = digest(String(member.id)+':'+code,pepper('NEXORA_OTP_PEPPER'));
      const challenge = await db().query(
        'INSERT INTO library_member_otp_challenges(member_id,code_hash,expires_at) VALUES($1,$2,$3) RETURNING id',
        [member.id,codeHash,new Date(Date.now()+OTP_TTL_MS)]
      );
      try { await sendOtp(String(member.whatsapp_e164),code,String(challenge.rows[0].id)); }
      catch { await db().query('UPDATE library_member_otp_challenges SET consumed_at=NOW() WHERE id=$1',[challenge.rows[0].id]); return json({ error: 'WhatsApp OTP tidak dapat dikirim saat ini.' },503); }
      return json({ sent: true, expiresInSeconds: 300 });
    }
    if (path === 'auth/otp/verify' && request.method === 'POST') {
      const member = await currentMember(request);
      if (!member) return json({ error: 'unauthorized' },401);
      const body = await readBody(request), code = text(body.code,6);
      if (!/^\d{6}$/.test(code)) return json({ error: 'invalid_otp' },400);
      const challenge = await db().query(
        `SELECT id,code_hash,attempts FROM library_member_otp_challenges
         WHERE member_id=$1 AND consumed_at IS NULL AND expires_at>NOW() AND attempts<5
         ORDER BY created_at DESC LIMIT 1`,[member.id]
      );
      if (!challenge.rowCount) return json({ error: 'otp_expired_or_missing' },400);
      const valid = safeEqual(String(challenge.rows[0].code_hash),digest(String(member.id)+':'+code,pepper('NEXORA_OTP_PEPPER')));
      if (!valid) {
        await db().query('UPDATE library_member_otp_challenges SET attempts=attempts+1,consumed_at=CASE WHEN attempts+1>=5 THEN NOW() ELSE consumed_at END WHERE id=$1',[challenge.rows[0].id]);
        return json({ error: 'otp_invalid' },400);
      }
      const client = await db().connect();
      try {
        await client.query('BEGIN');
        await client.query('UPDATE library_member_otp_challenges SET consumed_at=NOW() WHERE id=$1',[challenge.rows[0].id]);
        await client.query("UPDATE library_members SET whatsapp_verified_at=NOW(),status='active',updated_at=NOW() WHERE id=$1",[member.id]);
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK').catch(()=>{}); throw error; }
      finally { client.release(); }
      return json({ verified: true });
    }
    if (path === 'social/posts' && request.method === 'GET') {
      const member = await currentMember(request);
      if (!member) return json({ error: 'unauthorized' },401);
      const result = await db().query(
        `SELECT p.id,p.body,p.media_url,p.created_at,m.username,m.full_name,
         (SELECT COUNT(*)::int FROM library_social_reactions r WHERE r.post_id=p.id) AS likes,
         EXISTS(SELECT 1 FROM library_social_reactions r WHERE r.post_id=p.id AND r.member_id=$1) AS liked
         FROM library_social_posts p JOIN library_members m ON m.id=p.member_id ORDER BY p.created_at DESC LIMIT 50`,[member.id]
      );
      return json({ posts: result.rows });
    }
    if (path === 'social/posts' && request.method === 'POST') {
      const member = await currentMember(request); if (!member) return json({ error:'unauthorized' },401);
      const body = await readBody(request), content = text(body.body,5000), mediaUrl = text(body.mediaUrl,2048);
      if (!content) return json({ error:'post_required' },400);
      if (mediaUrl && !/^https:\/\//i.test(mediaUrl)) return json({ error:'invalid_media_url' },400);
      const created = await db().query('INSERT INTO library_social_posts(member_id,body,media_url) VALUES($1,$2,$3) RETURNING id,body,media_url,created_at',[member.id,content,mediaUrl||null]);
      return json({ post: created.rows[0] },201);
    }
    const reaction = /^social\/posts\/([0-9a-f-]{36})\/like$/.exec(path);
    if (reaction && request.method === 'POST') {
      const member = await currentMember(request); if (!member) return json({ error:'unauthorized' },401);
      const result = await db().query('INSERT INTO library_social_reactions(post_id,member_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING post_id',[reaction[1],member.id]);
      if (!result.rowCount) await db().query('DELETE FROM library_social_reactions WHERE post_id=$1 AND member_id=$2',[reaction[1],member.id]);
      return json({ liked: Boolean(result.rowCount) });
    }
    const comments = /^social\/posts\/([0-9a-f-]{36})\/comments$/.exec(path);
    if (comments && request.method === 'GET') {
      const member = await currentMember(request); if (!member) return json({ error:'unauthorized' },401);
      const result = await db().query('SELECT c.id,c.body,c.created_at,m.username,m.full_name FROM library_social_comments c JOIN library_members m ON m.id=c.member_id WHERE c.post_id=$1 ORDER BY c.created_at ASC LIMIT 100',[comments[1]]);
      return json({ comments: result.rows });
    }
    if (comments && request.method === 'POST') {
      const member = await currentMember(request); if (!member) return json({ error:'unauthorized' },401);
      const body = await readBody(request), content = text(body.body,2000); if (!content) return json({ error:'comment_required' },400);
      const result = await db().query('INSERT INTO library_social_comments(post_id,member_id,body) SELECT $1,$2,$3 WHERE EXISTS(SELECT 1 FROM library_social_posts WHERE id=$1) RETURNING id,body,created_at',[comments[1],member.id,content]);
      if (!result.rowCount) return json({ error:'post_not_found' },404);
      return json({ comment:result.rows[0] },201);
    }
    return json({ error: 'not_found' },404);
  } catch (error) {
    if (error instanceof SyntaxError) return json({ error: 'invalid_json' },400);
    if (error instanceof Error && error.message === 'payload_too_large') return json({ error:'payload_too_large' },413);
    if (error instanceof Error && error.message === 'whatsapp_otp_provider_not_configured') return json({ error:'WhatsApp OTP provider belum dikonfigurasi.' },503);
    console.error('[NEXORA] Library API failure:', error);
    return json({ error:'service_unavailable', message:'Layanan identitas Nexora belum siap atau database tidak tersedia.' },503);
  }
}
export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) { return route(request,context); }
export async function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) { return route(request,context); }
