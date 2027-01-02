import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { RoleCode } from '@prisma/client';
import { Server, Socket } from 'socket.io';
import { PrismaService } from '../../prisma/prisma.service';

const rawCors = process.env.CORS_ORIGIN || (process.env.NODE_ENV === 'production' ? '' : '*');
const wsCorsOrigins = rawCors
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const SESSION_SOCKET_ROLES = new Set<RoleCode>([
  RoleCode.SUPER_ADMIN,
  RoleCode.CLINIC_OWNER,
  RoleCode.BRANCH_MANAGER,
  RoleCode.RECEPTIONIST,
  RoleCode.DOCTOR,
]);

@WebSocketGateway({
  cors: {
    origin:
      wsCorsOrigins.length === 0
        ? false
        : wsCorsOrigins.length === 1
          ? wsCorsOrigins[0]
          : wsCorsOrigins,
    credentials: true,
  },
})
export class QueueGateway {
  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  private extractToken(client: Socket): string | null {
    const authToken = (client.handshake?.auth as any)?.token;
    if (typeof authToken === 'string' && authToken.trim()) {
      return authToken.replace(/^Bearer\s+/i, '').trim();
    }
    const header = client.handshake?.headers?.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      return header.slice(7).trim();
    }
    return null;
  }

  @SubscribeMessage('join-branch')
  handleJoinBranch(@MessageBody() branchId: string, @ConnectedSocket() client: Socket) {
    if (branchId && typeof branchId === 'string') {
      client.join(`branch:${branchId}`);
    }
    return { joined: `branch:${branchId}` };
  }

  @SubscribeMessage('join-tenant')
  handleJoinTenant(@MessageBody() tenantSlug: string, @ConnectedSocket() client: Socket) {
    if (tenantSlug && typeof tenantSlug === 'string') {
      client.join(`tenant:${tenantSlug}`);
    }
    return { joined: `tenant:${tenantSlug}` };
  }

  @SubscribeMessage('join-session')
  async handleJoinSession(@MessageBody() sessionId: string, @ConnectedSocket() client: Socket) {
    if (!sessionId || typeof sessionId !== 'string') {
      return { error: 'Invalid sessionId' };
    }

    const token = this.extractToken(client);
    if (!token) {
      return { error: 'Unauthorized' };
    }

    try {
      const decoded = this.jwtService.verify<{ sub: string }>(token);
      if (!decoded?.sub) return { error: 'Unauthorized' };

      const user = await this.prisma.user.findUnique({
        where: { id: decoded.sub },
        select: {
          id: true,
          tenantId: true,
          isActive: true,
          userRoles: { select: { role: { select: { code: true } } } },
          doctorProfile: { select: { id: true } },
        },
      });
      if (!user || !user.isActive) return { error: 'Unauthorized' };

      const roles = user.userRoles.map((ur) => ur.role.code);
      if (!roles.some((r) => SESSION_SOCKET_ROLES.has(r))) {
        return { error: 'Forbidden' };
      }

      const session = await this.prisma.doctorSession.findUnique({
        where: { id: sessionId },
        select: { id: true, tenantId: true, doctorId: true },
      });
      if (!session) return { error: 'Not found' };

      const isSuperAdmin = roles.includes(RoleCode.SUPER_ADMIN);
      if (!isSuperAdmin && session.tenantId !== user.tenantId) {
        return { error: 'Forbidden' };
      }

      const isDoctorOnly =
        roles.includes(RoleCode.DOCTOR) &&
        !roles.some((r) =>
          (
            [
              RoleCode.SUPER_ADMIN,
              RoleCode.CLINIC_OWNER,
              RoleCode.BRANCH_MANAGER,
              RoleCode.RECEPTIONIST,
            ] as RoleCode[]
          ).includes(r),
        );
      if (isDoctorOnly && user.doctorProfile?.id !== session.doctorId) {
        return { error: 'Forbidden' };
      }

      client.join(`session:${sessionId}`);
      return { joined: `session:${sessionId}` };
    } catch {
      return { error: 'Unauthorized' };
    }
  }

  @SubscribeMessage('leave-session')
  handleLeaveSession(@MessageBody() sessionId: string, @ConnectedSocket() client: Socket) {
    if (sessionId) {
      client.leave(`session:${sessionId}`);
    }
    return { left: `session:${sessionId}` };
  }

  broadcastSessionUpdate(
    branchId: string,
    sessionId: string,
    payload: unknown,
    tenantSlug?: string,
  ) {
    // Full queue payload (with patient names/mobiles) goes ONLY to authenticated staff session rooms
    this.server.to(`session:${sessionId}`).emit('queue:updated', payload);

    // Public TV rooms receive ONLY a privacy-safe ping (zero patient PII)
    const tvPing = { sessionId, branchId, updatedAt: new Date().toISOString() };
    this.server.to(`branch:${branchId}`).emit('tv:updated', tvPing);
    if (tenantSlug) {
      this.server.to(`tenant:${tenantSlug}`).emit('tv:updated', tvPing);
    }
  }
}

