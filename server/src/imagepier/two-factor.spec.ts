import {
  DEFAULT_TWO_FACTOR_SETTINGS,
  MAX_ATTEMPTS,
  TWO_FACTOR_KEY,
  checkLoginSecondFactor,
  clearFailures,
  fromBase32,
  getCode,
  getTimeStep,
  getTwoFactorState,
  isLocked,
  parseTwoFactorSettings,
  recordFailure,
  toBase32,
  verifyCode,
  type TwoFactorSettings,
} from 'src/imagepier/two-factor.js';

// RFC 6238 test secret "12345678901234567890"
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

/** System metadata in memory, for the sign-in checks. */
const createRepository = (twoFactor: unknown) => {
  const values = new Map<string, unknown>([[TWO_FACTOR_KEY, twoFactor]]);
  return {
    values,
    get: vitest.fn((key: string) => Promise.resolve(values.get(key) ?? null)),
    set: vitest.fn((key: string, value: unknown) => {
      values.set(key, value);
      return Promise.resolve();
    }),
  };
};

describe('base32', () => {
  it('should encode and decode', () => {
    expect(toBase32(Buffer.from('12345678901234567890'))).toBe(SECRET);
    expect(fromBase32(SECRET).toString()).toBe('12345678901234567890');
  });
});

describe('getCode', () => {
  it('should match the test vectors of RFC 6238', () => {
    expect(getCode(SECRET, getTimeStep(59_000), 8)).toBe('94287082');
    expect(getCode(SECRET, getTimeStep(1_111_111_109_000), 8)).toBe('07081804');
    expect(getCode(SECRET, getTimeStep(1_111_111_109_000))).toBe('081804');
  });
});

describe('verifyCode', () => {
  const now = 1_111_111_109_000;

  it('should accept the current and the neighbouring time steps', () => {
    const step = getTimeStep(now);
    expect(verifyCode(SECRET, getCode(SECRET, step), undefined, now)).toBe(step);
    expect(verifyCode(SECRET, getCode(SECRET, step - 1), undefined, now)).toBe(step - 1);
    expect(verifyCode(SECRET, getCode(SECRET, step - 2), undefined, now)).toBeUndefined();
  });

  it('should reject a code that was already used', () => {
    const step = getTimeStep(now);
    expect(verifyCode(SECRET, getCode(SECRET, step), step, now)).toBeUndefined();
  });

  it('should reject malformed codes', () => {
    expect(verifyCode(SECRET, 'abc', undefined, now)).toBeUndefined();
  });
});

describe('parseTwoFactorSettings', () => {
  it('should keep valid values only', () => {
    expect(
      parseTwoFactorSettings({
        requiredRoles: ['admin', 'boss'],
        overrides: { a: 'exempt', b: 'maybe' },
        users: { a: { secret: SECRET, lastStep: 3 }, b: {} },
      }),
    ).toEqual({ requiredRoles: ['admin'], overrides: { a: 'exempt' }, users: { a: { secret: SECRET, lastStep: 3 } } });
    expect(parseTwoFactorSettings(null)).toEqual(DEFAULT_TWO_FACTOR_SETTINGS);
  });
});

describe('getTwoFactorState', () => {
  const settings: TwoFactorSettings = {
    requiredRoles: ['admin', 'staff'],
    overrides: { exempt: 'exempt', forced: 'required' },
    users: { voluntary: { secret: SECRET } },
  };

  it('should follow the role and the overrides', () => {
    expect(getTwoFactorState(settings, 'someone', 'staff')).toBe('setup');
    expect(getTwoFactorState(settings, 'someone', 'external')).toBe('none');
    expect(getTwoFactorState(settings, 'exempt', 'admin')).toBe('none');
    expect(getTwoFactorState(settings, 'forced', 'external')).toBe('setup');
    expect(getTwoFactorState(settings, 'voluntary', 'external')).toBe('code');
  });
});

describe('failed codes', () => {
  it('should lock a user after too many failures', () => {
    const now = 1000;
    for (let index = 0; index < MAX_ATTEMPTS; index++) {
      recordFailure('user-lock', now);
    }
    expect(isLocked('user-lock', now)).toBe(true);
    clearFailures('user-lock');
    expect(isLocked('user-lock', now)).toBe(false);
  });
});

describe('checkLoginSecondFactor', () => {
  const now = 1_111_111_109_000;
  const user = { id: 'user-id', email: 'user@example.com', isAdmin: false };

  it('should do nothing without two-factor sign-in', async () => {
    const repository = createRepository(null);
    await expect(checkLoginSecondFactor(repository as any, user, undefined, now)).resolves.toBeUndefined();
  });

  it('should ask for a code and accept a valid one once', async () => {
    const repository = createRepository({ users: { 'user-id': { secret: SECRET } } });
    await expect(checkLoginSecondFactor(repository as any, user, undefined, now)).rejects.toThrow('required');

    const code = getCode(SECRET, getTimeStep(now));
    await expect(checkLoginSecondFactor(repository as any, user, code, now)).resolves.toBeUndefined();
    await expect(checkLoginSecondFactor(repository as any, user, code, now)).rejects.toThrow('required');
    clearFailures('user-id');
  });

  it('should set up two-factor sign-in when it is required', async () => {
    const repository = createRepository({ requiredRoles: ['staff'] });
    const error = await checkLoginSecondFactor(repository as any, user, undefined, now).catch((error_) => error_);
    const { secret } = error.getResponse() as { secret: string; twoFactor: string };
    expect(error.getResponse()).toMatchObject({ twoFactor: 'setup' });

    await checkLoginSecondFactor(repository as any, user, getCode(secret, getTimeStep(now)), now);
    expect(parseTwoFactorSettings(repository.values.get(TWO_FACTOR_KEY)).users['user-id'].secret).toBe(secret);
  });
});
