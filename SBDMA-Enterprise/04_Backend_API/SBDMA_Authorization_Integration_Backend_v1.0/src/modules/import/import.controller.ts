import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { requireIdempotencyKey } from '../../common/auth/idempotency-key';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { ImportCommandService } from './import-command.service';
import {
  AddShipmentDocumentDto,
  CreateArrivalDto,
  CreateConsignmentInspectionDto,
  CreateCustomsDeclarationDto,
  CreateImportRequestDto,
  CreateQuantityReconciliationDto,
  CreateRegulatoryReleaseDto,
  DecisionDto,
  IssuePermitDto,
  ReviewImportRequestDto,
  RevokePermitDto,
  UpdateImportRequestDto,
  VerifyShipmentDocumentDto,
} from './import.dto';
import { ImportQueryService } from './import-query.service';

@Controller('import')
export class ImportController {
  constructor(
    private readonly commands: ImportCommandService,
    private readonly queries: ImportQueryService,
  ) {}

  @Get('summary')
  @RequirePermission('import.view')
  summary() {
    return this.queries.summary();
  }

  @Get('requests')
  @RequirePermission('import.view')
  listRequests(
    @Query('status') status?: string,
    @Query('direction') direction?: string,
    @Query('importerId') importerId?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
  ) {
    return this.queries.listRequests({
      status,
      direction,
      importerId,
      search,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('requests/:requestId')
  @RequirePermission('import.view')
  getRequest(@Param('requestId') requestId: string) {
    return this.queries.getRequest(requestId);
  }

  @Post('requests')
  @RequirePermission('import.create')
  createRequest(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateImportRequestDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.createRequest(actor, {
      direction: dto.direction,
      importerId: dto.importerId,
      requestType: dto.requestType,
      originCountryCode: dto.originCountryCode,
      supplierName: dto.supplierName,
      invoiceNo: dto.invoiceNo,
      invoiceDate: dto.invoiceDate,
      currency: dto.currency,
      totalValue: dto.totalValue,
      portOfEntry: dto.portOfEntry,
      expectedArrivalDate: dto.expectedArrivalDate,
      justification: dto.justification,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Patch('requests/:requestId')
  @RequirePermission('import.update')
  updateRequest(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: UpdateImportRequestDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.updateRequest(actor, {
      requestId,
      supplierName: dto.supplierName,
      invoiceNo: dto.invoiceNo,
      invoiceDate: dto.invoiceDate,
      currency: dto.currency,
      totalValue: dto.totalValue,
      portOfEntry: dto.portOfEntry,
      expectedArrivalDate: dto.expectedArrivalDate,
      justification: dto.justification,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/submit')
  @RequirePermission('import.submit')
  submitRequest(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: DecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.submitRequest(actor, {
      requestId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/review')
  @RequirePermission('import.review')
  reviewRequest(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: ReviewImportRequestDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.reviewRequest(actor, {
      requestId,
      notes: dto.notes,
      decision: dto.decision,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/approve')
  @RequirePermission('import.approve')
  approveRequest(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: DecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.approveRequest(actor, {
      requestId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/reject')
  @RequirePermission('import.approve')
  rejectRequest(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: DecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.rejectRequest(actor, {
      requestId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/cancel')
  @RequirePermission('import.update')
  cancelRequest(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: DecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.cancelRequest(actor, {
      requestId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/close')
  @RequirePermission('import.approve')
  closeRequest(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: DecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.closeRequest(actor, {
      requestId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Delete('requests/:requestId')
  @RequirePermission('import.delete')
  deleteRequest(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: DecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.deleteRequest(actor, {
      requestId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/permits')
  @RequirePermission('import.approve')
  issuePermit(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: IssuePermitDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.issuePermit(actor, {
      requestId,
      validFrom: dto.validFrom,
      validTo: dto.validTo,
      conditions: dto.conditions,
      permitType: dto.permitType,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Get('permits')
  @RequirePermission('import.view')
  listPermits(
    @Query('status') status?: string,
    @Query('requestId') requestId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.queries.listPermits({
      status,
      requestId,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('permits/:permitId/revoke')
  @RequirePermission('import.approve')
  revokePermit(
    @Actor() actor: AuthenticatedActor,
    @Param('permitId') permitId: string,
    @Body() dto: RevokePermitDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.revokePermit(actor, {
      permitId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/documents')
  @RequirePermission('import.create')
  addShipmentDocument(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: AddShipmentDocumentDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.addShipmentDocument(actor, {
      requestId,
      documentId: dto.documentId,
      permitId: dto.permitId,
      documentTypeCode: dto.documentTypeCode,
      documentNo: dto.documentNo,
      title: dto.title,
      issuer: dto.issuer,
      issueDate: dto.issueDate,
      expiryDate: dto.expiryDate,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Get('documents')
  @RequirePermission('import.view')
  listShipmentDocuments(
    @Query('status') status?: string,
    @Query('requestId') requestId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.queries.listShipmentDocuments({
      status,
      requestId,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('documents/:shipmentDocumentId/verify')
  @RequirePermission('import.review')
  verifyShipmentDocument(
    @Actor() actor: AuthenticatedActor,
    @Param('shipmentDocumentId') shipmentDocumentId: string,
    @Body() dto: VerifyShipmentDocumentDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.verifyShipmentDocument(actor, {
      shipmentDocumentId,
      decision: dto.decision,
      notes: dto.notes,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/customs-declarations')
  @RequirePermission('import.update')
  recordCustomsDeclaration(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: CreateCustomsDeclarationDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.recordCustomsDeclaration(actor, {
      requestId,
      declarationNo: dto.declarationNo,
      declarationDate: dto.declarationDate,
      customsOffice: dto.customsOffice,
      declaredValue: dto.declaredValue,
      currency: dto.currency,
      notes: dto.notes,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/arrivals')
  @RequirePermission('import.update')
  recordArrival(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: CreateArrivalDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.recordArrival(actor, {
      requestId,
      arrivalNo: dto.arrivalNo,
      arrivalDate: dto.arrivalDate,
      portOfEntry: dto.portOfEntry,
      carrierName: dto.carrierName,
      vehicleReference: dto.vehicleReference,
      sealNo: dto.sealNo,
      notes: dto.notes,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/inspections')
  @RequirePermission('import.review')
  recordConsignmentInspection(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: CreateConsignmentInspectionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.recordConsignmentInspection(actor, {
      requestId,
      outcome: dto.outcome,
      findings: dto.findings,
      inspectionId: dto.inspectionId,
      inspectionType: dto.inspectionType,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/reconciliations')
  @RequirePermission('import.review')
  recordQuantityReconciliation(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: CreateQuantityReconciliationDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.recordQuantityReconciliation(actor, {
      requestId,
      declaredQuantity: dto.declaredQuantity,
      arrivedQuantity: dto.arrivedQuantity,
      releasedQuantity: dto.releasedQuantity,
      unitCode: dto.unitCode,
      notes: dto.notes,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('requests/:requestId/releases')
  @RequirePermission('import.approve')
  recordRegulatoryRelease(
    @Actor() actor: AuthenticatedActor,
    @Param('requestId') requestId: string,
    @Body() dto: CreateRegulatoryReleaseDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.recordRegulatoryRelease(actor, {
      requestId,
      decision: dto.decision,
      conditions: dto.conditions,
      validUntil: dto.validUntil,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }
}
