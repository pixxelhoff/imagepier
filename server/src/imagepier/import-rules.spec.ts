import {
  DEFAULT_IMPORT_RULES,
  canUseImport,
  getMissingImportDetails,
  parseImportRules,
} from 'src/imagepier/import-rules.js';

describe('parseImportRules', () => {
  it('should use the defaults without stored rules', () => {
    expect(parseImportRules(null)).toEqual(DEFAULT_IMPORT_RULES);
  });

  it('should keep valid values', () => {
    const rules = parseImportRules({
      checks: { small: 'block', no_author: 'warn', exists: 'off' },
      minLongEdge: 2000,
      minFileSizeMb: 0.5,
      formats: ['png', 'jpeg', 'unknown'],
      requirePhotographer: true,
      minKeywords: 2,
    });
    expect(rules.checks).toEqual({ ...DEFAULT_IMPORT_RULES.checks, small: 'block', no_author: 'warn', exists: 'off' });
    expect(rules.minLongEdge).toBe(2000);
    expect(rules.minFileSizeMb).toBe(0.5);
    expect(rules.formats).toEqual(['jpeg', 'png']);
    expect(rules.requirePhotographer).toBe(true);
    expect(rules.minKeywords).toBe(2);
  });

  it('should replace invalid values with the defaults', () => {
    const rules = parseImportRules({
      checks: { small: 'never' },
      minLongEdge: -1,
      maxAgeYears: 2.5,
      maxAspectRatio: 0,
    });
    expect(rules).toEqual(DEFAULT_IMPORT_RULES);
  });
});

describe('getMissingImportDetails', () => {
  it('should report missing required details', () => {
    const rules = { ...DEFAULT_IMPORT_RULES, requirePhotographer: true, minKeywords: 2 };
    expect(getMissingImportDetails(rules, { photographer: ' ', keywords: ['A/B'] })).toEqual([
      'photographer',
      'keywords',
    ]);
    expect(getMissingImportDetails(rules, { photographer: 'Jane Doe', keywords: ['A/B', 'A/C'] })).toEqual([]);
  });

  it('should require nothing by default', () => {
    expect(getMissingImportDetails(DEFAULT_IMPORT_RULES, {})).toEqual([]);
  });
});

describe('canUseImport', () => {
  it('should allow administrators and the chosen roles', () => {
    const rules = parseImportRules({ importRoles: ['staff', 'admin'] });
    expect(rules.importRoles).toEqual(['staff']);
    expect(canUseImport(rules, 'admin')).toBe(true);
    expect(canUseImport(rules, 'staff')).toBe(true);
    expect(canUseImport(rules, 'external')).toBe(false);
  });
});
