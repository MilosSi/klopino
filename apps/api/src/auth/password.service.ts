import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';

/** argon2id password hashing. verify() is constant-time (argon2 internals). */
@Injectable()
export class PasswordService {
  hash(plain: string): Promise<string> {
    return argon2.hash(plain, { type: argon2.argon2id });
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      // A malformed hash must read as "no match", never throw to the caller.
      return false;
    }
  }
}
