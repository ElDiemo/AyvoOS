import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  newCostRateVersionSchema,
  type CostRatesOverview,
  type CostRateVersion,
  type NewCostRateVersionRequest,
} from '@ayvo/types';
import { ADMIN_PREFIX } from '../common/routes.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequirePermission } from '../identity/access.decorators.js';
import { CostRatesService } from './cost-rates.service.js';
import { Caller, type FinanceCaller } from './finance-access.guard.js';

/**
 * Finance → Nastavení → Nákladové sazby (ADR 0050): read with `finance:cost_rates_read`, record a
 * new version with `finance:cost_rates_manage` — both ADMIN only in the first version.
 */
@Controller(`${ADMIN_PREFIX}/finance/cost-rates`)
export class CostRatesController {
  constructor(private readonly rates: CostRatesService) {}

  @RequirePermission('finance:cost_rates_read')
  @Get()
  overview(@Caller() caller: FinanceCaller): Promise<CostRatesOverview> {
    return this.rates.overview(caller);
  }

  @RequirePermission('finance:cost_rates_manage')
  @Post()
  newVersion(
    @Body(new ZodValidationPipe(newCostRateVersionSchema)) body: NewCostRateVersionRequest,
    @Caller() caller: FinanceCaller,
  ): Promise<CostRateVersion> {
    return this.rates.newVersion(body, caller);
  }
}
