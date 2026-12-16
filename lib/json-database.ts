import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';

type VaultEnvelope = {
  id: string;
  algorithm: 'aes-256-gcm';
  key_version: number;
  iv: string;
  ciphertext: string;
  auth_tag: string;
  created_at: string;
  updated_at: string;
};

type VaultDocument = { version: string; updated_at: string; items: VaultEnvelope[] };
export type VaultRecord<T = Record<string, unknown>> = { id: string; type: string; payload: T; createdAt: string; updatedAt: string };
export type VaultMutation<T> = { records: VaultRecord<any>[]; result: T };

const DATASET_ID = 'nexora-private-vault';
const KEY_VERSION = Number.parseInt(process.env.NEXORA_VAULT_KEY_VERSION || '1', 10);
const API_BASE = () => (process.env.NEXORA_JSON_DATABASE_URL || '').replace(/\/+$/, '');
const writeKey = () => process.env.NEXORA_JSON_DATABASE_WRITE_KEY || '';

function encryptionKey() {
  const encoded = process.env.NEXORA_VAULT_ENCRYPTION_KEY || '';
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32) throw new Error('NEXORA_VAULT_ENCRYPTION_KEY_must_be_32_byte_base64');
  return key;
}

function endpoint() {
  const base = API_BASE();
  if (!base) throw new Error('NEXORA_JSON_DATABASE_URL_not_configured');
  return `${base}/api/v1/datasets/${DATASET_ID}`;
}

function encrypt(record: VaultRecord): VaultEnvelope {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(`${record.id}:v${KEY_VERSION}`));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(record), 'utf8'), cipher.final()]);
  return {
    id: record.id, algorithm: 'aes-256-gcm', key_version: KEY_VERSION,
    iv: iv.toString('base64url'), ciphertext: ciphertext.toString('base64url'),
    auth_tag: cipher.getAuthTag().toString('base64url'),
    created_at: record.createdAt, updated_at: record.updatedAt,
  };
}

function decrypt(envelope: VaultEnvelope): VaultRecord {
  if (envelope.algorithm !== 'aes-256-gcm' || envelope.key_version !== KEY_VERSION) throw new Error('vault_cipher_or_key_version_unsupported');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(envelope.iv, 'base64url'));
  decipher.setAAD(Buffer.from(`${envelope.id}:v${envelope.key_version}`));
  decipher.setAuthTag(Buffer.from(envelope.auth_tag, 'base64url'));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64url')), decipher.final()]).toString('utf8');
  const record = JSON.parse(plaintext) as VaultRecord;
  if (record.id !== envelope.id) throw new Error('vault_record_identity_mismatch');
  return record;
}

async function readDocument(): Promise<{ document: VaultDocument; sha: string }> {
  const response = await fetch(endpoint(), { method: 'GET', cache: 'no-store', headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`json_database_read_failed_${response.status}`);
  const result = await response.json() as { data?: VaultDocument; sha?: string };
  if (!result.data || typeof result.sha !== 'string' || !Array.isArray(result.data.items)) throw new Error('json_database_response_invalid');
  return { document: result.data, sha: result.sha };
}

async function commit(document: VaultDocument, sha: string) {
  const key = writeKey();
  if (key.length < 32) throw new Error('NEXORA_JSON_DATABASE_WRITE_KEY_not_configured');
  const response = await fetch(endpoint(), {
    method: 'PUT', cache: 'no-store',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ expectedSha: sha, data: document }),
  });
  if (response.status === 409 || response.status === 422) return false;
  if (!response.ok) throw new Error(`json_database_write_failed_${response.status}`);
  return true;
}

export async function listVaultRecords<T = Record<string, unknown>>(type?: string): Promise<VaultRecord<T>[]> {
  const { document } = await readDocument();
  const records = document.items.map(decrypt) as VaultRecord<T>[];
  return type ? records.filter((record) => record.type === type) : records;
}

export async function findVaultRecord<T = Record<string, unknown>>(predicate: (record: VaultRecord<T>) => boolean): Promise<VaultRecord<T> | null> {
  return (await listVaultRecords<T>()).find(predicate) ?? null;
}

export async function mutateVaultRecords<T>(mutator: (records: VaultRecord<any>[]) => VaultMutation<T>): Promise<T> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { document, sha } = await readDocument();
    const records = document.items.map(decrypt);
    const mutation = mutator(records);
    const now = new Date().toISOString();
    const compacted = mutation.records.filter((record) => {
      const payload = record.payload as Record<string, unknown>;
      if (record.type === 'member-session') return Date.parse(String(payload.expiresAt || 0)) > Date.now();
      if (record.type === 'member-otp') return Date.parse(String(payload.expiresAt || 0)) > Date.now() - 24 * 60 * 60 * 1000;
      if (record.type === 'member-auth-event') return Date.parse(String(payload.createdAt || record.createdAt)) > Date.now() - 24 * 60 * 60 * 1000;
      if (record.type === 'metric-ingest') return Date.parse(String(payload.receivedAt || record.createdAt)) > Date.now() - 30 * 24 * 60 * 60 * 1000;
      return true;
    });
    const next: VaultDocument = {
      version: '1.0.0',
      updated_at: now,
      items: compacted.map((record) => encrypt(record)),
    };
    if (Buffer.byteLength(JSON.stringify(next)) > 700_000) throw new Error('json_database_vault_size_limit');
    if (await commit(next, sha)) return mutation.result;
  }
  throw new Error('json_database_write_conflict_retry_exhausted');
}

export async function putVaultRecord<T = Record<string, unknown>>(type: string, payload: T, id: string = randomUUID()): Promise<VaultRecord<T>> {
  return mutateVaultRecords((records) => {
    const now = new Date().toISOString();
    const existing = records.find((record) => record.id === id);
    const record: VaultRecord<T> = { id, type, payload, createdAt: existing?.createdAt || now, updatedAt: now };
    return { records: [...records.filter((item) => item.id !== id), record], result: record };
  });
}

export async function deleteVaultRecord(id: string): Promise<boolean> {
  return mutateVaultRecords((records) => {
    const next = records.filter((record) => record.id !== id);
    return { records: next, result: next.length !== records.length };
  });
}
