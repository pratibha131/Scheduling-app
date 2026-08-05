import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

/** AES-256-GCM wrapper for persisted Microsoft tokens. Keep the key in Key Vault in production. */
@Injectable()
export class TokenCipherService {
  private readonly key: Buffer;

  constructor() {
    const configured = process.env.TOKEN_ENCRYPTION_KEY;
    if (configured) {
      this.key = Buffer.from(configured, 'base64');
      if (this.key.length !== 32) throw new InternalServerErrorException('TOKEN_ENCRYPTION_KEY must decode to 32 bytes');
      return;
    }
    if (process.env.NODE_ENV === 'production') {
      throw new InternalServerErrorException('TOKEN_ENCRYPTION_KEY is required in production');
    }
    this.key = createHash('sha256').update(process.env.SESSION_SECRET || 'development-only-secret').digest();
  }

  encrypt(value: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, encrypted]).toString('base64url');
  }

  decrypt(payload: string): string {
    const source = Buffer.from(payload, 'base64url');
    const iv = source.subarray(0, 12);
    const tag = source.subarray(12, 28);
    const encrypted = source.subarray(28);
    const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  }
}
