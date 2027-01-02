import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { getRequestIp } from '../../common/utils/request-context';
import {
  buildOtpAuthUri,
  decryptSecret,
  encryptSecret,
  generateBase32Secret,
  sha256Hex,
  verifyTotp,
} from '../../common/utils/totp';

const USER_SESSION_INCLUDE = {
  tenant: { select: { id: true, name: true, slug: true, currency: true, timezone: true } },
  userRoles: {
    include: {
      role: {
        include: {
          permissions: { include: { permission: { select: { code: true } } } },
        },
      },
      branch: { select: { id: true, name: true, code: true } },
    },
  },
  doctorProfile: { select: { id: true, fullName: true } },
} as const;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  private get encryptionSecret(): string {
    const secret = this.configService.get<string>('JWT_SECRET');
    if (!secret && process.env.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET must be configured in production');
    }
    return secret || 'dev-clinic-cms-secret-change-me';
  }

  private async issueSession(user: any) {
    const roles = user.userRoles.map((ur: any) => ur.role.code);
    const permissionSet = new Set<string>();
    for (const ur of user.userRoles) {
      for (const rp of ur.role.permissions || []) {
        permissionSet.add(rp.permission.code);
      }
    }
    const permissions = Array.from(permissionSet);

    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      tenantId: user.tenantId,
      roles,
    });
    const refreshToken = randomBytes(48).toString('hex');
    const refreshTokenHash = sha256Hex(refreshToken);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date(), refreshTokenHash },
    });

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        tenantId: user.tenantId,
        tenant: user.tenant,
        roles,
        permissions,
        branches: user.userRoles.map((ur: any) => ur.branch).filter(Boolean),
        doctorId: user.doctorProfile?.id ?? null,
        twoFaEnabled: user.twoFaEnabled,
      },
    };
  }

  async login(email: string, password: string, totpCode?: string) {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: USER_SESSION_INCLUDE,
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      await this.prisma.auditLog.create({
        data: {
          tenantId: user.tenantId,
          actorId: user.id,
          action: 'LOGIN_FAILED',
          entityType: 'User',
          entityId: user.id,
          ipAddress: getRequestIp(),
          afterData: { email: user.email },
        },
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.twoFaEnabled) {
      if (!totpCode?.trim()) {
        return { requires2fa: true as const, email: user.email };
      }
      if (!user.twoFaSecret) {
        throw new UnauthorizedException('2FA is misconfigured for this account');
      }
      let decrypted = '';
      try {
        decrypted = decryptSecret(user.twoFaSecret, this.encryptionSecret);
      } catch {
        throw new UnauthorizedException('Unable to verify 2FA secret');
      }
      if (!verifyTotp(decrypted, totpCode)) {
        await this.prisma.auditLog.create({
          data: {
            tenantId: user.tenantId,
            actorId: user.id,
            action: 'LOGIN_2FA_FAILED',
            entityType: 'User',
            entityId: user.id,
            ipAddress: getRequestIp(),
          },
        });
        throw new UnauthorizedException('Invalid 2FA verification code');
      }
    }

    const session = await this.issueSession(user);

    await this.prisma.auditLog.create({
      data: {
        tenantId: user.tenantId,
        actorId: user.id,
        action: 'LOGIN_SUCCESS',
        entityType: 'User',
        entityId: user.id,
        ipAddress: getRequestIp(),
      },
    });

    return session;
  }

  async refreshSession(rawRefreshToken: string | null) {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Refresh token missing');
    }

    const hash = sha256Hex(rawRefreshToken);
    const user = await this.prisma.user.findFirst({
      where: { refreshTokenHash: hash, isActive: true },
      include: USER_SESSION_INCLUDE,
    });

    if (!user) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    return this.issueSession(user);
  }

  async logout(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, tenantId: true },
    });
    if (!user) return { ok: true };

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { refreshTokenHash: null },
      });
      await tx.auditLog.create({
        data: {
          tenantId: user.tenantId,
          actorId: userId,
          action: 'USER_LOGOUT',
          entityType: 'User',
          entityId: userId,
          ipAddress: getRequestIp(),
        },
      });
    });

    return { ok: true };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('User account not found');
    }

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash },
      });

      await tx.auditLog.create({
        data: {
          tenantId: user.tenantId,
          actorId: userId,
          action: 'PASSWORD_CHANGED',
          entityType: 'User',
          entityId: userId,
          ipAddress: getRequestIp(),
        },
      });
    });

    return { changed: true };
  }

  async setupTwoFa(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { tenant: { select: { name: true } } },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('User account not found');
    }

    const secret = generateBase32Secret(20);
    const encrypted = encryptSecret(secret, this.encryptionSecret);
    await this.prisma.user.update({
      where: { id: userId },
      data: { twoFaSecret: encrypted, twoFaEnabled: false },
    });

    const issuer = user.tenant?.name || 'Clinic CMS';
    const otpauthUri = buildOtpAuthUri(issuer, user.email, secret);
    return { secret, otpauthUri };
  }

  async enableTwoFa(userId: string, code: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.twoFaSecret) {
      throw new BadRequestException('Please initiate 2FA setup first');
    }
    const secret = decryptSecret(user.twoFaSecret, this.encryptionSecret);
    if (!verifyTotp(secret, code)) {
      throw new BadRequestException('Invalid 6-digit verification code');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { twoFaEnabled: true },
      });
      await tx.auditLog.create({
        data: {
          tenantId: user.tenantId,
          actorId: userId,
          action: 'TWO_FA_ENABLED',
          entityType: 'User',
          entityId: userId,
          ipAddress: getRequestIp(),
        },
      });
    });

    return { twoFaEnabled: true };
  }

  async disableTwoFa(userId: string, password: string, code: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('User account not found');
    }
    const validPassword = await bcrypt.compare(password, user.passwordHash);
    if (!validPassword) {
      throw new UnauthorizedException('Password is incorrect');
    }
    if (user.twoFaEnabled && user.twoFaSecret) {
      const secret = decryptSecret(user.twoFaSecret, this.encryptionSecret);
      if (!verifyTotp(secret, code)) {
        throw new BadRequestException('Invalid 6-digit verification code');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { twoFaEnabled: false, twoFaSecret: null },
      });
      await tx.auditLog.create({
        data: {
          tenantId: user.tenantId,
          actorId: userId,
          action: 'TWO_FA_DISABLED',
          entityType: 'User',
          entityId: userId,
          ipAddress: getRequestIp(),
        },
      });
    });

    return { twoFaEnabled: false };
  }

  async forgotPassword(email: string) {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });

    const genericMessage =
      'If an account exists for that email, a password reset token has been generated.';

    if (!user || !user.isActive) {
      return { ok: true, message: genericMessage };
    }

    const rawToken = randomBytes(24).toString('hex');
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 15 * 60_000);

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordResetTokenHash: tokenHash,
          passwordResetExpiresAt: expiresAt,
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: user.tenantId,
          actorId: user.id,
          action: 'PASSWORD_RESET_REQUESTED',
          entityType: 'User',
          entityId: user.id,
          ipAddress: getRequestIp(),
        },
      });
    });

    return {
      ok: true,
      message: genericMessage,
      ...(process.env.NODE_ENV !== 'production' ? { devResetToken: rawToken } : {}),
    };
  }

  async resetPassword(email: string, token: string, newPassword: string) {
    const normalizedEmail = email.toLowerCase().trim();
    const user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });

    if (
      !user ||
      !user.passwordResetTokenHash ||
      !user.passwordResetExpiresAt ||
      user.passwordResetExpiresAt.getTime() < Date.now()
    ) {
      throw new BadRequestException('Invalid or expired password reset token');
    }

    if (sha256Hex(token.trim()) !== user.passwordResetTokenHash) {
      throw new BadRequestException('Invalid or expired password reset token');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          passwordResetTokenHash: null,
          passwordResetExpiresAt: null,
          refreshTokenHash: null,
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: user.tenantId,
          actorId: user.id,
          action: 'PASSWORD_RESET_COMPLETED',
          entityType: 'User',
          entityId: user.id,
          ipAddress: getRequestIp(),
        },
      });
    });

    return { reset: true };
  }
}
