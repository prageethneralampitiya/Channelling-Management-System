import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { QueueModule } from '../queue/queue.module';

@Module({
  imports: [QueueModule],
  controllers: [PaymentsController],
})
export class PaymentsModule {}

