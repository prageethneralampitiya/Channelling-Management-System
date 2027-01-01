import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { BrandingController } from './branding.controller';

@Module({
  controllers: [AdminController, BrandingController],
})
export class AdminModule {}
