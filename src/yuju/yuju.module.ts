import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { YujuService } from './yuju.service';

@Module({
  imports: [HttpModule],
  providers: [YujuService],
  exports: [YujuService],
})
export class YujuModule {}
