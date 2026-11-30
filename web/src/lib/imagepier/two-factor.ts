import { ImagePierRequestError, request, type Role } from '#lib/imagepier/access.ts';
import { isHttpError, type LoginResponseDto } from '@immich/sdk';

/** What the sign-in asks for after the password: a code, or setting up two-factor sign-in first. */
export type TwoFactorChallenge = {
  state: 'code' | 'setup';
  /** Secret and link for the authenticator app while setting up. */
  secret?: string;
  uri?: string;
  /** The last code was wrong. */
  invalid: boolean;
  /** Too many wrong codes; the user has to wait a few minutes. */
  locked: boolean;
};

export type TwoFactorOverride = 'required' | 'exempt';

export type TwoFactorAdmin = {
  requiredRoles: Role[];
  overrides: Record<string, TwoFactorOverride>;
  enabled: string[];
};

const parseBody = (value: unknown): Record<string, unknown> => {
  let data = value;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return {};
    }
  }
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
};

/** Challenge of a failed sign-in, if the server asks for the second factor. */
export const getTwoFactorChallenge = (error: unknown): TwoFactorChallenge | undefined => {
  let body: Record<string, unknown> = {};
  if (error instanceof ImagePierRequestError) {
    body = parseBody(error.body);
  } else if (isHttpError(error)) {
    body = parseBody(error.data);
  }

  if (body.twoFactor !== 'code' && body.twoFactor !== 'setup') {
    return;
  }
  return {
    state: body.twoFactor,
    secret: typeof body.secret === 'string' ? body.secret : undefined,
    uri: typeof body.uri === 'string' ? body.uri : undefined,
    invalid: body.invalid === true,
    locked: body.locked === true,
  };
};

/** Secret in groups of four characters, easier to type into an authenticator app. */
export const formatSecret = (secret: string) => secret.replaceAll(/(.{4})(?=.)/g, '$1 ');

export const loginWithCode = (email: string, password: string, code: string) =>
  request<LoginResponseDto>('/imagepier/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password, code }),
  });

export const getMyTwoFactor = () => request<{ enabled: boolean; required: boolean }>('/imagepier/two-factor');

export const startTwoFactorSetup = () =>
  request<{ secret: string; uri: string }>('/imagepier/two-factor/setup', { method: 'POST' });

export const enableTwoFactor = (code: string) =>
  request<void>('/imagepier/two-factor/enable', { method: 'POST', body: JSON.stringify({ code }) });

export const disableTwoFactor = (code: string) =>
  request<void>('/imagepier/two-factor/disable', { method: 'POST', body: JSON.stringify({ code }) });

export const getTwoFactorAdmin = () => request<TwoFactorAdmin>('/admin/imagepier/two-factor');

export const updateTwoFactorRoles = (requiredRoles: Role[]) =>
  request<{ requiredRoles: Role[] }>('/admin/imagepier/two-factor/roles', {
    method: 'PUT',
    body: JSON.stringify({ requiredRoles }),
  });

export const updateTwoFactorOverride = (userId: string, override: TwoFactorOverride | null) =>
  request<void>(`/admin/imagepier/two-factor/users/${userId}`, {
    method: 'PUT',
    body: JSON.stringify({ override }),
  });

export const resetTwoFactor = (userId: string) =>
  request<void>(`/admin/imagepier/two-factor/users/${userId}`, { method: 'DELETE' });
