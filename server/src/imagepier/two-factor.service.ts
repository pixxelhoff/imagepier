import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthDto } from 'src/dtos/auth.dto.js';
import { getAccessForAuth } from 'src/imagepier/access-hook.js';
import type { Role } from 'src/imagepier/access-rules.js';
import {
  clearFailures,
  createSecret,
  getOtpAuthUri,
  isLocked,
  isTwoFactorRequired,
  loadTwoFactorSettings,
  recordFailure,
  runExclusive,
  saveTwoFactorSettings,
  verifyCode,
  type TwoFactorOverride,
} from 'src/imagepier/two-factor.js';
import { BaseService } from 'src/services/base.service.js';

/** Copy of a record without the given key. */
const without = <T>(record: Record<string, T>, key: string) =>
  Object.fromEntries(Object.entries(record).filter(([id]) => id !== key));

/** Two-factor sign-in: own setup in the account settings, rules and resets for administrators. */
@Injectable()
export class ImagePierTwoFactorService extends BaseService {
  private load() {
    return loadTwoFactorSettings(this.systemMetadataRepository);
  }

  async getMine(auth: AuthDto) {
    const settings = await this.load();
    const { role } = getAccessForAuth(auth);
    return {
      enabled: !!settings.users[auth.user.id]?.secret,
      required: isTwoFactorRequired(settings, auth.user.id, role),
    };
  }

  /** Starts the setup: a new secret, confirmed by the first valid code. */
  startSetup(auth: AuthDto) {
    return runExclusive(async () => {
      const settings = await this.load();
      const entry = settings.users[auth.user.id] ?? {};
      if (entry.secret) {
        throw new BadRequestException('Two-factor authentication is already turned on');
      }
      const secret = createSecret();
      settings.users[auth.user.id] = { ...entry, pending: secret };
      await saveTwoFactorSettings(this.systemMetadataRepository, settings);
      return { secret, uri: getOtpAuthUri(secret, auth.user.email) };
    });
  }

  enable(auth: AuthDto, code: string) {
    return runExclusive(async () => {
      const settings = await this.load();
      const entry = settings.users[auth.user.id];
      if (!entry?.pending || entry.secret) {
        throw new BadRequestException('Start the setup first');
      }
      const step = this.verify(auth.user.id, entry.pending, code);
      settings.users[auth.user.id] = { secret: entry.pending, lastStep: step };
      await saveTwoFactorSettings(this.systemMetadataRepository, settings);
    });
  }

  /** Turns two-factor sign-in off; not possible while it is required. */
  disable(auth: AuthDto, code: string) {
    return runExclusive(async () => {
      const settings = await this.load();
      const { role } = getAccessForAuth(auth);
      if (isTwoFactorRequired(settings, auth.user.id, role)) {
        throw new ForbiddenException('Two-factor authentication is required for this account');
      }
      const entry = settings.users[auth.user.id];
      if (!entry?.secret) {
        throw new BadRequestException('Two-factor authentication is not turned on');
      }
      this.verify(auth.user.id, entry.secret, code, entry.lastStep);
      settings.users = without(settings.users, auth.user.id);
      await saveTwoFactorSettings(this.systemMetadataRepository, settings);
    });
  }

  private verify(userId: string, secret: string, code: string, lastStep?: number) {
    const now = Date.now();
    if (isLocked(userId, now)) {
      throw new BadRequestException('Too many invalid codes, try again in a few minutes');
    }
    const step = verifyCode(secret, code, lastStep, now);
    if (step === undefined) {
      recordFailure(userId, now);
      throw new BadRequestException('Invalid code');
    }
    clearFailures(userId);
    return step;
  }

  async getAdmin() {
    const settings = await this.load();
    return {
      requiredRoles: settings.requiredRoles,
      overrides: settings.overrides,
      enabled: Object.entries(settings.users)
        .filter(([, user]) => !!user.secret)
        .map(([userId]) => userId),
    };
  }

  updateRequiredRoles(requiredRoles: Role[]) {
    return runExclusive(async () => {
      const settings = await this.load();
      settings.requiredRoles = requiredRoles;
      await saveTwoFactorSettings(this.systemMetadataRepository, settings);
      return settings.requiredRoles;
    });
  }

  /** Requires or exempts a single user; `null` follows the rule of the role again. */
  updateOverride(userId: string, override: TwoFactorOverride | null) {
    return runExclusive(async () => {
      const settings = await this.load();
      if (override) {
        settings.overrides[userId] = override;
      } else {
        settings.overrides = without(settings.overrides, userId);
      }
      await saveTwoFactorSettings(this.systemMetadataRepository, settings);
    });
  }

  /** Removes the secret, e.g. after a lost phone; if required, the user sets it up again at the next sign-in. */
  reset(userId: string) {
    return runExclusive(async () => {
      const settings = await this.load();
      settings.users = without(settings.users, userId);
      await saveTwoFactorSettings(this.systemMetadataRepository, settings);
      clearFailures(userId);
    });
  }
}
