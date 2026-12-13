import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BuyerModule } from '../buyer/buyer.module';
import { MeController } from './me.controller';
import { MeService } from './me.service';

@Module({
  imports: [AuthModule, BuyerModule],
  controllers: [MeController],
  providers: [MeService],
})
export class MeModule {}
