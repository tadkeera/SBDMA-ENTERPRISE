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
import { RegistrationCommandService } from './registration-command.service';
import {
  AddApplicationDocumentDto,
  CreateRegistrationApplicationDto,
  CreateTechnicalReviewDto,
  DecisionDto,
  IssueCertificateDto,
  RegistrationDecisionDto,
  ReviewRegistrationApplicationDto,
  RevokeCertificateDto,
  UpdateRegistrationApplicationDto,
  VerifyApplicationDocumentDto,
} from './registration.dto';
import { RegistrationQueryService } from './registration-query.service';

@Controller('registration')
export class RegistrationController {
  constructor(
    private readonly commands: RegistrationCommandService,
    private readonly queries: RegistrationQueryService,
  ) {}

  @Get('summary')
  @RequirePermission('registration.view')
  summary() {
    return this.queries.summary();
  }

  @Get('applications')
  @RequirePermission('registration.view')
  listApplications(
    @Query('status') status?: string,
    @Query('applicationType') applicationType?: string,
    @Query('productId') productId?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
  ) {
    return this.queries.listApplications({
      status,
      applicationType,
      productId,
      search,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('applications/:applicationId')
  @RequirePermission('registration.view')
  getApplication(@Param('applicationId') applicationId: string) {
    return this.queries.getApplication(applicationId);
  }

  @Post('applications')
  @RequirePermission('registration.create')
  createApplication(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateRegistrationApplicationDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.createApplication(actor, {
      applicationType: dto.applicationType,
      priority: dto.priority,
      productId: dto.productId,
      manufacturerId: dto.manufacturerId,
      importerId: dto.importerId,
      mahName: dto.mahName,
      applicantName: dto.applicantName,
      previousApplicationId: dto.previousApplicationId,
      requestedValidityYears: dto.requestedValidityYears,
      justification: dto.justification,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Patch('applications/:applicationId')
  @RequirePermission('registration.update')
  updateApplication(
    @Actor() actor: AuthenticatedActor,
    @Param('applicationId') applicationId: string,
    @Body() dto: UpdateRegistrationApplicationDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.updateApplication(actor, {
      applicationId,
      priority: dto.priority,
      mahName: dto.mahName,
      applicantName: dto.applicantName,
      requestedValidityYears: dto.requestedValidityYears,
      justification: dto.justification,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('applications/:applicationId/submit')
  @RequirePermission('registration.submit')
  submitApplication(
    @Actor() actor: AuthenticatedActor,
    @Param('applicationId') applicationId: string,
    @Body() dto: DecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.submitApplication(actor, {
      applicationId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('applications/:applicationId/review')
  @RequirePermission('registration.review')
  reviewApplication(
    @Actor() actor: AuthenticatedActor,
    @Param('applicationId') applicationId: string,
    @Body() dto: ReviewRegistrationApplicationDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.reviewApplication(actor, {
      applicationId,
      notes: dto.notes,
      decision: dto.decision,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('applications/:applicationId/approve')
  @RequirePermission('registration.approve')
  approveApplication(
    @Actor() actor: AuthenticatedActor,
    @Param('applicationId') applicationId: string,
    @Body() dto: RegistrationDecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.approveApplication(actor, {
      applicationId,
      reason: dto.reason,
      conditions: dto.conditions,
      validUntil: dto.validUntil,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('applications/:applicationId/reject')
  @RequirePermission('registration.approve')
  rejectApplication(
    @Actor() actor: AuthenticatedActor,
    @Param('applicationId') applicationId: string,
    @Body() dto: RegistrationDecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.rejectApplication(actor, {
      applicationId,
      reason: dto.reason,
      conditions: dto.conditions,
      validUntil: dto.validUntil,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('applications/:applicationId/cancel')
  @RequirePermission('registration.update')
  cancelApplication(
    @Actor() actor: AuthenticatedActor,
    @Param('applicationId') applicationId: string,
    @Body() dto: DecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.cancelApplication(actor, {
      applicationId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('applications/:applicationId/close')
  @RequirePermission('registration.approve')
  closeApplication(
    @Actor() actor: AuthenticatedActor,
    @Param('applicationId') applicationId: string,
    @Body() dto: DecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.closeApplication(actor, {
      applicationId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Delete('applications/:applicationId')
  @RequirePermission('registration.delete')
  deleteApplication(
    @Actor() actor: AuthenticatedActor,
    @Param('applicationId') applicationId: string,
    @Body() dto: DecisionDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.deleteApplication(actor, {
      applicationId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('applications/:applicationId/certificates')
  @RequirePermission('registration.approve')
  issueCertificate(
    @Actor() actor: AuthenticatedActor,
    @Param('applicationId') applicationId: string,
    @Body() dto: IssueCertificateDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.issueCertificate(actor, {
      applicationId,
      validFrom: dto.validFrom,
      validTo: dto.validTo,
      conditions: dto.conditions,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Get('certificates')
  @RequirePermission('registration.view')
  listCertificates(
    @Query('status') status?: string,
    @Query('applicationId') applicationId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.queries.listCertificates({
      status,
      applicationId,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('certificates/:certificateId/revoke')
  @RequirePermission('registration.approve')
  revokeCertificate(
    @Actor() actor: AuthenticatedActor,
    @Param('certificateId') certificateId: string,
    @Body() dto: RevokeCertificateDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.revokeCertificate(actor, {
      certificateId,
      reason: dto.reason,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('applications/:applicationId/documents')
  @RequirePermission('registration.create')
  addApplicationDocument(
    @Actor() actor: AuthenticatedActor,
    @Param('applicationId') applicationId: string,
    @Body() dto: AddApplicationDocumentDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.addApplicationDocument(actor, {
      applicationId,
      documentId: dto.documentId,
      certificateId: dto.certificateId,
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
  @RequirePermission('registration.view')
  listApplicationDocuments(
    @Query('status') status?: string,
    @Query('applicationId') applicationId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.queries.listDocuments({
      status,
      applicationId,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('documents/:applicationDocumentId/verify')
  @RequirePermission('registration.review')
  verifyApplicationDocument(
    @Actor() actor: AuthenticatedActor,
    @Param('applicationDocumentId') applicationDocumentId: string,
    @Body() dto: VerifyApplicationDocumentDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.verifyApplicationDocument(actor, {
      applicationDocumentId,
      decision: dto.decision,
      notes: dto.notes,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }

  @Post('applications/:applicationId/technical-reviews')
  @RequirePermission('registration.review')
  recordTechnicalReview(
    @Actor() actor: AuthenticatedActor,
    @Param('applicationId') applicationId: string,
    @Body() dto: CreateTechnicalReviewDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.commands.recordTechnicalReview(actor, {
      applicationId,
      outcome: dto.outcome,
      findings: dto.findings,
      idempotencyKey: requireIdempotencyKey(key),
    });
  }
}
