import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { QueueGateway } from './queue.gateway';
import { QueueService } from './queue.service';
import { QueueController } from './queue.controller';

@Module({
  imports: [AuthModule],
  controllers: [QueueController],
  providers: [QueueGateway, QueueService],
  exports: [QueueService, QueueGateway],
})
export class QueueModule {}

