import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UserController } from './user.controller';
import { UserService } from './user.service';

// Staff identity creation. AuthModule exports PasswordService +
// the guards; DB_CLIENT and AuditService are global. POST /users lives here so
// it stays distinct from the admin/* surface (it's reachable by chain/venue
// owners too, gated by canAssignRole — not an admin-only route).
@Module({
  imports: [AuthModule],
  controllers: [UserController],
  providers: [UserService],
})
export class StaffModule {}
