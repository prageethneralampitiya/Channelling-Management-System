import {
  Body,
  Controller,
  ForbiddenException,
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
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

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
  constructor(private readonly queueService: QueueService) {}

  @Get('tv/public')
  getTvBoard(@Query('tenantSlug') tenantSlug = 'lanka-care-medical') {
    return this.queueService.getPublicTvBoard(tenantSlug);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('session/:sessionId')
  getSessionQueue(@CurrentUser() user: AuthUser, @Param('sessionId') sessionId: string) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    return this.queueService.getSessionQueue(user.tenantId, sessionId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Post('checkin-qr')
  checkInByQr(@CurrentUser() user: AuthUser, @Body() dto: QrCheckInDto) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    return this.queueService.checkInByQr(user.tenantId, dto.qrToken, user.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post('session/:sessionId/call-next')
  callNext(@CurrentUser() user: AuthUser, @Param('sessionId') sessionId: string) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    return this.queueService.callNextPatient(user.tenantId, sessionId, user.userId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/checkin')
  manualCheckIn(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    return this.queueService.transitionStatus(user.tenantId, id, QueueStatus.WAITING, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/call')
  call(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    return this.queueService.transitionStatus(user.tenantId, id, QueueStatus.CALLED, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/start')
  start(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    return this.queueService.transitionStatus(user.tenantId, id, QueueStatus.IN_CONSULTATION, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/complete')
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    return this.queueService.transitionStatus(user.tenantId, id, QueueStatus.COMPLETED, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/skip')
  skip(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    return this.queueService.transitionStatus(user.tenantId, id, QueueStatus.SKIPPED, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST, RoleCode.DOCTOR)
  @Post(':id/recall')
  recall(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    return this.queueService.transitionStatus(user.tenantId, id, QueueStatus.CALLED, user);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(RoleCode.CLINIC_OWNER, RoleCode.BRANCH_MANAGER, RoleCode.RECEPTIONIST)
  @Patch(':id/reorder')
  reorder(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReorderDto) {
    if (!user.tenantId) throw new ForbiddenException('Tenant scope required');
    return this.queueService.reorderEntry(user.tenantId, id, dto.manualOrder, user.userId);
  }
}

