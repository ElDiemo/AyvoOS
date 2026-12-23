import {
  createFacilityRequestSchema,
  createFacilityTypeRequestSchema,
  facilityCodeSchema,
  facilityTypeStatusRequestSchema,
  type CreateFacilityRequest,
  type CreateFacilityTypeRequest,
  type FacilityDetail,
  type FacilitySummary,
  type FacilityType,
  type FacilityTypeStatusRequest,
  type FulfillmentSiteOption,
} from '@ayvo/types';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ADMIN_PREFIX } from '../common/routes.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequirePermission } from '../identity/access.decorators.js';
import { CurrentPrincipal } from '../identity/access.guard.js';
import type { Principal } from '../identity/principal.js';
import { FacilitiesService } from './facilities.service.js';
import { HotelsService } from './hotels.service.js';

/**
 * Zákazníci beside hotels (ADR 0053): facilities under facilities:* only — never hotels:*, and
 * the hotel routes never return a facility. Codes are FC only (a bare number is refused).
 */
@Controller(`${ADMIN_PREFIX}/facilities`)
export class FacilitiesController {
  constructor(
    private readonly facilities: FacilitiesService,
    private readonly hotels: HotelsService,
  ) {}

  @RequirePermission('facilities:read')
  @Get()
  list(): Promise<FacilitySummary[]> {
    return this.facilities.list();
  }

  /**
   * The same serving sites a hotel may have (active, with a created warehouse). A basis of a new
   * facility: creating needs manage AND read (ADR 0053), never manage alone.
   */
  @RequirePermission('facilities:manage', 'facilities:read')
  @Get('fulfillment-sites')
  fulfillmentSites(): Promise<FulfillmentSiteOption[]> {
    return this.hotels.fulfillmentSites();
  }

  @RequirePermission('facilities:read')
  @Get(':code')
  detail(
    @Param('code', new ZodValidationPipe(facilityCodeSchema)) code: string,
  ): Promise<FacilityDetail> {
    return this.facilities.detail(code);
  }

  /** A new FC: manage AND read (it answers with the facility's detail); manage alone gets 403. */
  @RequirePermission('facilities:manage', 'facilities:read')
  @Post()
  create(
    @Body(new ZodValidationPipe(createFacilityRequestSchema)) body: CreateFacilityRequest,
    @CurrentPrincipal() principal: Principal,
  ): Promise<FacilityDetail> {
    return this.facilities.create(principal.userId, body);
  }
}

/** Facility types (ADR 0053): data, never "Hotel"; managed only by the entrusted holder. */
@Controller(`${ADMIN_PREFIX}/facility-types`)
export class FacilityTypesController {
  constructor(private readonly facilities: FacilitiesService) {}

  @RequirePermission('facilities:types_manage')
  @Get()
  list(): Promise<FacilityType[]> {
    return this.facilities.types();
  }

  /** The type choice of the list and of "Přidat zařízení": also a type with no facility yet. */
  @RequirePermission('facilities:read')
  @Get('active')
  active(): Promise<FacilityType[]> {
    return this.facilities.activeTypes();
  }

  @RequirePermission('facilities:types_manage')
  @Post()
  create(
    @Body(new ZodValidationPipe(createFacilityTypeRequestSchema)) body: CreateFacilityTypeRequest,
    @CurrentPrincipal() principal: Principal,
  ): Promise<FacilityType> {
    return this.facilities.createType(principal.userId, body);
  }

  @RequirePermission('facilities:types_manage')
  @Post(':id/status')
  @HttpCode(200)
  setStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(facilityTypeStatusRequestSchema)) body: FacilityTypeStatusRequest,
    @CurrentPrincipal() principal: Principal,
  ): Promise<FacilityType> {
    return this.facilities.setTypeStatus(principal.userId, id, body);
  }
}
