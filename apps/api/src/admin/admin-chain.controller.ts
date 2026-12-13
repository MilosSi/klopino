import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, Roles, type StaffPrincipal } from '../auth/principal';
import {
  AdminChainDetailDto,
  AdminChainListDto,
  AdminChainListQueryDto,
  AdminChainLogoDto,
  AdminChainLogoUpdateDto,
  AdminChainUpdateDto,
  AdminLogoUploadTargetDto,
  AdminLogoUploadUrlDto,
  ChainCreateDto,
  ChainPricingDto,
  ChainPricingUpdateDto,
  ChainTerminateDto,
  ChainTrialUpdateDto,
  OnboardingResponseDto,
} from './admin-chain.dto';
import { AdminChainService } from './admin-chain.service';
import { ChainOnboardingService } from './chain-onboarding.service';

// Chain onboarding + the Lanci workspace (list, detail, effective-dated pricing, chain-wide termination). ADMIN-only;
// IP-allowlistable like the rest of the admin surface. Pure transport:
// validate → one service call → serialize through the whitelisting DTO.
@Controller('admin/chains')
export class AdminChainController {
  constructor(
    private readonly onboarding: ChainOnboardingService,
    private readonly chains: AdminChainService,
  ) {}

  @Post()
  @Roles('ADMIN')
  @ZodSerializerDto(OnboardingResponseDto)
  create(@Body() dto: ChainCreateDto, @CurrentUser() admin: StaffPrincipal) {
    return this.onboarding.create(admin.userId, dto);
  }

  @Get()
  @Roles('ADMIN')
  @ZodSerializerDto(AdminChainListDto)
  list(@Query() query: AdminChainListQueryDto) {
    return this.chains.list(query);
  }

  @Get(':id')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminChainDetailDto)
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.chains.detail(id);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminChainDetailDto)
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AdminChainUpdateDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    await this.chains.update(admin.userId, id, dto);
    return this.chains.detail(id);
  }

  @Patch(':id/pricing')
  @Roles('ADMIN')
  @ZodSerializerDto(ChainPricingDto)
  updatePricing(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ChainPricingUpdateDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.chains.updatePricing(admin.userId, id, dto);
  }

  // Trial config, deliberately a sibling of /pricing (NOT effective-
  // dated: it affects only future trial starts). Re-reads the detail like
  // PATCH :id so the UI gets the fresh trial block.
  @Patch(':id/trial')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminChainDetailDto)
  async updateTrial(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ChainTrialUpdateDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    await this.chains.updateTrial(admin.userId, id, dto);
    return this.chains.detail(id);
  }

  @Patch(':id/terminate')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminChainDetailDto)
  async terminate(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ChainTerminateDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    await this.chains.terminate(admin.userId, id, dto);
    return this.chains.detail(id);
  }

  @Post(':id/logo-upload')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminLogoUploadTargetDto)
  logoUpload(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AdminLogoUploadUrlDto,
  ) {
    return this.chains.requestLogoUploadTarget(id, dto);
  }

  @Patch(':id/logo')
  @Roles('ADMIN')
  @ZodSerializerDto(AdminChainLogoDto)
  updateLogo(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AdminChainLogoUpdateDto,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.chains.updateLogo(admin.userId, id, dto);
  }

  @Post(':id/resend-invite')
  @Roles('ADMIN')
  resendInvite(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.chains.resendInvite(admin.userId, id);
  }

  @Post(':id/send-password-reset')
  @Roles('ADMIN')
  sendPasswordReset(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() admin: StaffPrincipal,
  ) {
    return this.chains.sendPasswordReset(admin.userId, id);
  }
}
