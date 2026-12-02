import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Encrypts provider secrets (API keys, webhook secrets) before they reach the
 * database: AES-256-GCM, "v1:" + base64(iv | tag | ciphertext). The key is
 * INTEGRATIONS_KEY when set, otherwise derived from JWT_SECRET with HKDF, so
 * nothing new is needed on the server. Changing either key means entering the
 * gateway keys again.
 */
export class SecretBox {
  private readonly key: Buffer;

  constructor(integrationsKey: string | null, jwtSecret: string) {
    this.key = integrationsKey
      ? createHash('sha256').update(integrationsKey).digest()
      : Buffer.from(hkdfSync('sha256', jwtSecret, 'pharmaplex', 'integrations-secrets-v1', 32));
  }

  seal(values: Record<string, string>): string | null {
    const clean = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));
    if (Object.keys(clean).length === 0) return null;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const body = Buffer.concat([cipher.update(JSON.stringify(clean), 'utf8'), cipher.final()]);
    return `v1:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')}`;
  }

  open(sealed: string | null): Record<string, string> {
    if (!sealed) return {};
    if (!sealed.startsWith('v1:')) throw new Error('Unknown secret format');
    const raw = Buffer.from(sealed.slice(3), 'base64');
    const decipher = createDecipheriv('aes-256-gcm', this.key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
    return JSON.parse(text) as Record<string, string>;
  }
}
