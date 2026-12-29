import { Module } from '@nestjs/common';
import { QueueGateway } from './queue.gateway';
import { QueueService } from './queue.service';
import { QueueController } from './queue.controller';

@Module({
  controllers: [QueueController],
  providers: [QueueGateway, QueueService],
  exports: [QueueService, QueueGateway],
})
export class QueueModule {}

