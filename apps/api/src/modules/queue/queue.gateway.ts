import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({
  cors: {
    origin: process.env.CORS_ORIGIN || '*',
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

  @SubscribeMessage('join-session')
  handleJoinSession(@MessageBody() sessionId: string, @ConnectedSocket() client: Socket) {
    if (sessionId) {
      client.join(`session:${sessionId}`);
    }
    return { joined: `session:${sessionId}` };
  }

  broadcastSessionUpdate(branchId: string, sessionId: string, payload: unknown) {
    this.server.to(`session:${sessionId}`).emit('queue:updated', payload);
    this.server.to(`branch:${branchId}`).emit('tv:updated', payload);
  }
}

