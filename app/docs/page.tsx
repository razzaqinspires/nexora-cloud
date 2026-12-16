import { headers } from 'next/headers';
import { resolvePublicOrigin } from '@/lib/public-origin';

export const dynamic = 'force-dynamic';

export default async function Docs() {
  const incoming = await headers();
  const origin = resolvePublicOrigin(undefined, incoming.get('x-forwarded-host') || incoming.get('host') || undefined, incoming.get('x-forwarded-proto') || undefined);
  const api = `${origin}/api/v1`;
  return <main className="docs shell">
    <nav><a className="brand" href="/"><span className="mark">N</span><span>NEXORA <b>CLOUD</b></span></a><span className="navtag">DEVELOPER DOCUMENTATION</span></nav>
    <p className="eyebrow">API REFERENCE / V1</p><h1>Connect your projects.</h1>
    <p className="intro">Nexora Cloud adalah control plane stateless. Data persisten disimpan melalui Nexora JSON Database dan dienkripsi AES-256-GCM sebelum dikirim ke repository Git. Origin preview dan production diselesaikan dari deployment aktif.</p>
    <section><h2>Live deployment URLs</h2><pre>Origin: {origin}{'\n'}API base: {api}{'\n'}OpenAPI: {api}/openapi.json{'\n'}Health: {api}/health{'\n'}Metadata: {api}/meta</pre><p>Backend proyek lain harus memakai API base URL dari environment server mereka.</p></section>
    <section><h2>1. Check deployment metadata</h2><pre>{`curl "${api}/meta"`}</pre><p>Endpoint meta menampilkan base URL deployment, dokumentasi, OpenAPI spec, versi, dan mode runtime tanpa membocorkan rahasia.</p></section>
    <section><h2>2. Create a project (admin only)</h2><pre>{`curl -X POST "${api}/admin/projects" \\
  -H "Content-Type: application/json" \\
  -H "x-nexora-admin-token: $NEXORA_ADMIN_TOKEN" \\
  -d '{"name":"Whiskay Bot","slug":"whiskay-bot","description":"WhatsApp automation","environment":"production"}'`}</pre><p>Slug dipakai sebagai idempotency key. Jika proyek sudah terdaftar, API mengembalikan proyek yang ada tanpa menerbitkan API key kedua.</p></section>
    <section><h2>3. Verify project credentials</h2><pre>{`curl "${api}/me" \\
  -H "Authorization: Bearer $NEXORA_PROJECT_API_KEY"`}</pre></section>
    <section><h2>4. Node.js integration</h2><pre>{`const base = process.env.NEXORA_CLOUD_URL;
const key = process.env.NEXORA_PROJECT_API_KEY;
if (!base || !key) throw new Error("Nexora credentials are missing");
const response = await fetch(new URL("/api/v1/me", base), {
  headers: { Authorization: \`Bearer \${key}\` },
  signal: AbortSignal.timeout(8000),
});
if (!response.ok) throw new Error(\`Nexora API failed: \${response.status}\`);
const { project } = await response.json();
console.log(project.slug);`}</pre><p>Simpan key hanya di backend, secret manager, atau environment server. Jangan gunakan NEXT_PUBLIC_ untuk API key privat.</p></section>
    <section><h2>5. Encrypted Git-backed persistence</h2><p>Set NEXORA_JSON_DATABASE_URL, NEXORA_JSON_DATABASE_WRITE_KEY, NEXORA_VAULT_ENCRYPTION_KEY, dan NEXORA_VAULT_KEY_VERSION pada server Nexora Cloud. Kunci AES-256-GCM harus berisi 32 byte dan tidak boleh masuk repository atau client bundle. Nexora Cloud menulis ciphertext ke dataset nexora-private-vault menggunakan conditional Git SHA updates.</p><p>Git-backed storage cocok untuk metadata dan control-plane ber-volume rendah, bukan transaksi berfrekuensi tinggi atau file media besar. Avatar dibatasi ukuran payload; foto/video harus menggunakan object storage.</p></section>
    <section><h2>6. OpenAPI and machine-readable documentation</h2><p>OpenAPI JSON: <a href={`${api}/openapi.json`}>{api}/openapi.json</a>. The specification is generated from the active deployment origin.</p></section>
    <section><h2>7. Library Member Identity API</h2><p>API anggota berada di bawah <code>/api/v1/library/*</code> dan hanya menerima request dari backend Library tepercaya melalui header <code>x-nexora-library-key</code>. Endpoint mencakup registrasi, login, profil, logout, avatar, OTP WhatsApp, serta feed komunitas.</p><p>Registrasi publik tetap nonaktif sampai Nexora JSON Database, webhook WhatsApp, dan seluruh uji end-to-end tervalidasi.</p></section>
    <section><h2>8. Multi-database telemetry</h2><p><code>POST /api/v1/metrics/ingest</code> menerima metrik yang dinormalisasi dari project agent dengan scope <code>metrics:write</code>. <code>GET /api/v1/metrics/summary</code> menampilkan jumlah database, ukuran total, file terdaftar, dan tiga database terbesar. Endpoint ringkasan nonaktif secara default.</p><p><code>POST /api/v1/storage/objects</code> mendaftarkan metadata file. Endpoint ini tidak mengunggah byte file.</p></section>
    <a className="secondary" href="/">← Back to Nexora Cloud</a><footer>© 2026 RAZZAQ VENTURES <span>NEXORA CLOUD · API V1 · PRIVATE</span></footer>
</main>;
}
