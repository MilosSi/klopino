import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PriorityTokenController } from './priority-token.controller';
import { PriorityTokenService } from './priority-token.service';

@Module({
  imports: [AuthModule],
  controllers: [PriorityTokenController],
  providers: [PriorityTokenService],
  exports: [PriorityTokenService],
})
export class PriorityTokenModule {}
