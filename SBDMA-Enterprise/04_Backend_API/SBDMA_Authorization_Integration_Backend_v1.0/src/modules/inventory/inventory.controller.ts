import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { requireIdempotencyKey } from '../../common/auth/idempotency-key';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { HoldsCommandService } from '../holds/holds-command.service';
import { InventoryCommandService } from './inventory-command.service';

const QUANTITY_PATTERN = /^[0-9]+(\.[0-9]{1,3})?$/;
const SIGNED_QUANTITY_PATTERN = /^-?[0-9]+(\.[0-9]{1,3})?$/;

export class SourceReferenceDto {
  @IsString()
  type: string;

  @IsUUID()
  id: string;
}

export class StockReceiptDto {
  @IsUUID()
  lotId: string;

  @IsUUID()
  locationId: string;

  @IsString()
  @Matches(QUANTITY_PATTERN)
  quantity: string;

  @IsString()
  @MinLength(3)
  reason: string;

  @ValidateNested()
  @Type(() => SourceReferenceDto)
  sourceReference: SourceReferenceDto;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  evidenceDocumentIds?: string[];
}

export class HoldDto {
  @IsUUID()
  lotId: string;

  @IsUUID()
  locationId: string;

  @IsString()
  @Matches(QUANTITY_PATTERN)
  quantity: string;

  @IsString()
  holdNo: string;

  @IsString()
  @MinLength(3)
  reason: string;

  @IsOptional()
  @IsIn(['PRODUCT', 'BATCH', 'QUANTITY'])
  scopeType?: string;

  @IsOptional()
  @IsIn([
    'QUALITY_SUSPECT',
    'LAB_FAILURE',
    'INSPECTION_FINDING',
    'REGULATORY_ORDER',
    'RECALL',
    'DOCUMENT_MISMATCH',
    'OTHER',
  ])
  reasonCode?: string;

  @IsOptional()
  @IsString()
  legalReference?: string;

  @IsOptional()
  @IsUUID()
  inspectionId?: string;

  @IsOptional()
  @IsUUID()
  laboratoryResultId?: string;

  @ValidateNested()
  @Type(() => SourceReferenceDto)
  sourceReference: SourceReferenceDto;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  evidenceDocumentIds?: string[];
}

export class ReleaseHoldDto {
  @IsString()
  @Matches(QUANTITY_PATTERN)
  quantity: string;

  @IsString()
  @MinLength(3)
  reason: string;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  evidenceDocumentIds?: string[];
}

export class HoldDecisionDto {
  @IsString()
  @MinLength(3)
  reason: string;
}

export class IssueStockDto {
  @IsUUID()
  lotId: string;

  @IsUUID()
  locationId: string;

  @IsString()
  @Matches(QUANTITY_PATTERN)
  quantity: string;

  @IsString()
  @MinLength(3)
  reason: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => SourceReferenceDto)
  sourceReference?: SourceReferenceDto;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  evidenceDocumentIds?: string[];
}

export class TransferStockDto {
  @IsUUID()
  lotId: string;

  @IsUUID()
  fromLocationId: string;

  @IsUUID()
  toLocationId: string;

  @IsString()
  @Matches(QUANTITY_PATTERN)
  quantity: string;

  @IsString()
  @MinLength(3)
  reason: string;
}

export class AdjustStockDto {
  @IsUUID()
  lotId: string;

  @IsUUID()
  locationId: string;

  @IsString()
  @Matches(SIGNED_QUANTITY_PATTERN)
  quantityDelta: string;

  @IsString()
  @MinLength(3)
  reason: string;
}

export class QuarantineStockDto {
  @IsUUID()
  lotId: string;

  @IsUUID()
  locationId: string;

  @IsString()
  @Matches(QUANTITY_PATTERN)
  quantity: string;

  @IsString()
  @MinLength(3)
  reason: string;

  @IsOptional()
  @IsString()
  legalReference?: string;

  @IsOptional()
  @IsUUID()
  inspectionId?: string;

  @IsOptional()
  @IsUUID()
  laboratoryResultId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  evidenceDocumentIds?: string[];
}

export class ReleaseQuarantineDto {
  @IsString()
  @Matches(QUANTITY_PATTERN)
  quantity: string;

  @IsString()
  @MinLength(3)
  reason: string;
}

export class CreateLocationDto {
  @IsString()
  locationCode: string;

  @IsString()
  @MinLength(2)
  nameAr: string;

  @IsIn(['PORT', 'AIRPORT', 'WAREHOUSE', 'CUSTOMS', 'LAB', 'DISTRIBUTOR', 'OTHER'])
  locationType: string;

  @IsOptional()
  @IsUUID()
  facilityId?: string;

  @IsOptional()
  @IsUUID()
  parentLocationId?: string;

