import {
  buildFileName,
  DEFAULT_IMPORT_RULES,
  getFormatGroup,
  getImportWarnings,
  getMissingImportDetails,
  isBlocked,
  parseExifDate,
  readJpegInfo,
  slugify,
  toImportCsv,
  type ImageInfo,
  type ImportFile,
  type ImportRules,
} from '#lib/imagepier/import.ts';

describe('slugify', () => {
  it('should replace umlauts and separators', () => {
    expect(slugify('Strand mit Hund')).toBe('strand-mit-hund');
    expect(slugify(' Müritz – Größe ')).toBe('mueritz-groesse');
    expect(slugify('Café')).toBe('cafe');
  });
});

describe('buildFileName', () => {
  it('should build the name by the scheme and keep the extension', () => {
    const parts = { topic: 'Urlaub', subject: 'Strand mit Hund', place: '', author: 'Birgit Döring' };
    expect(buildFileName(parts, 2026, 0, 'IMG_1234.JPG')).toBe('urlaub-strand-mit-hund-2026-c-birgit-doering-001.jpg');
  });

  it('should leave out empty parts', () => {
    expect(buildFileName({ topic: '', subject: '', place: '', author: '' }, undefined, 41, 'a.png')).toBe('042.png');
  });
});

describe('parseExifDate', () => {
  it('should parse EXIF dates', () => {
    expect(parseExifDate('2024:05:17 14:03:00')?.getFullYear()).toBe(2024);
    expect(parseExifDate('0000:00:00 00:00:00')).toBeUndefined();
    expect(parseExifDate('')).toBeUndefined();
  });
});

describe('getImportWarnings', () => {
  const today = new Date(2026, 10, 30);
  const file = (info: ImageInfo, extra: Partial<ImportFile> = {}): ImportFile => ({
    name: 'a.jpg',
    size: 5 * 1024 * 1024,
    info,
    duplicate: false,
    exists: false,
    ...extra,
  });
  const withChecks = (checks: Partial<ImportRules['checks']>): ImportRules => ({
    ...DEFAULT_IMPORT_RULES,
    checks: { ...DEFAULT_IMPORT_RULES.checks, ...checks },
  });

  it('should only report duplicates and existing files by default', () => {
    const info = { width: 2000, height: 500, takenAt: new Date(2010, 0, 1), metadata: true };
    const warnings = getImportWarnings(file(info, { name: 'b.png', duplicate: true, exists: true }), undefined, today);
    expect(warnings).toEqual(['duplicate', 'exists']);
  });

  it('should report the checks turned on by administrators', () => {
    const rules = withChecks({ small: 'warn', old: 'warn', duplicate: 'warn', exists: 'block' });
    const info = { width: 2000, height: 1500, takenAt: new Date(2019, 0, 1) };
    expect(getImportWarnings(file(info, { duplicate: true, exists: true }), rules, today)).toEqual([
      'small',
      'old',
      'duplicate',
      'exists',
    ]);
    expect(getImportWarnings(file({ width: 6000, height: 4000 }), rules, today)).toEqual([]);
    expect(isBlocked(['small', 'exists'], rules)).toBe(true);
    expect(isBlocked(['small'], rules)).toBe(false);
  });

  it('should check the age in years', () => {
    const rules = { ...withChecks({ old: 'warn' }), maxAgeYears: 5 };
    expect(getImportWarnings(file({ takenAt: new Date(2021, 11, 1) }), rules, today)).toEqual([]);
    expect(getImportWarnings(file({ takenAt: new Date(2021, 10, 1) }), rules, today)).toEqual(['old']);
  });

  it('should report a missing date only when the metadata could be read', () => {
    const rules = withChecks({ no_date: 'warn' });
    expect(getImportWarnings(file({ width: 6000, height: 4000, metadata: true }), rules, today)).toEqual(['no_date']);
    expect(getImportWarnings(file({ width: 6000, height: 4000 }), rules, today)).toEqual([]);
  });

  it('should check format, file size and aspect ratio', () => {
    const rules = {
      ...withChecks({ no_author: 'warn', format: 'block', file_size: 'warn', aspect: 'warn' }),
      minFileSizeMb: 10,
    };
    const info = { width: 6000, height: 1500, takenAt: new Date(2025, 0, 1), metadata: true };
    expect(getImportWarnings(file(info, { name: 'b.png' }), rules, today)).toEqual([
      'no_author',
      'format',
      'file_size',
      'aspect',
    ]);
  });
});

describe('getFormatGroup', () => {
  it('should group files by their extension', () => {
    expect(getFormatGroup('IMG_1.JPG')).toBe('jpeg');
    expect(getFormatGroup('a.cr3')).toBe('raw');
    expect(getFormatGroup('clip.mov')).toBe('video');
    expect(getFormatGroup('scan.bmp')).toBe('other');
  });
});

describe('getMissingImportDetails', () => {
  it('should report missing required details', () => {
    const rules = { ...DEFAULT_IMPORT_RULES, requirePhotographer: true, minKeywords: 1 };
    expect(getMissingImportDetails(rules, { keywords: [] })).toEqual(['photographer', 'keywords']);
    expect(getMissingImportDetails(rules, { photographer: 'Jane', keywords: ['A/B'] })).toEqual([]);
  });
});

describe('readJpegInfo', () => {
  it('should read the size from the frame header', () => {
    const bytes = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x0f, 0xa0, 0x17, 0x70, 0x03,
    ]);
    expect(readJpegInfo(bytes.buffer)).toEqual({ height: 4000, width: 6000, metadata: true });
  });

  it('should ignore other files', () => {
    expect(readJpegInfo(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer)).toEqual({});
  });
});

describe('toImportCsv', () => {
  it('should quote all cells', () => {
    expect(toImportCsv(['a', 'b'], [['x "y"', 'z']])).toBe('"a";"b"\r\n"x ""y""";"z"');
  });

  it('should protect file names that start like a formula', () => {
    expect(toImportCsv(['a'], [['=cmd.jpg']])).toBe(`"a"\r\n"'=cmd.jpg"`);
  });
});
