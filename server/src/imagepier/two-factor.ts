import { UnauthorizedException } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { SystemMetadataKey } from 'src/enum.js';
import {
  ACCESS_SETTINGS_KEY,
  ROLES,
  getSharedAreaName,
  getUserAccess,
  parseAccessSettings,
  type Role,
} from 'src/imagepier/access-rules.js';
import type { SystemMetadataRepository } from 'src/repositories/system-metadata.repository.js';
import type { SystemMetadata } from 'src/types.js';

/**
Two-factor sign-in with time-based one-time codes (TOTP, RFC 6238) after the password. Administrators require it per
role and can require or exempt single users; everybody else can turn it on voluntarily. Stored in `system_metadata`
under `TWO_FACTOR_KEY`; the secrets never leave the server except once while setting up.
*/
export const TWO_FACTOR_KEY = 'imagepier.two-factor';

export const TWO_FACTOR_OVERRIDES = ['required', 'exempt'] as const;
export type TwoFactorOverride = (typeof TWO_FACTOR_OVERRIDES)[number];

export type TwoFactorUser = {
  /** Confirmed secret (base32); two-factor sign-in is on. */
  secret?: string;
  /** Secret of a setup that was not confirmed yet. */
  pending?: string;
  /** Last time step a code was accepted for, so a code cannot be used twice. */
  lastStep?: number;
};

export type TwoFactorSettings = {
  requiredRoles: Role[];
  overrides: Record<string, TwoFactorOverride>;
  users: Record<string, TwoFactorUser>;
};

export const DEFAULT_TWO_FACTOR_SETTINGS: TwoFactorSettings = { requiredRoles: [], overrides: {}, users: {} };

/** What the sign-in needs: nothing, a code, or setting up two-factor sign-in first. */
export type TwoFactorState = 'none' | 'code' | 'setup';

const ISSUER = 'ImagePier';
const PERIOD_SECONDS = 30;
const DIGITS = 6;
const SECRET_BYTES = 20;
export const MAX_ATTEMPTS = 5;
export const LOCK_MS = 5 * 60 * 1000;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

export const parseTwoFactorSettings = (value: unknown): TwoFactorSettings => {
  const record = isRecord(value) ? value : {};
  const requiredRoles = Array.isArray(record.requiredRoles)
    ? ROLES.filter((role) => (record.requiredRoles as unknown[]).includes(role))
    : [];

  const overrides: Record<string, TwoFactorOverride> = {};
  for (const [userId, override] of Object.entries(isRecord(record.overrides) ? record.overrides : {})) {
    if ((TWO_FACTOR_OVERRIDES as readonly unknown[]).includes(override)) {
      overrides[userId] = override as TwoFactorOverride;
    }
  }

  const users: Record<string, TwoFactorUser> = {};
  for (const [userId, item] of Object.entries(isRecord(record.users) ? record.users : {})) {
    if (!isRecord(item)) {
      continue;
    }
    const user: TwoFactorUser = {};
    if (isText(item.secret)) {
      user.secret = item.secret;
    }
    if (isText(item.pending)) {
      user.pending = item.pending;
    }
    if (typeof item.lastStep === 'number' && Number.isSafeInteger(item.lastStep)) {
      user.lastStep = item.lastStep;
    }
    if (user.secret || user.pending) {
      users[userId] = user;
    }
  }

  return { requiredRoles, overrides, users };
};

export const toBase32 = (bytes: Uint8Array) => {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32[(value << (5 - bits)) & 31];
  }
  return output;
};

export const fromBase32 = (text: string) => {
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of text.toUpperCase().replaceAll(/[\s=]/g, '')) {
    const index = BASE32.indexOf(char);
    if (index === -1) {
      throw new Error('Invalid base32 text');
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits < 8) {
      continue;
    }
    bytes.push((value >>> (bits - 8)) & 255);
    bits -= 8;
  }
  return Buffer.from(bytes);
};

export const createSecret = () => toBase32(randomBytes(SECRET_BYTES));

export const getTimeStep = (now: number) => Math.floor(now / 1000 / PERIOD_SECONDS);

/** One-time code of a time step (HOTP with HMAC-SHA1, RFC 4226). */
export const getCode = (secret: string, step: number, digits = DIGITS) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const offset = (hmac.at(-1) ?? 0) & 15;
  const binary = hmac.readUInt32BE(offset) & 2_147_483_647;
  return String(binary % 10 ** digits).padStart(digits, '0');
};

/**
Time step of a valid code; codes of the previous and the next step are accepted because clocks drift. A step that
was already used (`lastStep`) is rejected.
*/
export const verifyCode = (secret: string, code: string, lastStep: number | undefined, now: number) => {
  const normalized = code.replaceAll(/\s/g, '');
  if (!/^\d{6}$/.test(normalized)) {
    return;
  }
  const current = getTimeStep(now);
  for (const step of [current - 1, current, current + 1]) {
    if (lastStep !== undefined && step <= lastStep) {
      continue;
    }
    const expected = Buffer.from(getCode(secret, step));
    if (timingSafeEqual(expected, Buffer.from(normalized))) {
      return step;
    }
  }
};

