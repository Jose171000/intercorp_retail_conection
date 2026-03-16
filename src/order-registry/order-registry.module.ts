import { Module } from '@nestjs/common';
import { OrderRegistryService } from './order-registry.service';

@Module({
  providers: [OrderRegistryService],
  exports: [OrderRegistryService],
})
export class OrderRegistryModule {}
