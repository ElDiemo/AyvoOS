import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  newEconomicSettingVersionSchema,
  newOfferProgramVersionSchema,
  type EconomicSettingsOverview,
  type EconomicSettingVersion,
  type NewEconomicSettingVersionRequest,
  type NewOfferProgramVersionRequest,
  type OfferProgramVersion,
} from '@ayvo/types';
import { ADMIN_PREFIX } from '../common/routes.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequirePermission } from '../identity/access.decorators.js';
import { EconomicSettingsService } from './economic-settings.service.js';
import { Caller, type FinanceCaller } from './finance-access.guard.js';

/**
 * Finance → Nastavení → Ekonomika (ADR 0052 rev. 3, P0b): read with `finance:cost_rates_read`,
 * record a new version with `finance:cost_rates_manage` — the same ADMIN-only permissions as the
 * cost rates the calculation already reads (no new permission, no core change).
 */
@Controller(`${ADMIN_PREFIX}/finance/economic-settings`)
export class EconomicSettingsController {
  constructor(private readonly settings: EconomicSettingsService) {}

  @RequirePermission('finance:cost_rates_read')
  @Get()
  overview(@Caller() caller: FinanceCaller): Promise<EconomicSettingsOverview> {
    return this.settings.overview(caller);
  }

  @RequirePermission('finance:cost_rates_manage')
  @Post('versions')
  newSetting(
    @Body(new ZodValidationPipe(newEconomicSettingVersionSchema))
    body: NewEconomicSettingVersionRequest,
    @Caller() caller: FinanceCaller,
  ): Promise<EconomicSettingVersion> {
    return this.settings.newSetting(body, caller);
  }

  @RequirePermission('finance:cost_rates_manage')
  @Post('programs')
  newProgram(
    @Body(new ZodValidationPipe(newOfferProgramVersionSchema)) body: NewOfferProgramVersionRequest,
    @Caller() caller: FinanceCaller,
  ): Promise<OfferProgramVersion> {
    return this.settings.newProgram(body, caller);
  }
}
