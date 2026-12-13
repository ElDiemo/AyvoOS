import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { financeResultQuerySchema, type FinanceResult, type FinanceResultQuery } from '@ayvo/types';
import { ADMIN_PREFIX } from '../common/routes.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { Prisma } from '../generated/finance-prisma/client.js';
import { RequirePermission } from '../identity/access.decorators.js';
import { computeResult } from './ayvo-result.js';
import { CoreClient } from './core-client.js';
import { priceTransport } from './transport-route-select.js';
import { rateInclude } from './transport-rates.service.js';
import { Caller, type FinanceCaller } from './finance-access.guard.js';
import { FinancePrismaService } from './finance-prisma.service.js';

/** Reads the month's own invoices and rates, the core's measured quantities; writes nothing. */
@Injectable()
export class AyvoResultService {
  constructor(
    private readonly prisma: FinancePrismaService,
    private readonly core: CoreClient,
  ) {}

  async result(q: FinanceResultQuery, caller: FinanceCaller): Promise<FinanceResult> {
    const asOf = q.asOf ? new Date(q.asOf) : new Date();
    const periodMonth = new Date(`${q.month}-01T00:00:00.000Z`);
    const [invoices, rates, quantities] = await Promise.all([
      this.prisma.invoice.findMany({
        // Issued by asOf and not cancelled by then: the answer of a past moment is reproducible.
        where: { periodMonth, issuedAt: { lte: asOf } },
        select: {
          currency: true,
          kind: true,
          // Revenue without VAT: the lines (billed rooms × price), never a total with tax.
          lines: { select: { amount: true } },
          cancellation: { select: { cancelledAt: true } },
        },
      }),
      this.prisma.costRateVersion.findMany({ where: { recordedAt: { lte: asOf } } }),
      // The same cutoff for the core's quantities as for Finance's invoices and rates.
      this.core.operatingQuantities(caller.sessionToken, q.month, asOf),
    ]);
    // Routes and transport rates as known at asOf (versions recorded later are left out).
    const transport = quantities.transport
      ? priceTransport({
          movements: quantities.transport.movements,
          unattributedReturns: quantities.transport.unattributedReturns,
          routes: await this.prisma.transportRoute.findMany({
            include: {
              versions: {
                where: { recordedAt: { lte: asOf } },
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
          rates: await this.prisma.transportRate.findMany({ include: rateInclude }),
          asOf,
        })
      : null;
    return computeResult({
      month: q.month,
      asOf,
      invoices: invoices
        .filter((i) => !i.cancellation || i.cancellation.cancelledAt > asOf)
        .map((i) => ({
          currency: i.currency,
          amount: i.lines.reduce((sum, l) => sum.plus(l.amount), new Prisma.Decimal(0)).toFixed(),
          kind: i.kind,
        })),
      quantities,
      rates,
      transport,
    });
  }
}

/**
 * Finance → Výsledek AYVO (ADR 0050 §5): one month, computed on read. Read with
 * finance:cost_rates_read (ADMIN only, also checked by the core for the quantities).
 */
@Controller(`${ADMIN_PREFIX}/finance/result`)
export class AyvoResultController {
  constructor(private readonly results: AyvoResultService) {}

  @RequirePermission('finance:cost_rates_read')
  @Get()
  result(
    @Query(new ZodValidationPipe(financeResultQuerySchema)) q: FinanceResultQuery,
    @Caller() caller: FinanceCaller,
  ): Promise<FinanceResult> {
    return this.results.result(q, caller);
  }
}
