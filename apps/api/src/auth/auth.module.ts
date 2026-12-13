import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { BuyerAuthService } from './buyer-auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PasswordController } from './password.controller';
import { PasswordResetService } from './password-reset.service';
import { PasswordService } from './password.service';
import { RbacGuard } from './rbac.guard';
import { RefreshService } from './refresh.service';
import { TokenService } from './token.service';

// EmailService comes from the global EmailModule (BuyerAuthService and
// PasswordResetService inject it).
@Module({
  controllers: [AuthController, PasswordController],
  providers: [
    AuthService,
    BuyerAuthService,
    PasswordService,
    PasswordResetService,
    TokenService,
    RefreshService,
    JwtAuthGuard,
    RbacGuard,
  ],
  exports: [
    TokenService,
    JwtAuthGuard,
    RbacGuard,
    PasswordService,
    PasswordResetService,
    // AdminStaffService revokes an offboarded admin's sessions in its own tx.
    RefreshService,
  ],
})
export class AuthModule {}
