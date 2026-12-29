import { Module } from '@nestjs/common';
import { SessionsController } from './sessions.controller';
import { QueueModule } from '../queue/queue.module';

@Module({
  imports: [QueueModule],
  controllers: [SessionsController],
})
export class SessionsModule {}

