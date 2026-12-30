import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module.js';
import { CommissionsModule } from '../commissions/commissions.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { PortalGrantsModule } from '../portal-grants/portal-grants.module.js';
import { ProcurementModule } from '../procurement/procurement.module.js';
import { FinanceContractController } from './finance-contract.controller.js';

/**
 * The core's side of the Finance unit (ADR 0039): the internal contract only. Finance itself
 * runs in its own container (apps/api/src/finance, `node dist/finance/main.js`).
 */
@Module({
  imports: [
    ProcurementModule,
    CustomersModule,
    PortalGrantsModule,
    CommissionsModule,
    CatalogModule,
  ],
  controllers: [FinanceContractController],
})
export class FinanceContractModule {}
