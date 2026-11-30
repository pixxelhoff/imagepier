import { ASSIGNABLE_ROLES, type AssignableRole, type Role } from 'src/imagepier/access-rules.js';

/**
Rules of the image guideline that the import page checks before uploading. Duplicates and files already in ImagePier
are a note by default, all other checks are off until administrators make them a note (the file stays selectable) or
a block (the file cannot be imported). Administrators also set required details for the import. Stored in
`system_metadata` under `IMPORT_RULES_KEY`.
*/
export const IMPORT_RULES_KEY = 'imagepier.import-rules';

export const IMPORT_CHECKS = [
  'small',
  'old',
  'no_date',
  'no_author',
  'format',
  'file_size',
  'aspect',
  'duplicate',
  'exists',
] as const;
export type ImportCheck = (typeof IMPORT_CHECKS)[number];

export const CHECK_MODES = ['off', 'warn', 'block'] as const;
export type CheckMode = (typeof CHECK_MODES)[number];

/** Groups of file formats for the rule of allowed formats; `other` are all formats outside the groups. */
export const FORMAT_GROUPS = ['jpeg', 'tiff', 'raw', 'heic', 'png', 'webp', 'gif', 'video', 'other'] as const;
export type FormatGroup = (typeof FORMAT_GROUPS)[number];

export type ImportRules = {
  /** Roles that may use the import tool besides administrators. */
  importRoles: AssignableRole[];
  checks: Record<ImportCheck, CheckMode>;
  /** Minimum length of the long edge in pixels. */
  minLongEdge: number;
  /** Maximum age of the photo in years. */
  maxAgeYears: number;
  /** Minimum file size in megabytes. */
  minFileSizeMb: number;
  /** Maximum ratio of the long to the short edge. */
  maxAspectRatio: number;
  /** Allowed format groups. */
  formats: FormatGroup[];
  /** The import needs a photographer in the usage rights. */
  requirePhotographer: boolean;
  /** The import needs at least this many keywords. */
  minKeywords: number;
};

export const DEFAULT_IMPORT_RULES: ImportRules = {
  importRoles: ['staff', 'external'],
  checks: {
    small: 'off',
    old: 'off',
    no_date: 'off',
    no_author: 'off',
    format: 'off',
    file_size: 'off',
    aspect: 'off',
    duplicate: 'warn',
    exists: 'warn',
  },
  minLongEdge: 3000,
  maxAgeYears: 5,
  minFileSizeMb: 1,
  maxAspectRatio: 2.5,
  formats: ['jpeg', 'tiff', 'raw'],
  requirePhotographer: false,
  minKeywords: 0,
};

export const MAX_LONG_EDGE = 100_000;
export const MAX_AGE_YEARS = 200;
export const MAX_FILE_SIZE_MB = 1000;
export const MAX_ASPECT_RATIO = 100;
export const MAX_REQUIRED_KEYWORDS = 20;

const toNumber = (value: unknown, fallback: number, min: number, max: number, integer: boolean) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || (integer && !Number.isSafeInteger(value))) {
    return fallback;
  }
  return value >= min && value <= max ? value : fallback;
};

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

export const parseImportRules = (value: unknown): ImportRules => {
  const record = (value ?? {}) as Record<string, unknown>;
  const checks = (record.checks ?? {}) as Record<string, unknown>;
  const defaults = DEFAULT_IMPORT_RULES;
  const formats = Array.isArray(record.formats)
    ? FORMAT_GROUPS.filter((group) => (record.formats as unknown[]).includes(group))
    : defaults.formats;
  const importRoles = Array.isArray(record.importRoles)
    ? ASSIGNABLE_ROLES.filter((role) => (record.importRoles as unknown[]).includes(role))
    : defaults.importRoles;
  return {
    importRoles,
    checks: Object.fromEntries(
      IMPORT_CHECKS.map((check) => {
        const mode = checks[check];
        return [check, isOneOf(CHECK_MODES, mode) ? mode : defaults.checks[check]];
      }),
    ) as Record<ImportCheck, CheckMode>,
    minLongEdge: toNumber(record.minLongEdge, defaults.minLongEdge, 1, MAX_LONG_EDGE, true),
    maxAgeYears: toNumber(record.maxAgeYears, defaults.maxAgeYears, 1, MAX_AGE_YEARS, true),
    minFileSizeMb: toNumber(record.minFileSizeMb, defaults.minFileSizeMb, 0.1, MAX_FILE_SIZE_MB, false),
    maxAspectRatio: toNumber(record.maxAspectRatio, defaults.maxAspectRatio, 1, MAX_ASPECT_RATIO, false),
    formats,
    requirePhotographer:
      typeof record.requirePhotographer === 'boolean' ? record.requirePhotographer : defaults.requirePhotographer,
    minKeywords: toNumber(record.minKeywords, defaults.minKeywords, 0, MAX_REQUIRED_KEYWORDS, true),
  };
};

/** Required details that an import misses; empty if the import may start. */
export const getMissingImportDetails = (
  rules: ImportRules,
  details: { photographer?: unknown; keywords?: readonly string[] },
) => {
  const missing: Array<'photographer' | 'keywords'> = [];
  if (rules.requirePhotographer && (typeof details.photographer !== 'string' || !details.photographer.trim())) {
    missing.push('photographer');
  }
  if ((details.keywords?.length ?? 0) < rules.minKeywords) {
    missing.push('keywords');
  }
  return missing;
};

/** Administrators can always import; other roles only if the administrators allowed it. */
export const canUseImport = (rules: ImportRules, role: Role) =>
  role === 'admin' || (rules.importRoles as Role[]).includes(role);
