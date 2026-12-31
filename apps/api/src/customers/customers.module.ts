import { Module } from '@nestjs/common';
import { SitesModule } from '../sites/sites.module.js';
import { FacilitiesController, FacilityTypesController } from './facilities.controller.js';
import { FacilitiesService } from './facilities.service.js';
import { HotelsController } from './hotels.controller.js';
import { HotelsService } from './hotels.service.js';

/**
 * customers module (doc 007, doc 028): hotels — one delivery address, contact and the fulfilment
 * site. Beside them (ADR 0053) facility types and facilities, a second source with its own FC
 * numbering and permissions. No contracts, billing or customer users here.
 */
@Module({
  imports: [SitesModule],
  controllers: [HotelsController, FacilitiesController, FacilityTypesController],
  providers: [HotelsService, FacilitiesService],
  exports: [HotelsService],
})
export class CustomersModule {}
