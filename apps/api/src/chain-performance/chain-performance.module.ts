import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ChainPerformanceController } from './chain-performance.controller';
import { ChainPerformanceService } from './chain-performance.service';

@Module({
  imports: [AuthModule],
  controllers: [ChainPerformanceController],
  providers: [ChainPerformanceService],
})
export class ChainPerformanceModule {}
