import {
  CONFIRM_FAILURE_PATH,
  CONFIRM_SUCCESS_PATH,
  confirmTarget,
  parseConfirmParams,
} from '../authConfirm';

// A real GoTrue token hash is a 56-character hex digest.
const HASH = 'a'.repeat(56);

describe('parseConfirmParams', () => {
  it('accepts an invite token hash', () => {
    expect(parseConfirmParams(HASH, 'invite')).toEqual({
      ok: true,
      tokenHash: HASH,
      type: 'invite',
    });
  });

  it('accepts a recovery token hash and a pkce-prefixed hash', () => {
    expect(parseConfirmParams(`pkce_${HASH}`, 'recovery')).toEqual({
      ok: true,
      tokenHash: `pkce_${HASH}`,
      type: 'recovery',
    });
  });

  it('trims surrounding whitespace a mail client may add', () => {
    expect(parseConfirmParams(` ${HASH}\n`, 'invite')).toMatchObject({ ok: true, tokenHash: HASH });
  });

  it.each([
    ['missing hash', undefined, 'invite'],
    ['missing type', HASH, undefined],
    ['repeated query key', [HASH, HASH], 'invite'],
    ['unsupported type', HASH, 'email_change'],
    ['signup type', HASH, 'signup'],
    ['too short', 'abc', 'invite'],
    ['url characters', `${HASH}&next=https://evil.example`, 'invite'],
  ])('rejects %s', (_label, hash, type) => {
    expect(parseConfirmParams(hash, type)).toEqual({ ok: false });
  });
});

describe('confirmTarget', () => {
  it('verifies the token hash and goes to the callback page', async () => {
    const verify = jest.fn().mockResolvedValue({ error: null });
    await expect(confirmTarget(parseConfirmParams(HASH, 'invite'), verify)).resolves.toBe(
      CONFIRM_SUCCESS_PATH
    );
    expect(verify).toHaveBeenCalledWith({ token_hash: HASH, type: 'invite' });
  });

  it('goes to the error page when Supabase rejects the token', async () => {
    const verify = jest.fn().mockResolvedValue({ error: new Error('Token has expired') });
    await expect(confirmTarget(parseConfirmParams(HASH, 'invite'), verify)).resolves.toBe(
      CONFIRM_FAILURE_PATH
    );
  });

  it('goes to the error page when the call throws', async () => {
    const verify = jest.fn().mockRejectedValue(new TypeError('fetch failed'));
    await expect(confirmTarget(parseConfirmParams(HASH, 'recovery'), verify)).resolves.toBe(
      CONFIRM_FAILURE_PATH
    );
  });

  it('never calls Supabase for invalid params', async () => {
    const verify = jest.fn();
    await expect(confirmTarget({ ok: false }, verify)).resolves.toBe(CONFIRM_FAILURE_PATH);
    expect(verify).not.toHaveBeenCalled();
  });
});