  @IsOptional()
  @IsString()
  governorateCode?: string;
}

export class CreateLotDto {
  @IsUUID()
  presentationId: string;

  @IsString()
  @MinLength(1)
  lotNumber: string;

  @IsOptional()
  @IsDateString()
  manufactureDate?: string;

  @IsOptional()
  @IsDateString()
  expiryDate?: string;

  @IsOptional()
  @IsUUID()
  manufacturerId?: string;

  @IsOptional()
  @IsUUID()
  registrationId?: string;
}

export class CreateStockCountDto {
  @IsUUID()
  locationId: string;

  @IsString()
  @MinLength(3)
  countNo: string;
}

export class StockCountLineDto {
  @IsUUID()
  lotId: string;

  @IsString()
  @Matches(QUANTITY_PATTERN)
  countedQuantity: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class ListAccountsQueryDto {
  @IsOptional()
  @IsUUID()
  lot_id?: string;

  @IsOptional()
  @IsUUID()
  location_id?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page_size?: number;
}

export class ShipmentLineDto {
  @IsUUID()
  lotId: string;

  @IsString()
  @Matches(QUANTITY_PATTERN)
  declaredQuantity: string;

  @IsOptional()
  @IsString()
  unitCode?: string;
}

export class CreateShipmentDto {
  @IsString()
  shipmentNo: string;

  @IsUUID()
  importerId: string;

  @IsOptional()
  @IsString()
  arrivalReference?: string;

  @IsOptional()
  @IsDateString()
  arrivalDate?: string;

  @IsOptional()
  @IsString()
  originCountryCode?: string;

  @IsOptional()
  @IsString()
  portOfEntry?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ShipmentLineDto)
  lines: ShipmentLineDto[];
}

