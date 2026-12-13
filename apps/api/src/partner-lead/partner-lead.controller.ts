import { Body, Controller, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/public.decorator';
import { PartnerLeadCreateDto, PartnerLeadResultDto } from './partner-lead.dto';
import { PartnerLeadService } from './partner-lead.service';

/**
 * Public B2B lead form. No auth — the
 * visitor is not yet a user. Pure transport: validate -> one service call ->
 * map. Stricter per-route throttle mirrors the auth endpoints' limit
 * (5/60s — see auth.controller.ts), since this is an unauthenticated write
 * endpoint reachable by bots/scripts.
 */
@Public()
@Controller('public/partner-lead')
export class PartnerLeadController {
  constructor(private readonly partnerLead: PartnerLeadService) {}

  @Post()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ZodSerializerDto(PartnerLeadResultDto)
  submit(@Body() dto: PartnerLeadCreateDto) {
    return this.partnerLead.submit(dto);
  }
}
