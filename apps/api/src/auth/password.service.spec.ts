import { PasswordService } from './password.service';

describe('PasswordService', () => {
  const svc = new PasswordService();

  it('hashes to something other than the plaintext', async () => {
    const hash = await svc.hash('s3cret-pw');
    expect(hash).not.toContain('s3cret-pw');
    expect(hash.startsWith('$argon2')).toBe(true);
  });

  it('verifies a correct password and rejects a wrong one', async () => {
    const hash = await svc.hash('s3cret-pw');
    expect(await svc.verify(hash, 's3cret-pw')).toBe(true);
    expect(await svc.verify(hash, 'wrong')).toBe(false);
  });
});
