import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  createTransportRouteRequestSchema,
  newTransportRouteVersionRequestSchema,
  type CreateTransportRouteRequest,
  type NewTransportRouteVersionRequest,
  type TransportRoute,
} from '@ayvo/types';
import { z } from 'zod';
import { ADMIN_PREFIX } from '../common/routes.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequirePermission } from '../identity/access.decorators.js';
import { Caller, type FinanceCaller } from './finance-access.guard.js';
import { TransportRoutesService } from './transport-routes.service.js';

const CODE = new ZodValidationPipe(z.string().regex(/^RT-\d{6,}$/));

/**
 * Finance → Dopravní trasy (ADR 0051): read with finance:cost_rates_read, record with
 * finance:cost_rates_manage (both ADMIN only) — the same permissions as the rates they choose.
 */
@Controller(`${ADMIN_PREFIX}/finance/transport-routes`)
export class TransportRoutesController {
  constructor(private readonly routes: TransportRoutesService) {}

  @RequirePermission('finance:cost_rates_read')
  @Get()
  list(): Promise<TransportRoute[]> {
    return this.routes.list();
  }

  @RequirePermission('finance:cost_rates_manage')
  @Post()
  create(
    @Body(new ZodValidationPipe(createTransportRouteRequestSchema))
    body: CreateTransportRouteRequest,
    @Caller() caller: FinanceCaller,
  ): Promise<TransportRoute> {
    return this.routes.create(body, caller);
  }

  @RequirePermission('finance:cost_rates_manage')
  @Post(':code/versions')
  newVersion(
    @Param('code', CODE) code: string,
    @Body(new ZodValidationPipe(newTransportRouteVersionRequestSchema))
    body: NewTransportRouteVersionRequest,
    @Caller() caller: FinanceCaller,
  ): Promise<TransportRoute> {
    return this.routes.newVersion(code, body, caller);
  }
}
