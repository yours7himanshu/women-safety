import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface CryptoConfig {
  encryptionKey: Buffer;
  digestKey: string;
  webhookSecret: string;
}

export function parseCryptoConfig(env: Record<string, string | undefined>): CryptoConfig {
  const encRaw = env.DATA_ENCRYPTION_KEY?.trim() || '';
  const digestKey = env.CONTACT_DIGEST_KEY?.trim() || '';
  const webhookSecret = env.PROVIDER_WEBHOOK_SECRET?.trim() || '';
  const access = env.ACCESS_TOKEN_SECRET?.trim() || '';
  const refresh = env.REFRESH_TOKEN_SECRET?.trim() || '';

  if (!/^[a-f0-9]{64}$/i.test(encRaw)) {
    throw new Error('Configure DATA_ENCRYPTION_KEY as a 64-character hex string (32 bytes).');
  }
  if (digestKey.length < 32) {
    throw new Error('Configure CONTACT_DIGEST_KEY with at least 32 characters.');
  }
  if (webhookSecret.length < 32) {
    throw new Error('Configure PROVIDER_WEBHOOK_SECRET with at least 32 characters.');
  }
  const normalizedSet = new Set([encRaw.toLowerCase(), digestKey, webhookSecret, access, refresh].filter(Boolean));
  const expectedDistinct = [encRaw, digestKey, webhookSecret, access, refresh].filter(Boolean).length;
  if (normalizedSet.size !== expectedDistinct) {
    throw new Error('Cryptographic keys (DATA_ENCRYPTION_KEY, CONTACT_DIGEST_KEY, PROVIDER_WEBHOOK_SECRET, token secrets) must all be distinct.');
  }

  return {
    encryptionKey: Buffer.from(encRaw, 'hex'),
    digestKey,
    webhookSecret,
  };
}

export function encryptText(plaintext: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptText(encoded: string, key: Buffer): string {
  const parts = encoded.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Malformed encrypted payload');
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const data = Buffer.from(dataB64, 'base64url');
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error('Invalid encrypted payload metadata');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function computeLookupDigest(normalizedValue: string, digestKey: string): string {
  return createHmac('sha256', digestKey).update(normalizedValue, 'utf8').digest('hex');
}

export function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function signWebhookPayload(timestampSeconds: number, rawBody: string | Buffer, secret: string): string {
  const bodyStr = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
  return createHmac('sha256', secret).update(`${timestampSeconds}.${bodyStr}`, 'utf8').digest('hex');
}

export function verifyWebhookSignature(options: {
  timestampHeader?: string;
  signatureHeader?: string;
  rawBody: Buffer | string | undefined;
  secret: string;
  nowMs?: number;
  maxSkewSeconds?: number;
}): boolean {
  const { timestampHeader, signatureHeader, rawBody, secret, nowMs = Date.now(), maxSkewSeconds = 300 } = options;
  if (!timestampHeader || !signatureHeader || rawBody === undefined) return false;
  if (!/^\d{10,13}$/.test(timestampHeader.trim())) return false;
  if (!/^[a-f0-9]{64}$/i.test(signatureHeader.trim())) return false;

  const tsSeconds = Number(timestampHeader.trim());
  const nowSeconds = Math.floor(nowMs / 1000);
  if (!Number.isSafeInteger(tsSeconds) || Math.abs(nowSeconds - tsSeconds) > maxSkewSeconds) {
    return false;
  }

  const expectedHex = signWebhookPayload(tsSeconds, rawBody, secret);
  const actualBuf = Buffer.from(signatureHeader.trim().toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
}