@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryCommandService,
    private readonly holds: HoldsCommandService,
  ) {}

  @Get('accounts')
  @RequirePermission('inventory.view')
  async accounts(
    @Actor() actor: AuthenticatedActor,
    @Query() query: ListAccountsQueryDto,
  ) {
    const page = query.page ?? 1;
    const pageSize = Math.min(100, query.page_size ?? 25);
    const result = await this.inventory.listAccounts(actor, {
      lotId: query.lot_id,
      locationId: query.location_id,
      page,
      pageSize,
    });
    return {
      data: result.rows,
      meta: {
        page,
        page_size: pageSize,
        total_items: result.total,
        total_pages: Math.ceil(result.total / pageSize),
      },
    };
  }

  @Post('receipts')
  @RequirePermission('inventory.receive')
  async receive(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: StockReceiptDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const transactionId = await this.inventory.receiveStock(actor, {
      lotId: dto.lotId,
      locationId: dto.locationId,
      quantity: Number(dto.quantity),
      referenceId: dto.sourceReference.id,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
      evidenceDocumentIds: dto.evidenceDocumentIds,
    });
    return { transactionId, lotId: dto.lotId, locationId: dto.locationId, quantity: dto.quantity };
  }

  @Post('holds')
  @RequirePermission('inventory.hold')
  async placeHold(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: HoldDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const holdId = await this.inventory.requestHold(actor, {
      lotId: dto.lotId,
      locationId: dto.locationId,
      quantity: Number(dto.quantity),
      holdNo: dto.holdNo,
      reason: dto.reason,
      reasonCode: dto.reasonCode,
      legalReference: dto.legalReference,
      inspectionId: dto.inspectionId,
      laboratoryResultId: dto.laboratoryResultId,
      sourceSchema: 'logistics',
      sourceTable: dto.sourceReference.type,
      sourceId: dto.sourceReference.id,
      scopeType: dto.scopeType,
      idempotencyKey: requireIdempotencyKey(key),
      evidenceDocumentIds: dto.evidenceDocumentIds,
    });
    return {
      holdId,
      status: 'PENDING_APPROVAL',
      lotId: dto.lotId,
      locationId: dto.locationId,
      quantity: dto.quantity,
    };
  }

  @Post('holds/:holdId/partial-release')
  @RequirePermission('inventory.release_hold')
  async partialRelease(
    @Actor() actor: AuthenticatedActor,
    @Param('holdId') holdId: string,
    @Body() dto: ReleaseHoldDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const transactionId = await this.holds.releaseHold(actor, {
      holdId,
      quantity: Number(dto.quantity),
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { transactionId, holdId, quantity: dto.quantity };
  }

  @Post('holds/:holdId/approve')
  @RequirePermission('inventory.approve')
  async approveHold(
    @Actor() actor: AuthenticatedActor,
    @Param('holdId') holdId: string,
    @Body() dto: HoldDecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const resultId = await this.holds.approveHold(actor, {
      holdId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { holdId: resultId, status: 'ACTIVE' };
  }

  @Post('holds/:holdId/reject')
  @RequirePermission('inventory.approve')
  async rejectHold(
    @Actor() actor: AuthenticatedActor,
    @Param('holdId') holdId: string,
    @Body() dto: HoldDecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const resultId = await this.holds.rejectHold(actor, {
      holdId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { holdId: resultId, status: 'REJECTED' };
  }

  @Post('holds/:holdId/release')
  @RequirePermission('inventory.release_hold')
  async releaseHoldFull(
    @Actor() actor: AuthenticatedActor,
    @Param('holdId') holdId: string,
    @Body() dto: HoldDecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const transactionId = await this.holds.releaseHoldFull(actor, {
      holdId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { transactionId, holdId, status: 'RELEASED' };
  }

  @Get('holds')
  @RequirePermission('inventory.view')
  listHolds(
    @Actor() actor: AuthenticatedActor,
    @Query('lotId') lotId?: string,
    @Query('locationId') locationId?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventory.listHolds(actor, {
      lotId,
      locationId,
      status,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('holds/:holdId')
  @RequirePermission('inventory.view')
  getHold(
    @Actor() actor: AuthenticatedActor,
    @Param('holdId') holdId: string,
  ) {
    return this.inventory.getHold(actor, holdId);
  }

  @Post('issues')
  @RequirePermission('inventory.issue')
  async issueStock(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: IssueStockDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const transactionId = await this.inventory.issueStock(actor, {
      lotId: dto.lotId,
      locationId: dto.locationId,
      quantity: Number(dto.quantity),
      referenceSchema: dto.sourceReference?.type ? 'logistics' : undefined,
      referenceTable: dto.sourceReference?.type,
      referenceId: dto.sourceReference?.id,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
      evidenceDocumentIds: dto.evidenceDocumentIds,
    });
    return { transactionId, lotId: dto.lotId, locationId: dto.locationId, quantity: dto.quantity };
  }

  @Post('transfers')
  @RequirePermission('inventory.transfer')
  async transferStock(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: TransferStockDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const transactionId = await this.inventory.transferStock(actor, {
      lotId: dto.lotId,
      fromLocationId: dto.fromLocationId,
      toLocationId: dto.toLocationId,
      quantity: Number(dto.quantity),
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return {
      transactionId,
      lotId: dto.lotId,
      fromLocationId: dto.fromLocationId,
      toLocationId: dto.toLocationId,
      quantity: dto.quantity,
    };
  }

  @Post('adjustments')
  @RequirePermission('inventory.adjust')
  async adjustStock(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: AdjustStockDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const transactionId = await this.inventory.adjustStock(actor, {
      lotId: dto.lotId,
      locationId: dto.locationId,
      quantityDelta: Number(dto.quantityDelta),
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return {
      transactionId,
      lotId: dto.lotId,
      locationId: dto.locationId,
      quantityDelta: dto.quantityDelta,
    };
  }

  @Get('ledger')
  @RequirePermission('inventory.view')
  listLedger(
    @Actor() actor: AuthenticatedActor,
    @Query('lotId') lotId?: string,
    @Query('locationId') locationId?: string,
    @Query('movementType') movementType?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventory.listLedger(actor, {
      lotId,
      locationId,
      movementType,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('locations')
  @RequirePermission('inventory.view')
  listLocations(
    @Query('locationType') locationType?: string,
    @Query('parentLocationId') parentLocationId?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventory.listLocations({
      locationType,
      parentLocationId,
      search,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('locations')
  @RequirePermission('inventory.create')
  createLocation(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateLocationDto,
  ) {
    return this.inventory.createLocation(actor, {
      locationCode: dto.locationCode,
      nameAr: dto.nameAr,
      locationType: dto.locationType,
      facilityId: dto.facilityId,
      parentLocationId: dto.parentLocationId,
      governorateCode: dto.governorateCode,
    });
  }

  @Get('lots')
  @RequirePermission('inventory.view')
  listLots(
    @Query('search') search?: string,
    @Query('presentationId') presentationId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventory.listLots({
      search,
      presentationId,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('lots')
  @RequirePermission('inventory.create')
  createLot(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateLotDto,
  ) {
    return this.inventory.createLot(actor, {
      presentationId: dto.presentationId,
      lotNumber: dto.lotNumber,
      manufactureDate: dto.manufactureDate,
      expiryDate: dto.expiryDate,
      manufacturerId: dto.manufacturerId,
      registrationId: dto.registrationId,
    });
  }

  @Get('lots/:lotId/trace')
  @RequirePermission('inventory.view')
  getLotTrace(
    @Actor() actor: AuthenticatedActor,
    @Param('lotId') lotId: string,
  ) {
    return this.inventory.getLotTrace(actor, lotId);
  }

  @Get('quarantines')
  @RequirePermission('inventory.view')
  listQuarantines(
    @Actor() actor: AuthenticatedActor,
    @Query('lotId') lotId?: string,
    @Query('locationId') locationId?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventory.listQuarantines(actor, {
      lotId,
      locationId,
      status,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('quarantines')
  @RequirePermission('inventory.quarantine')
  async quarantineStock(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: QuarantineStockDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const quarantineId = await this.inventory.quarantineStock(actor, {
      lotId: dto.lotId,
      locationId: dto.locationId,
      quantity: Number(dto.quantity),
      reason: dto.reason,
      legalReference: dto.legalReference,
      inspectionId: dto.inspectionId,
      laboratoryResultId: dto.laboratoryResultId,
      idempotencyKey: requireIdempotencyKey(key),
      evidenceDocumentIds: dto.evidenceDocumentIds,
    });
    return {
      quarantineId,
      status: 'ACTIVE',
      lotId: dto.lotId,
      locationId: dto.locationId,
      quantity: dto.quantity,
    };
  }

  @Post('quarantines/:quarantineId/release')
  @RequirePermission('inventory.release_quarantine')
  async releaseQuarantine(
    @Actor() actor: AuthenticatedActor,
    @Param('quarantineId') quarantineId: string,
    @Body() dto: ReleaseQuarantineDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const transactionId = await this.inventory.releaseQuarantine(actor, {
      quarantineId,
      quantity: Number(dto.quantity),
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { transactionId, quarantineId, quantity: dto.quantity };
  }

  @Post('stock-counts')
  @RequirePermission('inventory.reconcile')
  async createStockCount(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateStockCountDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const stockCountId = await this.inventory.createStockCount(actor, {
      locationId: dto.locationId,
      countNo: dto.countNo,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { stockCountId, countNo: dto.countNo, locationId: dto.locationId };
  }

  @Get('stock-counts')
  @RequirePermission('inventory.view')
  listStockCounts(
    @Actor() actor: AuthenticatedActor,
    @Query('locationId') locationId?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventory.listStockCounts(actor, {
      locationId,
      status,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('stock-counts/:stockCountId')
  @RequirePermission('inventory.view')
  getStockCount(
    @Actor() actor: AuthenticatedActor,
    @Param('stockCountId') stockCountId: string,
  ) {
    return this.inventory.getStockCount(actor, stockCountId);
  }

  @Post('stock-counts/:stockCountId/lines')
  @RequirePermission('inventory.reconcile')
  async recordStockCountLine(
    @Actor() actor: AuthenticatedActor,
    @Param('stockCountId') stockCountId: string,
    @Body() dto: StockCountLineDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const lineId = await this.inventory.recordStockCountLine(actor, {
      stockCountId,
      lotId: dto.lotId,
      countedQuantity: Number(dto.countedQuantity),
      notes: dto.notes,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return {
      lineId,
      stockCountId,
      lotId: dto.lotId,
      countedQuantity: dto.countedQuantity,
    };
  }

  @Post('stock-counts/:stockCountId/review')
  @RequirePermission('inventory.review')
  async reviewStockCount(
    @Actor() actor: AuthenticatedActor,
    @Param('stockCountId') stockCountId: string,
    @Headers('idempotency-key') key?: string,
  ) {
    const resultId = await this.inventory.reviewStockCount(actor, {
      stockCountId,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { stockCountId: resultId, status: 'REVIEWED' };
  }

  @Post('stock-counts/:stockCountId/apply')
  @RequirePermission('inventory.approve')
  async applyStockCount(
    @Actor() actor: AuthenticatedActor,
    @Param('stockCountId') stockCountId: string,
    @Body() dto: HoldDecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const resultId = await this.inventory.applyStockCount(actor, {
      stockCountId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { stockCountId: resultId, status: 'CLOSED' };
  }

  @Get('shipments')
  @RequirePermission('inventory.view')
  shipments(@Query('status') status?: string, @Query('limit') limit?: string) {
    return this.inventory.listShipments(status, Number(limit ?? 100));
  }

  @Post('shipments')
  @RequirePermission('import.create')
  createShipment(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateShipmentDto,
  ) {
    return this.inventory.createShipment(actor, {
      shipmentNo: dto.shipmentNo,
      importerId: dto.importerId,
      arrivalReference: dto.arrivalReference,
      arrivalDate: dto.arrivalDate,
      originCountryCode: dto.originCountryCode,
      portOfEntry: dto.portOfEntry,
      lines: dto.lines.map((l) => ({
        lotId: l.lotId,
        declaredQuantity: Number(l.declaredQuantity),
        unitCode: l.unitCode,
      })),
    });
  }
}
