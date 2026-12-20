import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  createTransportRouteRequestSchema,
  isoDateSchema,
  newTransportRouteVersionRequestSchema,
  type CreateTransportRouteRequest,
  type NewTransportRouteVersionRequest,
  type TransportRoute,
  type TransportRouteEffective,
} from '@ayvo/types';
import { z } from 'zod';
import { ADMIN_PREFIX } from '../common/routes.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequirePermission } from '../identity/access.decorators.js';
import { pragueDay } from './cost-rates.service.js';
import { Caller, type FinanceCaller } from './finance-access.guard.js';
import { TransportRoutesService } from './transport-routes.service.js';

const CODE = new ZodValidationPipe(z.string().regex(/^RT-\d{6,}$/));
const effectiveQuery = z.strictObject({
  hotelId: z.uuid(),
  /** A real calendar day (2026-02-31 is refused, never rolled into March). */
  day: isoDateSchema.optional(),
});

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

  /** What prices a hotel's transport on a day, per direction (read only). */
  @RequirePermission('finance:cost_rates_read')
  @Get('effective')
  effective(
    @Query(new ZodValidationPipe(effectiveQuery)) q: z.infer<typeof effectiveQuery>,
    @Caller() caller: FinanceCaller,
  ): Promise<TransportRouteEffective> {
    return this.routes.effective(q.hotelId, q.day ?? pragueDay(), caller);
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
