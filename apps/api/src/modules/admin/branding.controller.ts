import { Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { RoleCode } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { resolveTenantId } from '../../common/utils/tenant-scope';
import { getRequestIp } from '../../common/utils/request-context';

const BRANDING_KEY = 'site.branding';
const LANDING_KEY = 'landing.page_config';

export interface LandingDoctorCard {
  doctorId?: string;
  name: string;
  specialty: string;
  bio: string;
  photoDataUrl: string;
  hidden?: boolean;
}

export interface LandingStepItem {
  title: string;
  description: string;
}

export interface LandingPageConfig {
  heroTitle: string;
  heroSubtitle: string;
  doctorsCount: number;
  doctorsLabel: string;
  patientsCount: number;
  patientsLabel: string;
  doctorsHeading: string;
  doctorsSubheading: string;
  doctorProfiles: LandingDoctorCard[];
  stepsHeading: string;
  steps: LandingStepItem[];
  trackHeading: string;
  trackSubheading: string;
  visitHeading: string;
  clinicAddress: string;
  clinicPhone: string;
  clinicHours: string;
  clinicEmail: string;
  footerTagline: string;
  designerName: string;
  designerUrl: string;
}

const DEFAULT_LANDING_CONFIG: LandingPageConfig = {
  heroTitle: 'Gentle care starts with an easy booking',
  heroSubtitle:
    'Choose your day, pick your doctor and get your queue number. Wait comfortably, knowing your place.',
  doctorsCount: 10,
  doctorsLabel: 'Doctors',
  patientsCount: 500,
  patientsLabel: 'Patients',
  doctorsHeading: 'Doctors you can channel',
  doctorsSubheading: 'See who consults at our center, then book your session.',
  doctorProfiles: [],
  stepsHeading: 'Three calm steps',
  steps: [
    {
      title: 'Pick a session',
      description: 'Choose a day, then your doctor. The fee is shown before you book.',
    },
    {
      title: 'Add patient details',
      description: 'Only a name and mobile number are needed. Age is optional.',
    },
    {
      title: 'Get your queue number',
      description: 'Keep it with you and track your booking any time.',
    },
  ],
  trackHeading: 'Already booked?',
  trackSubheading: 'Check your booking before you leave home.',
  visitHeading: 'Visit us',
  clinicAddress: 'Near Bus Stand, Kalawana',
  clinicPhone: '045 22 55 005',
  clinicHours: 'Open daily · 8:00 AM – 9:00 PM',
  clinicEmail: 'info@sethsaclinic.lk',
  footerTagline: 'Calm care and easy doctor booking.',
  designerName: 'PRINT X ADS . LK',
  designerUrl: 'https://www.printxads.lk',
};

class UpdateLandingDto {
  @IsOptional()
  @IsString()
  heroTitle?: string;

  @IsOptional()
  @IsString()
  heroSubtitle?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  doctorsCount?: number;

  @IsOptional()
  @IsString()
  doctorsLabel?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  patientsCount?: number;

  @IsOptional()
  @IsString()
  patientsLabel?: string;

  @IsOptional()
  @IsString()
  doctorsHeading?: string;

  @IsOptional()
  @IsString()
  doctorsSubheading?: string;

  @IsOptional()
  @IsArray()
  doctorProfiles?: LandingDoctorCard[];

  @IsOptional()
  @IsString()
  stepsHeading?: string;

  @IsOptional()
  @IsArray()
  steps?: LandingStepItem[];

  @IsOptional()
  @IsString()
  trackHeading?: string;

  @IsOptional()
  @IsString()
  trackSubheading?: string;

  @IsOptional()
  @IsString()
  visitHeading?: string;

  @IsOptional()
  @IsString()
  clinicAddress?: string;

  @IsOptional()
  @IsString()
  clinicPhone?: string;

  @IsOptional()
  @IsString()
  clinicHours?: string;

  @IsOptional()
  @IsString()
  clinicEmail?: string;

  @IsOptional()
  @IsString()
  footerTagline?: string;

  @IsOptional()
  @IsString()
  designerName?: string;

  @IsOptional()
  @IsString()
  designerUrl?: string;
}

function mergeLandingConfig(raw: any): LandingPageConfig {
  const v = raw && typeof raw === 'object' ? (raw as Partial<LandingPageConfig>) : {};
  return {
    heroTitle: v.heroTitle?.trim() || DEFAULT_LANDING_CONFIG.heroTitle,
    heroSubtitle: v.heroSubtitle?.trim() || DEFAULT_LANDING_CONFIG.heroSubtitle,
    doctorsCount:
      typeof v.doctorsCount === 'number' && Number.isFinite(v.doctorsCount)
        ? v.doctorsCount
        : DEFAULT_LANDING_CONFIG.doctorsCount,
    doctorsLabel: v.doctorsLabel?.trim() || DEFAULT_LANDING_CONFIG.doctorsLabel,
    patientsCount:
      typeof v.patientsCount === 'number' && Number.isFinite(v.patientsCount)
        ? v.patientsCount
        : DEFAULT_LANDING_CONFIG.patientsCount,
    patientsLabel: v.patientsLabel?.trim() || DEFAULT_LANDING_CONFIG.patientsLabel,
    doctorsHeading: v.doctorsHeading?.trim() || DEFAULT_LANDING_CONFIG.doctorsHeading,
    doctorsSubheading: v.doctorsSubheading?.trim() || DEFAULT_LANDING_CONFIG.doctorsSubheading,
    doctorProfiles: Array.isArray(v.doctorProfiles) ? v.doctorProfiles : [],
    stepsHeading: v.stepsHeading?.trim() || DEFAULT_LANDING_CONFIG.stepsHeading,
    steps:
      Array.isArray(v.steps) && v.steps.length === 3
        ? v.steps.map((s, idx) => ({
            title: s?.title?.trim() || DEFAULT_LANDING_CONFIG.steps[idx].title,
            description: s?.description?.trim() || DEFAULT_LANDING_CONFIG.steps[idx].description,
          }))
        : DEFAULT_LANDING_CONFIG.steps,
    trackHeading: v.trackHeading?.trim() || DEFAULT_LANDING_CONFIG.trackHeading,
    trackSubheading: v.trackSubheading?.trim() || DEFAULT_LANDING_CONFIG.trackSubheading,
    visitHeading: v.visitHeading?.trim() || DEFAULT_LANDING_CONFIG.visitHeading,
    clinicAddress: v.clinicAddress?.trim() || DEFAULT_LANDING_CONFIG.clinicAddress,
    clinicPhone: v.clinicPhone?.trim() || DEFAULT_LANDING_CONFIG.clinicPhone,
    clinicHours: v.clinicHours?.trim() || DEFAULT_LANDING_CONFIG.clinicHours,
    clinicEmail: v.clinicEmail?.trim() || DEFAULT_LANDING_CONFIG.clinicEmail,
    footerTagline: v.footerTagline?.trim() || DEFAULT_LANDING_CONFIG.footerTagline,
    designerName: v.designerName?.trim() || DEFAULT_LANDING_CONFIG.designerName,
    designerUrl: v.designerUrl?.trim() || DEFAULT_LANDING_CONFIG.designerUrl,
  };
}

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

  @Get('landing/public')
  async getPublicLanding(@Query('tenantSlug') tenantSlug?: string) {
    let tenantId: string | null = null;
    if (tenantSlug?.trim()) {
      const t = await this.prisma.tenant.findUnique({
        where: { slug: tenantSlug.trim() },
        select: { id: true },
      });
      tenantId = t?.id ?? null;
    }

    if (!tenantId) {
      const existing = await this.prisma.clinicSetting.findFirst({
        where: { key: LANDING_KEY },
        orderBy: { updatedAt: 'desc' },
      });
      if (existing) {
        return mergeLandingConfig(existing.value);
      }
      return DEFAULT_LANDING_CONFIG;
    }

    const row = await this.prisma.clinicSetting.findUnique({
      where: { tenantId_key: { tenantId, key: LANDING_KEY } },
    });
    return mergeLandingConfig(row?.value);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.SUPER_ADMIN)
  @Get('landing')
  async getLandingAdmin(@CurrentUser() user: AuthUser) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const [row, doctors] = await Promise.all([
      this.prisma.clinicSetting.findUnique({
        where: { tenantId_key: { tenantId, key: LANDING_KEY } },
      }),
      this.prisma.doctor.findMany({
        where: { tenantId, isActive: true },
        select: {
          id: true,
          fullName: true,
          slmcNumber: true,
          specialties: { include: { specialty: { select: { name: true } } } },
        },
        orderBy: { fullName: 'asc' },
      }),
    ]);

    return {
      config: mergeLandingConfig(row?.value),
      clinicDoctors: doctors.map((d) => ({
        id: d.id,
        fullName: d.fullName,
        slmcNumber: d.slmcNumber || '',
        specialty: d.specialties?.[0]?.specialty?.name || 'Consultant Physician',
      })),
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.SUPER_ADMIN)
  @Put('landing')
  async updateLanding(@CurrentUser() user: AuthUser, @Body() dto: UpdateLandingDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    const existing = await this.prisma.clinicSetting.findUnique({
      where: { tenantId_key: { tenantId, key: LANDING_KEY } },
    });
    const prev = mergeLandingConfig(existing?.value);
    const next = mergeLandingConfig({ ...prev, ...dto });

    const saved = await this.prisma.clinicSetting.upsert({
      where: { tenantId_key: { tenantId, key: LANDING_KEY } },
      update: { value: next as any },
      create: { tenantId, key: LANDING_KEY, value: next as any },
    });

    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId: user.userId,
        action: 'LANDING_PAGE_UPDATED',
        entityType: 'ClinicSetting',
        entityId: saved.id,
        ipAddress: getRequestIp(),
        afterData: {
          heroTitle: next.heroTitle,
          doctorProfilesCount: next.doctorProfiles.length,
        },
      },
    });

    return next;
  }
}
