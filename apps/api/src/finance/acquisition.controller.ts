import { Body, Controller, HttpCode, Injectable, Post } from '@nestjs/common';
import {
  acquisitionPreviewRequestSchema,
  type AcquisitionPreview,
  type AcquisitionPreviewRequest,
} from '@ayvo/types';
import { ADMIN_PREFIX } from '../common/routes.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequirePermission } from '../identity/access.decorators.js';
import { computeAcquisition } from './acquisition-calc.js';
import { FinancePrismaService } from './finance-prisma.service.js';
import { rateInclude } from './transport-rates.service.js';

/** Reads Finance's price list, routes and rates (as known now); writes nothing. */
@Injectable()
export class AcquisitionService {
  constructor(private readonly prisma: FinancePrismaService) {}

  async preview(req: AcquisitionPreviewRequest): Promise<AcquisitionPreview> {
    const asOf = new Date();
    const [priceList, routes, rates] = await Promise.all([
      this.prisma.priceListVersion.findMany({ where: { currency: req.currency } }),
      this.prisma.transportRoute.findMany({
        where: { scope: 'ZONE' },
        include: {
          versions: {
            include: {
              rate: {
                select: {
                  id: true,
                  code: true,
                  siteCode: true,
                  countryCode: true,
                  postalFrom: true,
                  postalTo: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.transportRate.findMany({ include: rateInclude }),
    ]);
    return computeAcquisition(req, { priceList, routes, rates, asOf });
  }
}

/**
 * Obchod → Akvizice: interní kalkulace (PROPOSAL-SALES-CALC-TO-CONTRACT §4a, first cut): a read-only
 * preview in Finance, which owns the price list and the transport routes. The existing
 * finance:cost_rates_read (ADMIN) — no new permission; nothing is stored, no hotel or contract.
 */
@Controller(`${ADMIN_PREFIX}/finance/acquisition`)
export class AcquisitionController {
  constructor(private readonly acquisition: AcquisitionService) {}

  @RequirePermission('finance:cost_rates_read')
  @Post('preview')
  @HttpCode(200)
  preview(
    @Body(new ZodValidationPipe(acquisitionPreviewRequestSchema)) body: AcquisitionPreviewRequest,
  ): Promise<AcquisitionPreview> {
    return this.acquisition.preview(body);
  }
}
