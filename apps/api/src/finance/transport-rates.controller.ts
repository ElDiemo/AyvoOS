import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  createTransportRateSchema,
  newTransportRateVersionSchema,
  transportQuoteRequestSchema,
  type CreateTransportRateRequest,
  type NewTransportRateVersionRequest,
  type TransportQuote,
  type TransportQuoteRequest,
  type TransportRate,
} from '@ayvo/types';
import { z } from 'zod';
import { ADMIN_PREFIX } from '../common/routes.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequirePermission } from '../identity/access.decorators.js';
import { Caller, type FinanceCaller } from './finance-access.guard.js';
import { TransportRatesService } from './transport-rates.service.js';

const CODE = new ZodValidationPipe(z.string().regex(/^TR-\d{6,}$/));

/**
 * Finance → Nastavení → Dopravní sazby (ADR 0050 §5): read and quote with
 * finance:cost_rates_read, record with finance:cost_rates_manage (both ADMIN only).
 */
@Controller(`${ADMIN_PREFIX}/finance/transport-rates`)
export class TransportRatesController {
  constructor(private readonly rates: TransportRatesService) {}

  @RequirePermission('finance:cost_rates_read')
  @Get()
  list(): Promise<TransportRate[]> {
    return this.rates.list();
  }

  @RequirePermission('finance:cost_rates_manage')
  @Post()
  create(
    @Body(new ZodValidationPipe(createTransportRateSchema)) body: CreateTransportRateRequest,
    @Caller() caller: FinanceCaller,
  ): Promise<TransportRate> {
    return this.rates.create(body, caller);
  }

  @RequirePermission('finance:cost_rates_manage')
  @Post(':code/versions')
  newVersion(
    @Param('code', CODE) code: string,
    @Body(new ZodValidationPipe(newTransportRateVersionSchema))
    body: NewTransportRateVersionRequest,
    @Caller() caller: FinanceCaller,
  ): Promise<TransportRate> {
    return this.rates.newVersion(code, body, caller);
  }

  /** A read-only quote (never a carrier call, never a shipment change). */
  @RequirePermission('finance:cost_rates_read')
  @Post('quote')
  @HttpCode(200)
  quote(
    @Body(new ZodValidationPipe(transportQuoteRequestSchema)) body: TransportQuoteRequest,
    @Caller() caller: FinanceCaller,
  ): Promise<TransportQuote> {
    return this.rates.quote(body, caller);
  }
}
