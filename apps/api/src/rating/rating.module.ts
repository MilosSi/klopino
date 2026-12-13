import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RatingController } from './rating.controller';
import { RatingService } from './rating.service';

@Module({
  imports: [AuthModule],
  controllers: [RatingController],
  providers: [RatingService],
})
export class RatingModule {}
