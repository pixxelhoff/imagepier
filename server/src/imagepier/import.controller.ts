import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import z from 'zod';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import { Permission } from 'src/enum.js';
import { getAccessForAuth } from 'src/imagepier/access-hook.js';
import { ASSIGNABLE_ROLES, getCachedAccessSettings } from 'src/imagepier/access-rules.js';
import { recordAuditFor } from 'src/imagepier/audit.js';
import {
  CHECK_MODES,
  FORMAT_GROUPS,
  IMPORT_CHECKS,
  MAX_AGE_YEARS,
  MAX_ASPECT_RATIO,
  MAX_FILE_SIZE_MB,
  MAX_LONG_EDGE,
  MAX_REQUIRED_KEYWORDS,
  canUseImport,
  getMissingImportDetails,
  type ImportRules,
} from 'src/imagepier/import-rules.js';
import { ImagePierKeywordService } from 'src/imagepier/keyword.service.js';
import { MAX_KEYWORDS } from 'src/imagepier/keywords.js';
import { ImagePierUsageRightsService } from 'src/imagepier/usage-rights.service.js';
import { Auth, Authenticated } from 'src/middleware/auth.guard.js';

const ImportSchema = z.object({
  assetIds: z.array(z.uuidv4()).min(1).max(1000).describe('Assets uploaded with the regular upload endpoint'),
  areaId: z.string().min(1).optional().describe('Area of the media library the assets are added to'),
  keywords: z
    .array(z.string().max(201))
    .max(MAX_KEYWORDS)
    .optional()
    .describe('Keywords (Category/Keyword) from the keyword list'),
  usageRights: z
    .record(z.string(), z.unknown())
    .optional()
    .describe('Usage rights fields, merged into existing usage rights (see usage-rights.ts)'),
});

class ImportDto extends createZodDto(ImportSchema) {}

const ImportCheckSchema = z.object({
  checksums: z
    .array(z.string().regex(/^(?:[\da-f]{40}|[\d+/a-z]{27}=)$/i))
    .min(1)
    .max(1000)
    .describe('SHA-1 checksums of the files (hex or base64)'),
});

class ImportCheckDto extends createZodDto(ImportCheckSchema) {}

const ImportRulesSchema = z.object({
  importRoles: z
    .array(z.enum(ASSIGNABLE_ROLES))
    .max(ASSIGNABLE_ROLES.length)
    .describe('Roles that may use the import tool besides administrators'),
  checks: z
    .object(Object.fromEntries(IMPORT_CHECKS.map((check) => [check, z.enum(CHECK_MODES)])))
    .describe('Mode of every check: off, note or block'),
  minLongEdge: z.int().min(1).max(MAX_LONG_EDGE).describe('Minimum long edge in pixels'),
  maxAgeYears: z.int().min(1).max(MAX_AGE_YEARS).describe('Maximum age of a photo in years'),
  minFileSizeMb: z.number().min(0.1).max(MAX_FILE_SIZE_MB).describe('Minimum file size in megabytes'),
  maxAspectRatio: z.number().min(1).max(MAX_ASPECT_RATIO).describe('Maximum ratio of the long to the short edge'),
  formats: z.array(z.enum(FORMAT_GROUPS)).max(FORMAT_GROUPS.length).describe('Allowed format groups'),
  requirePhotographer: z.boolean().describe('The import needs a photographer'),
  minKeywords: z.int().min(0).max(MAX_REQUIRED_KEYWORDS).describe('Minimum number of keywords of an import'),
});

class ImportRulesDto extends createZodDto(ImportRulesSchema) {}

/**
ImagePier import endpoint for tools that upload many assets (not part of Immich's public API specification).

A tool uploads the files with Immich's regular upload endpoint (`POST /api/assets`) and then calls this endpoint
once per batch: the assets are added to the area, get their keywords and their usage rights. All steps use the
regular permission checks of the user the API key belongs to.
*/
@ApiExcludeController()
@Controller('imagepier/import')
export class ImagePierImportController {
  constructor(
    private usageRightsService: ImagePierUsageRightsService,
    private keywordService: ImagePierKeywordService,
  ) {}

  @Post()
  @Authenticated({ permission: Permission.AssetUpdate })
  @HttpCode(HttpStatus.OK)
  async importAssets(@Auth() auth: AuthDto, @Body() dto: ImportDto) {
    const { assetIds, areaId, keywords, usageRights } = dto;
    const rules = await this.usageRightsService.getImportRules();
    this.requireImport(auth, rules);

    // Required details of the image guideline, also for import tools.
    const missing = getMissingImportDetails(rules, {
      photographer: usageRights?.photographer,
      keywords,
    });
    if (missing.length > 0) {
      throw new BadRequestException(`The image guideline requires: ${missing.join(', ')}`);
    }

    // The area comes first, so the release status follows the rules of the area.
    if (areaId) {
      await this.usageRightsService.moveToLibrary(auth, assetIds, areaId);
      const area = getCachedAccessSettings().areas.find((item) => item.id === areaId)?.name;
      recordAuditFor(auth, { action: 'library_move', assetIds, details: { areaId, area } });
    }

    if (keywords && keywords.length > 0) {
      await this.keywordService.updateAssetKeywords(auth, { assetIds, add: keywords, remove: [] });
    }

    if (usageRights) {
      await this.usageRightsService.importUsageRights(auth, assetIds, usageRights);
      recordAuditFor(auth, { action: 'usage_rights', assetIds });
    }

    return { count: assetIds.length };
  }

  /** Rules of the image guideline checked by the import page. */
  @Get('rules')
  @Authenticated()
  getRules() {
    return this.usageRightsService.getImportRules();
  }

  /** Files that are already in ImagePier (own photos or an area), so the import page can skip them. */
  @Post('check')
  @Authenticated({ permission: Permission.AssetUpload })
  @HttpCode(HttpStatus.OK)
  async checkImport(@Auth() auth: AuthDto, @Body() dto: ImportCheckDto) {
    this.requireImport(auth, await this.usageRightsService.getImportRules());
    return this.usageRightsService.checkImport(auth, dto.checksums);
  }

  /** The import tool is open to administrators and the roles chosen in the image guideline. */
  private requireImport(auth: AuthDto, rules: ImportRules) {
    if (!canUseImport(rules, getAccessForAuth(auth).role)) {
      throw new ForbiddenException('The import tool is not available for this role');
    }
  }
}

/** Rules of the image guideline, changed by administrators. */
@ApiExcludeController()
@Controller('admin/imagepier/import')
export class ImagePierImportAdminController {
  constructor(private usageRightsService: ImagePierUsageRightsService) {}

  @Put('rules')
  @Authenticated({ admin: true })
  updateRules(@Body() dto: ImportRulesDto) {
    return this.usageRightsService.updateImportRules(dto);
  }
}
