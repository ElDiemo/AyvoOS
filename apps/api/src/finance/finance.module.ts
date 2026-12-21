import { FinancePortalPrismaService } from './finance-portal-prisma.service.js';
import {
  FinancePortalInvoicesController,
  FinancePortalRequestLimit,
} from './portal-invoices.controller.js';
import { FinancePortalInvoicesService } from './portal-invoices.service.js';
import { FinancePortalGrantsController } from './portal-grants.controller.js';
import { FinancePortalGrantsService } from './portal-grants.service.js';
import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { AccountingExportsService } from './accounting-exports.service.js';
import { AyvoResultController, AyvoResultService } from './ayvo-result.controller.js';
import { AcquisitionController, AcquisitionService } from './acquisition.controller.js';
import { OfferQuoteController, OfferQuoteService } from './offer-quote.controller.js';
import { TransportRatesController } from './transport-rates.controller.js';
import { TransportRatesService } from './transport-rates.service.js';
import { TransportRoutesController } from './transport-routes.controller.js';
import { TransportRoutesService } from './transport-routes.service.js';
import { CostRatesController } from './cost-rates.controller.js';
import { CostRatesService } from './cost-rates.service.js';
import { EconomicSettingsController } from './economic-settings.controller.js';
import { EconomicSettingsService } from './economic-settings.service.js';
import { BillingSettingsController } from './billing-settings.controller.js';
import { CommissionClosingService } from './commission-closing.service.js';
import { CommissionsController } from './commissions.controller.js';
import { BillingSettingsService } from './billing-settings.service.js';
import { BillingTermsService } from './billing-terms.service.js';
import { InvoiceDeliveriesController } from './invoice-deliveries.controller.js';
import { InvoiceDeliveriesService } from './invoice-deliveries.service.js';
import { InvoiceDeliveryRunner } from './invoice-delivery-runner.service.js';
import { createInvoiceMailTransport, INVOICE_MAIL_TRANSPORT } from './invoice-mail-transport.js';
import { InvoicesController } from './invoices.controller.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { InvoicesService } from './invoices.service.js';
import { IssuerSettingsController } from './issuer-settings.controller.js';
import { IssuerSettingsService } from './issuer-settings.service.js';
import { BankController } from './bank.controller.js';
import { BankSyncService } from './bank-sync.service.js';
import { FinanceController } from './finance.controller.js';
import { FinanceDocumentsService } from './finance-documents.service.js';
import { FINANCE_ENV, type FinanceEnv } from './finance-env.js';
import { FinanceHealthController } from './finance-health.controller.js';
import { FinanceOperations } from './finance-operations.js';
import { FinancePrismaService } from './finance-prisma.service.js';

/**
 * The Finance feature (doc 039, doc 040, doc 041): received documents (N1), the export for the
 * accountant (N2), hotel billing settings (N3A-1), our company with its invoice bank accounts
 * (N3A-2a) and the bank transactions read from RB Premium API (N3B-1). Runs only in the Finance unit
 * (FinanceAppModule, ADR 0039) — never inside the core API. Owns schema `finance`; everything
 * of the core comes through CoreClient. Company-wide (no site); FINANCE stays a planned role.
 */
@Module({
  imports: [
    MulterModule.registerAsync({
      inject: [FINANCE_ENV],
      useFactory: (env: FinanceEnv) => ({
        // In memory (bounded); validated by content.
        limits: { fileSize: env.FINANCE_DOCUMENT_MAX_BYTES, files: 1, fields: 20, parts: 21 },
      }),
    }),
  ],
  controllers: [
    FinanceController,
    BillingSettingsController,
    CostRatesController,
    EconomicSettingsController,
    TransportRatesController,
    AcquisitionController,
    OfferQuoteController,
    TransportRoutesController,
    AyvoResultController,
    CommissionsController,
    IssuerSettingsController,
    InvoicesController,
    InvoiceDeliveriesController,
    PaymentsController,
    BankController,
    FinanceHealthController,
    FinancePortalGrantsController,
    FinancePortalInvoicesController,
  ],
  providers: [
    FinancePortalGrantsService,
    FinancePortalPrismaService,
    FinancePortalInvoicesService,
    FinancePortalRequestLimit,
    FinanceDocumentsService,
    AccountingExportsService,
    BillingSettingsService,
    CostRatesService,
    EconomicSettingsService,
    TransportRatesService,
    AcquisitionService,
    OfferQuoteService,
    TransportRoutesService,
    AyvoResultService,
    CommissionClosingService,
    BillingTermsService,
    IssuerSettingsService,
    InvoicesService,
    InvoiceDeliveriesService,
    InvoiceDeliveryRunner,
    {
      provide: INVOICE_MAIL_TRANSPORT,
      inject: [FINANCE_ENV],
      useFactory: (env: FinanceEnv) => createInvoiceMailTransport(env),
    },
    PaymentsService,
    BankSyncService,
    FinancePrismaService,
    FinanceOperations,
  ],
})
export class FinanceModule {}
