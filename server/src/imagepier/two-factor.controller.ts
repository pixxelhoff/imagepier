import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import z from 'zod';
import type { AuthDto, LoginResponseDto } from 'src/dtos/auth.dto.js';
import { AuthType, ImmichCookie } from 'src/enum.js';
import { ROLES } from 'src/imagepier/access-rules.js';
import { recordAuditFor } from 'src/imagepier/audit.js';
import { TWO_FACTOR_OVERRIDES } from 'src/imagepier/two-factor.js';
import { ImagePierTwoFactorService } from 'src/imagepier/two-factor.service.js';
import { Auth, Authenticated, GetLoginDetails } from 'src/middleware/auth.guard.js';
import { AuthService, type LoginDetails } from 'src/services/auth.service.js';
import { respondWithCookie } from 'src/utils/response.js';
import { UUIDParamDto, toEmail } from 'src/validation.js';

const CodeSchema = z.string().trim().min(6).max(10).describe('Six-digit code of the authenticator app');

const TwoFactorLoginSchema = z.object({
  email: toEmail.describe('User email'),
  password: z.string().describe('User password'),
  code: CodeSchema,
});

class TwoFactorLoginDto extends createZodDto(TwoFactorLoginSchema) {}

const TwoFactorCodeSchema = z.object({ code: CodeSchema });

class TwoFactorCodeDto extends createZodDto(TwoFactorCodeSchema) {}

const TwoFactorRolesSchema = z.object({
  requiredRoles: z.array(z.enum(ROLES)).max(ROLES.length).describe('Roles that must use two-factor sign-in'),
});

class TwoFactorRolesDto extends createZodDto(TwoFactorRolesSchema) {}

const TwoFactorOverrideSchema = z.object({
  override: z.enum(TWO_FACTOR_OVERRIDES).nullable().describe('Required, exempt, or null for the rule of the role'),
});

class TwoFactorOverrideDto extends createZodDto(TwoFactorOverrideSchema) {}

/**
Sign-in with password and one-time code. Immich's `POST /api/auth/login` answers accounts with two-factor sign-in
with a 401 (`twoFactor: 'code' | 'setup'`); the web sign-in page then sends the code here.
*/
@ApiExcludeController()
@Controller('imagepier/auth')
export class ImagePierAuthController {
  constructor(private authService: AuthService) {}

  @Post('login')
  @Authenticated({ public: true })
  async login(
    @Res({ passthrough: true }) res: Response,
    @Body() dto: TwoFactorLoginDto,
    @GetLoginDetails() loginDetails: LoginDetails,
  ): Promise<LoginResponseDto> {
    const body = await this.authService.login({ email: dto.email, password: dto.password }, loginDetails, dto.code);
    return respondWithCookie(res, body, {
      isSecure: loginDetails.isSecure,
      values: [
        { key: ImmichCookie.AccessToken, value: body.accessToken },
        { key: ImmichCookie.AuthType, value: AuthType.Password },
        { key: ImmichCookie.IsAuthenticated, value: 'true' },
      ],
    });
  }
}

/** Own two-factor sign-in in the account settings. */
@ApiExcludeController()
@Controller('imagepier/two-factor')
export class ImagePierTwoFactorController {
  constructor(private service: ImagePierTwoFactorService) {}

  @Get()
  @Authenticated()
  getMine(@Auth() auth: AuthDto) {
    return this.service.getMine(auth);
  }

  @Post('setup')
  @Authenticated()
  @HttpCode(HttpStatus.OK)
  startSetup(@Auth() auth: AuthDto) {
    return this.service.startSetup(auth);
  }

  @Post('enable')
  @Authenticated()
  @HttpCode(HttpStatus.NO_CONTENT)
  async enable(@Auth() auth: AuthDto, @Body() dto: TwoFactorCodeDto): Promise<void> {
    await this.service.enable(auth, dto.code);
    recordAuditFor(auth, { action: 'two_factor', details: { change: 'enabled' } });
  }

  @Post('disable')
  @Authenticated()
  @HttpCode(HttpStatus.NO_CONTENT)
  async disable(@Auth() auth: AuthDto, @Body() dto: TwoFactorCodeDto): Promise<void> {
    await this.service.disable(auth, dto.code);
    recordAuditFor(auth, { action: 'two_factor', details: { change: 'disabled' } });
  }
}

/** Rules of two-factor sign-in, changed by administrators. */
@ApiExcludeController()
@Controller('admin/imagepier/two-factor')
export class ImagePierTwoFactorAdminController {
  constructor(private service: ImagePierTwoFactorService) {}

  @Get()
  @Authenticated({ admin: true })
  getSettings() {
    return this.service.getAdmin();
  }

  @Put('roles')
  @Authenticated({ admin: true })
  async updateRoles(@Auth() auth: AuthDto, @Body() dto: TwoFactorRolesDto) {
    const requiredRoles = await this.service.updateRequiredRoles(dto.requiredRoles);
    recordAuditFor(auth, { action: 'two_factor', details: { requiredRoles } });
    return { requiredRoles };
  }

  @Put('users/:id')
  @Authenticated({ admin: true })
  @HttpCode(HttpStatus.NO_CONTENT)
  async updateOverride(
    @Auth() auth: AuthDto,
    @Param() { id }: UUIDParamDto,
    @Body() dto: TwoFactorOverrideDto,
  ): Promise<void> {
    await this.service.updateOverride(id, dto.override);
    recordAuditFor(auth, { action: 'two_factor', details: { userId: id, override: dto.override } });
  }

  @Delete('users/:id')
  @Authenticated({ admin: true })
  @HttpCode(HttpStatus.NO_CONTENT)
  async reset(@Auth() auth: AuthDto, @Param() { id }: UUIDParamDto): Promise<void> {
    await this.service.reset(id);
    recordAuditFor(auth, { action: 'two_factor', details: { userId: id, change: 'reset' } });
  }
}
