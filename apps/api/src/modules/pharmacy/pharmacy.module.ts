import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { PharmacyService } from './pharmacy.service';
import { PharmacyController } from './pharmacy.controller';

@Module({
  imports: [InventoryModule],
  controllers: [PharmacyController],
  providers: [PharmacyService],
})
export class PharmacyModule {}
