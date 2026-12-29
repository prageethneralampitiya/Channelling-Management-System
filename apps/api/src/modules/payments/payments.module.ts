import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { OnlinePaymentsController } from './online-payments.controller';
import { QueueModule } from '../queue/queue.module';

@Module({
  imports: [QueueModule],
  controllers: [PaymentsController, OnlinePaymentsController],
})
export class PaymentsModule {}

