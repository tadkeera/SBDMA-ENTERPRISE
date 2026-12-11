import { Body, Controller, Headers, Param, Post } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { requireIdempotencyKey } from '../../common/auth/idempotency-key';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { TransportCommandService } from './transport-command.service';

const QUANTITY_PATTERN = /^[0-9]+(\.[0-9]{1,3})?$/;

export class ApprovePermitDto {
  @IsString()
  @MinLength(3)
  decisionReason: string;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  evidenceDocumentIds?: string[];
}

export class ManifestLineDto {
  @IsUUID()
  permitLineId: string;

  @IsString()
  @Matches(QUANTITY_PATTERN)
  quantity: string;
}

export class CreateManifestDto {
  @IsString()
  manifestNo: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ManifestLineDto)
  lines: ManifestLineDto[];
}

export class DispatchManifestDto {
  @IsString()
  dispatchReference: string;

  @IsDateString()
  dispatchedAt: string;

  @IsOptional()
  @IsString()
  sealNumber?: string;

  @IsOptional()
  @IsString()
  vehicleReference?: string;

  @IsOptional()
  @IsString()
  carrierReference?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  evidenceDocumentIds?: string[];
}

export class ReceiptLineDto {
  @IsUUID()
  permitLineId: string;

  @IsString()
  @Matches(QUANTITY_PATTERN)
  receivedQuantity: string;

  @IsIn(['ACCEPTED', 'DAMAGED', 'SHORT', 'EXCESS_REPORTED', 'REJECTED'])
  conditionStatus: string;

  @IsOptional()
  @IsString()
  discrepancyReason?: string;
}

export class TransportReceiptDto {
  @IsUUID()
  permitId: string;

  @IsUUID()
  destinationLocationId: string;

  @IsOptional()
  @IsDateString()
  receivedAt?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReceiptLineDto)
  lines: ReceiptLineDto[];

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  evidenceDocumentIds?: string[];
}

export class UnreserveDto {
  @IsString()
  @Matches(QUANTITY_PATTERN)
  quantity: string;

  @IsString()
  @MinLength(3)
  reason: string;
}

@Controller('transport')
export class TransportController {
  constructor(private readonly transport: TransportCommandService) {}

  @Post('permits/:permitId/approve-and-reserve')
  @RequirePermission('transport.approve')
  approveAndReserve(
    @Actor() actor: AuthenticatedActor,
    @Param('permitId') permitId: string,
    @Body() dto: ApprovePermitDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.transport.approvePermitAndReserveAll(actor, {
      permitId,
      decisionReason: dto.decisionReason,
      evidenceDocumentIds: dto.evidenceDocumentIds,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('permits/:permitId/manifests')
  @RequirePermission('transport.dispatch')
  async createManifest(
    @Actor() actor: AuthenticatedActor,
    @Param('permitId') permitId: string,
    @Body() dto: CreateManifestDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const manifestId = await this.transport.openManifest(actor, {
      permitId,
      manifestNo: dto.manifestNo,
      lines: dto.lines.map((l) => ({
        permitLineId: l.permitLineId,
        quantity: Number(l.quantity),
      })),
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { manifestId, permitId, manifestNo: dto.manifestNo };
  }

  @Post('manifests/:manifestId/dispatch')
  @RequirePermission('transport.dispatch')
  dispatch(
    @Actor() actor: AuthenticatedActor,
    @Param('manifestId') manifestId: string,
    @Body() dto: DispatchManifestDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.transport.dispatchManifest(actor, {
      manifestId,
      dispatchReference: dto.dispatchReference,
      dispatchedAt: dto.dispatchedAt,
      sealNumber: dto.sealNumber,
      vehicleReference: dto.vehicleReference,
      carrierReference: dto.carrierReference,
      evidenceDocumentIds: dto.evidenceDocumentIds,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('receipts')
  @RequirePermission('transport.receive')
  receipt(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: TransportReceiptDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.transport.createReceipt(actor, {
      permitId: dto.permitId,
      destinationLocationId: dto.destinationLocationId,
      receivedAt: dto.receivedAt,
      lines: dto.lines.map((l) => ({
        permitLineId: l.permitLineId,
        receivedQuantity: Number(l.receivedQuantity),
        conditionStatus: l.conditionStatus,
        discrepancyReason: l.discrepancyReason,
      })),
      evidenceDocumentIds: dto.evidenceDocumentIds,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('permit-lines/:lineId/unreserve')
  @RequirePermission('transport.cancel_reservation')
  async unreserve(
    @Actor() actor: AuthenticatedActor,
    @Param('lineId') lineId: string,
    @Body() dto: UnreserveDto,
    @Headers('idempotency-key') key?: string,
  ) {
    const transactionId = await this.transport.unreserveStock(actor, {
      permitLineId: lineId,
      quantity: Number(dto.quantity),
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
    return { transactionId, permitLineId: lineId, quantity: dto.quantity };
  }
}
