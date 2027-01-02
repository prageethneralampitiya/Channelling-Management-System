import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsInt, IsOptional, IsString } from 'class-validator';
import { QueueStatus, RoleCode } from '@prisma/client';
import { QueueService } from './queue.service';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { resolveTenantId } from '../../common/utils/tenant-scope';

class QrCheckInDto {
  @IsString()
  qrToken!: string;
}

class ReorderDto {
  @IsOptional()
  @IsInt()
  manualOrder!: number | null;
}

@Controller('queue')
export class QueueController {
  constructor(
    private readonly queueService: QueueService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('tv/public')
  getTvBoard(@Query('tenantSlug') tenantSlug = 'lanka-care-medical') {
    return this.queueService.getPublicTvBoard(tenantSlug);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    RoleCode.SUPER_ADMIN,
    RoleCode.CLINIC_OWNER,
    RoleCode.BRANCH_MANAGER,
    RoleCode.RECEPTIONIST,
    RoleCode.DOCTOR,
  )
  @Get('session/:sessionId')
  async getSessionQueue(@CurrentUser() user: AuthUser, @Param('sessionId') sessionId: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.queueService.getSessionQueue(tenantId, sessionId, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Post('checkin-qr')
  async checkInByQr(@CurrentUser() user: AuthUser, @Body() dto: QrCheckInDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.queueService.checkInByQr(tenantId, dto.qrToken, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post('session/:sessionId/call-next')
  async callNext(@CurrentUser() user: AuthUser, @Param('sessionId') sessionId: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.queueService.callNextPatient(tenantId, sessionId, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/checkin')
  async manualCheckIn(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.queueService.transitionStatus(tenantId, id, QueueStatus.WAITING, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/call')
  async call(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.queueService.transitionStatus(tenantId, id, QueueStatus.CALLED, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/start')
  async start(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.queueService.transitionStatus(tenantId, id, QueueStatus.IN_CONSULTATION, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/complete')
  async complete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.queueService.transitionStatus(tenantId, id, QueueStatus.COMPLETED, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/skip')
  async skip(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.queueService.transitionStatus(tenantId, id, QueueStatus.SKIPPED, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/recall')
  async recall(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.queueService.transitionStatus(tenantId, id, QueueStatus.CALLED, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/no-show')
  async noShow(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.queueService.transitionStatus(tenantId, id, QueueStatus.NO_SHOW, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @RequirePermissions('queue.reorder')
  @Patch(':id/reorder')
  async reorder(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReorderDto) {
    const tenantId = await resolveTenantId(user, this.prisma);
    return this.queueService.reorderEntry(tenantId, id, dto.manualOrder, user);
  }
}

