// Web Crypto helpers: SHA-256 checksums, PIN hashing and password-encrypted backups (AES-GCM).
const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('Secure crypto is unavailable. Open the app over HTTPS.');
  return s;
};

export const PBKDF2_ITERATIONS = 310000;

export function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToHex(bytes) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomBytes(n) {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

export async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  return bytesToHex(await subtle().digest('SHA-256', data));
}

/** JSON with object keys sorted recursively, so checksums are stable. */
export function canonicalJSON(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJSON(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

async function deriveBits(secret, salt, iterations, bits = 256) {
  const key = await subtle().importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits', 'deriveKey']);
  return subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, bits);
}

async function deriveAesKey(password, salt, iterations) {
  const base = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Hash a PIN for storage (never store the PIN itself). */
export async function hashPin(pin, saltB64 = null, iterations = 150000) {
  const salt = saltB64 ? base64ToBytes(saltB64) : randomBytes(16);
  const bits = await deriveBits(`batal-pin:${pin}`, salt, iterations);
  return { hash: bytesToBase64(new Uint8Array(bits)), salt: bytesToBase64(salt), iterations };
}

export async function verifyPin(pin, record) {
  if (!record?.hash) return false;
  const { hash } = await hashPin(pin, record.salt, record.iterations || 150000);
  return timingSafeEqual(hash, record.hash);
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const ENCRYPTED_FORMAT = 'batal-properties-encrypted-backup';

export async function encryptText(plaintext, password, meta = {}) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveAesKey(password, salt, PBKDF2_ITERATIONS);
  const cipher = await subtle().encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext));
  return {
    format: ENCRYPTED_FORMAT,
    version: 1,
    ...meta,
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(cipher)),
  };
}

export async function decryptText(envelope, password) {
  if (envelope?.format !== ENCRYPTED_FORMAT) throw new Error('This is not an encrypted Batal Properties backup.');
  const key = await deriveAesKey(password, base64ToBytes(envelope.salt), envelope.iterations || PBKDF2_ITERATIONS);
  try {
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv: base64ToBytes(envelope.iv) }, key, base64ToBytes(envelope.data));
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error('Wrong password, or the backup file is damaged.');
  }
}
