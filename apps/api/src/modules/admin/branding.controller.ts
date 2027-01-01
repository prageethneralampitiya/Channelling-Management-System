import { Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { RoleCode } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { resolveTenantId } from '../../common/utils/tenant-scope';
import { getRequestIp } from '../../common/utils/request-context';

const BRANDING_KEY = 'site.branding';

class UpdateBrandingDto {
  @IsOptional()
  @IsString()
  siteName?: string;

  @IsOptional()
  @IsString()
  faviconDataUrl?: string;

  @IsOptional()
  @IsString()
  loginSubtitle?: string;

  @IsOptional()
  @IsBoolean()
  showDemoQuickFill?: boolean;

  @IsOptional()
  @IsBoolean()
  hideFastLogin?: boolean;
}

interface StoredBranding {
  siteName?: string;
  faviconDataUrl?: string;
  loginSubtitle?: string;
  showDemoQuickFill?: boolean;
  hideFastLogin?: boolean;
}

@Controller('branding')
export class BrandingController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('public')
  async getPublicBranding(@Query('tenantSlug') tenantSlug?: string) {
    let tenantId: string | null = null;
    if (tenantSlug?.trim()) {
      const t = await this.prisma.tenant.findUnique({
        where: { slug: tenantSlug.trim() },
        select: { id: true },
      });
      tenantId = t?.id ?? null;
    }

    if (!tenantId) {
      // Pick the first tenant that has a site.branding setting, or the first active tenant
      const existingSetting = await this.prisma.clinicSetting.findFirst({
        where: { key: BRANDING_KEY },
        orderBy: { updatedAt: 'desc' },
      });
      if (existingSetting && existingSetting.value && typeof existingSetting.value === 'object') {
        const v = existingSetting.value as StoredBranding;
        const hideFastLogin = Boolean(v.hideFastLogin);
        return {
          siteName: v.siteName || '',
          faviconDataUrl: v.faviconDataUrl || '',
          loginSubtitle: v.loginSubtitle || '',
          hideFastLogin,
          showDemoQuickFill: !hideFastLogin,
        };
      }
      const firstTenant = await this.prisma.tenant.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true },
      });
      return {
        siteName: firstTenant?.name || 'Clinic Management System',
        faviconDataUrl: '',
        loginSubtitle: '',
        hideFastLogin: false,
        showDemoQuickFill: true,
      };
    }

    const row = await this.prisma.clinicSetting.findUnique({
      where: { tenantId_key: { tenantId, key: BRANDING_KEY } },
    });
    const v = (row?.value && typeof row.value === 'object' ? row.value : {}) as StoredBranding;
    const hideFastLogin = Boolean(v.hideFastLogin);
    return {
      siteName: v.siteName || '',
      faviconDataUrl: v.faviconDataUrl || '',
      loginSubtitle: v.loginSubtitle || '',
      hideFastLogin,
      showDemoQuickFill: !hideFastLogin,
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.SUPER_ADMIN)
  @Get()
  async getBranding(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const row = await this.prisma.clinicSetting.findUnique({
      where: { tenantId_key: { tenantId, key: BRANDING_KEY } },
    });
    const v = (row?.value && typeof row.value === 'object' ? row.value : {}) as StoredBranding;
    const hideFastLogin = Boolean(v.hideFastLogin);
    return {
      siteName: v.siteName || '',
      faviconDataUrl: v.faviconDataUrl || '',
      loginSubtitle: v.loginSubtitle || '',
      hideFastLogin,
      showDemoQuickFill: !hideFastLogin,
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.SUPER_ADMIN)
  @Put()
  async updateBranding(@CurrentUser() user: AuthUser, @Body() dto: UpdateBrandingDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const existing = await this.prisma.clinicSetting.findUnique({
      where: { tenantId_key: { tenantId, key: BRANDING_KEY } },
    });
    const prev = (existing?.value && typeof existing.value === 'object'
      ? existing.value
      : {}) as StoredBranding;

    const hideFastLogin =
      dto.hideFastLogin !== undefined
        ? dto.hideFastLogin
        : dto.showDemoQuickFill !== undefined
          ? !dto.showDemoQuickFill
          : Boolean(prev.hideFastLogin);

    const next = {
      siteName: dto.siteName !== undefined ? dto.siteName.trim() : prev.siteName || '',
      faviconDataUrl:
        dto.faviconDataUrl !== undefined
          ? dto.faviconDataUrl.trim()
          : prev.faviconDataUrl || '',
      loginSubtitle:
        dto.loginSubtitle !== undefined ? dto.loginSubtitle.trim() : prev.loginSubtitle || '',
      hideFastLogin,
      showDemoQuickFill: !hideFastLogin,
    };

    const saved = await this.prisma.clinicSetting.upsert({
      where: { tenantId_key: { tenantId, key: BRANDING_KEY } },
      update: { value: next },
      create: { tenantId, key: BRANDING_KEY, value: next },
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId: user.userId,
        action: 'SITE_BRANDING_UPDATED',
        entityType: 'ClinicSetting',
        entityId: saved.id,
        ipAddress: getRequestIp(),
        afterData: { siteName: next.siteName, hasFavicon: Boolean(next.faviconDataUrl) },
      },
    });

    return next;
  }
}
