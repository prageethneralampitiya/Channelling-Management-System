import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

const wsCorsOrigins = (process.env.CORS_ORIGIN || '*')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

@WebSocketGateway({
  cors: {
    origin: wsCorsOrigins.length === 1 ? wsCorsOrigins[0] : wsCorsOrigins,
    credentials: true,
  },
})
export class QueueGateway {
  @WebSocketServer()
  server!: Server;

  @SubscribeMessage('join-branch')
  handleJoinBranch(@MessageBody() branchId: string, @ConnectedSocket() client: Socket) {
    if (branchId) {
      client.join(`branch:${branchId}`);
    }
    return { joined: `branch:${branchId}` };
  }

  @SubscribeMessage('join-tenant')
  handleJoinTenant(@MessageBody() tenantSlug: string, @ConnectedSocket() client: Socket) {
    if (tenantSlug) {
      client.join(`tenant:${tenantSlug}`);
    }
    return { joined: `tenant:${tenantSlug}` };
  }

  @SubscribeMessage('join-session')
  handleJoinSession(@MessageBody() sessionId: string, @ConnectedSocket() client: Socket) {
    if (sessionId) {
      client.join(`session:${sessionId}`);
    }
    return { joined: `session:${sessionId}` };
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
    this.server.to(`session:${sessionId}`).emit('queue:updated', payload);
    this.server.to(`branch:${branchId}`).emit('tv:updated', payload);
    if (tenantSlug) {
      this.server.to(`tenant:${tenantSlug}`).emit('tv:updated', payload);
    }
  }
}

