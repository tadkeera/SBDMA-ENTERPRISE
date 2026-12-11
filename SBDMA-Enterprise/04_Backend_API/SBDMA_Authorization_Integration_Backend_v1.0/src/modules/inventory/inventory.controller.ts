import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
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
    const holdId = await this.inventory.placeHold(actor, {
      lotId: dto.lotId,
      locationId: dto.locationId,
      quantity: Number(dto.quantity),
      holdNo: dto.holdNo,
      reason: dto.reason,
      sourceSchema: 'logistics',
      sourceTable: dto.sourceReference.type,
      sourceId: dto.sourceReference.id,
      idempotencyKey: requireIdempotencyKey(key),
      evidenceDocumentIds: dto.evidenceDocumentIds,
    });
    return { holdId, lotId: dto.lotId, locationId: dto.locationId, quantity: dto.quantity };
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
