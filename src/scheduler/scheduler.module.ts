import { Module } from '@nestjs/common';
import { SchedulerService } from './scheduler.service';
import { ScraperModule } from '../scraper/scraper.module';
import { YujuModule } from '../yuju/yuju.module';
import { OrderRegistryModule } from '../order-registry/order-registry.module';

@Module({
  imports: [ScraperModule, YujuModule, OrderRegistryModule],
  providers: [SchedulerService],
  exports: [SchedulerService],
})
export class SchedulerModule {}
