import { Module } from '@nestjs/common';
import { DebugController } from './debug.controller';
import { SchedulerModule } from '../scheduler/scheduler.module';
import { OrderRegistryModule } from '../order-registry/order-registry.module';

@Module({
  imports: [SchedulerModule, OrderRegistryModule],
  controllers: [DebugController],
})
export class DebugModule {}
