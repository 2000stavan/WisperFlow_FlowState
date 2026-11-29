/**
 * The exam page's own copy of the answer and log in IndexedDB, encrypted (TASKS 8.3).
 *
 * The key comes from the server with the session (`localKey`, derived from the session's data key) and is
 * kept only in memory. So the copy left on a shared school laptop after the exam can't be read without the
 * server, and recovery after a reload works exactly as before (the page fetches the session first anyway).
 *
 * Web Crypto only exists on secure pages (https, or localhost). On a plain-http classroom address there is
 * no local copy at all, rather than an unencrypted one; the server still has every witnessed entry and the
 * last autosave.
 */

export interface SealedCopy {
  version: 3;
  /** base64 AES-GCM nonce */
  iv: string;
  /** base64 ciphertext of the JSON copy */
  data: string;
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const normal = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normal + '='.repeat((4 - (normal.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function localCryptoAvailable(): boolean {
  return typeof globalThis.crypto?.subtle?.importKey === 'function';
}

async function importKey(keyB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', fromBase64(keyB64), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function sealCopy(keyB64: string, value: unknown): Promise<SealedCopy> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(keyB64), plain);
  return { version: 3, iv: toBase64(iv), data: toBase64(new Uint8Array(sealed)) };
}

/** Throws if the key is wrong or the copy was changed. */
export async function openCopy<T>(keyB64: string, sealed: SealedCopy): Promise<T> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(sealed.iv) },
    await importKey(keyB64),
    fromBase64(sealed.data),
  );
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

export function isSealedCopy(value: unknown): value is SealedCopy {
  return typeof value === 'object' && value !== null && (value as { version?: unknown }).version === 3;
}