/** Link for authenticator apps (shown as QR code). */
export const getOtpAuthUri = (secret: string, account: string) => {
  const label = encodeURIComponent(`${ISSUER}:${account}`);
  const issuer = encodeURIComponent(ISSUER);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=${DIGITS}&period=${PERIOD_SECONDS}`;
};

export const isTwoFactorRequired = (settings: TwoFactorSettings, userId: string, role: Role) => {
  const override = settings.overrides[userId];
  if (override) {
    return override === 'required';
  }
  return settings.requiredRoles.includes(role);
};

export const getTwoFactorState = (settings: TwoFactorSettings, userId: string, role: Role): TwoFactorState => {
  if (settings.users[userId]?.secret) {
    return 'code';
  }
  return isTwoFactorRequired(settings, userId, role) ? 'setup' : 'none';
};

/** Failed codes per user; after `MAX_ATTEMPTS` failures the user is locked for `LOCK_MS`. */
const failures = new Map<string, { count: number; until: number }>();

export const isLocked = (userId: string, now: number) => (failures.get(userId)?.until ?? 0) > now;

export const recordFailure = (userId: string, now: number) => {
  const previous = failures.get(userId);
  const count = previous && previous.until <= now && previous.count >= MAX_ATTEMPTS ? 1 : (previous?.count ?? 0) + 1;
  failures.set(userId, { count, until: count >= MAX_ATTEMPTS ? now + LOCK_MS : 0 });
};

export const clearFailures = (userId: string) => {
  failures.delete(userId);
};

/** Changes of the settings run one after the other, so parallel sign-ins do not overwrite each other. */
let exclusive: Promise<unknown> = Promise.resolve();

export const runExclusive = <T>(task: () => Promise<T>): Promise<T> => {
  const result = exclusive.then(task);
  exclusive = result.catch(() => null);
  return result;
};

type MetadataRepository = Pick<SystemMetadataRepository, 'get' | 'set'>;

export const loadTwoFactorSettings = async (repository: MetadataRepository) =>
  parseTwoFactorSettings(await repository.get(TWO_FACTOR_KEY as SystemMetadataKey));

export const saveTwoFactorSettings = (repository: MetadataRepository, settings: TwoFactorSettings) =>
  repository.set(TWO_FACTOR_KEY as SystemMetadataKey, settings as unknown as SystemMetadata[SystemMetadataKey]);

const challenge = (state: Exclude<TwoFactorState, 'none'>, extra: Record<string, unknown> = {}) =>
  new UnauthorizedException({
    message:
      state === 'setup'
        ? 'Two-factor authentication must be set up. Please sign in in the browser.'
        : 'Two-factor authentication is required. Please sign in in the browser.',
    twoFactor: state,
    ...extra,
  });

/**
Checks the second factor after the password was verified. Throws a 401 with `twoFactor: 'code' | 'setup'` while the
code is missing or wrong; during setup the response contains the new secret, which the first valid code confirms.
*/
export const checkLoginSecondFactor = async (
  repository: MetadataRepository,
  user: { id: string; email: string; isAdmin: boolean },
  code: string | undefined,
  now = Date.now(),
) => {
  const access = parseAccessSettings(
    await repository.get(ACCESS_SETTINGS_KEY as SystemMetadataKey),
    getSharedAreaName(),
  );
  const { role } = getUserAccess(access, user);

  await runExclusive(async () => {
    const settings = await loadTwoFactorSettings(repository);
    const state = getTwoFactorState(settings, user.id, role);
    if (state === 'none') {
      return;
    }

    if (isLocked(user.id, now)) {
      throw challenge(state, { locked: true });
    }

    const entry = settings.users[user.id] ?? {};
    if (state === 'setup') {
      let pending = entry.pending;
      if (!pending) {
        pending = createSecret();
        settings.users[user.id] = { ...entry, pending };
        await saveTwoFactorSettings(repository, settings);
      }
      const setup = { secret: pending, uri: getOtpAuthUri(pending, user.email) };
      if (!code) {
        throw challenge('setup', setup);
      }
      const step = verifyCode(pending, code, undefined, now);
      if (step === undefined) {
        recordFailure(user.id, now);
        throw challenge('setup', { ...setup, invalid: true });
      }
      settings.users[user.id] = { secret: pending, lastStep: step };
      await saveTwoFactorSettings(repository, settings);
      clearFailures(user.id);
      return;
    }

    if (!code) {
      throw challenge('code');
    }
    const step = verifyCode(entry.secret ?? '', code, entry.lastStep, now);
    if (step === undefined) {
      recordFailure(user.id, now);
      throw challenge('code', { invalid: true });
    }
    settings.users[user.id] = { ...entry, lastStep: step };
    await saveTwoFactorSettings(repository, settings);
    clearFailures(user.id);
  });
};
