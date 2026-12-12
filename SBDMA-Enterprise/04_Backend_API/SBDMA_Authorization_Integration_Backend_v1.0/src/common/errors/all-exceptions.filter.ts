import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

const NOT_FOUND_TOKENS = new Set([
  'HOLD_NOT_FOUND',
  'PERMIT_LINE_NOT_FOUND',
  'PERMIT_NOT_FOUND',
  'MANIFEST_NOT_FOUND',
  'IMPORT_REQUEST_NOT_FOUND',
  'IMPORT_PERMIT_NOT_FOUND',
  'IMPORT_DOCUMENT_NOT_FOUND',
  'REGISTRATION_APPLICATION_NOT_FOUND',
  'REGISTRATION_CERTIFICATE_NOT_FOUND',
  'REGISTRATION_DOCUMENT_NOT_FOUND',
  'PRODUCT_NOT_FOUND',
  'MANUFACTURER_NOT_FOUND',
  'PREVIOUS_APPLICATION_NOT_FOUND',
  'LOCATION_NOT_FOUND',
  'FACILITY_NOT_FOUND',
  'PRESENTATION_NOT_FOUND',
  'LOT_NOT_FOUND',
  'HOLD_NOT_FOUND',
  'QUARANTINE_NOT_FOUND',
  'STOCK_COUNT_NOT_FOUND',
  'IMPORTER_NOT_FOUND',
  'DOCUMENT_NOT_FOUND',
  'INSPECTION_NOT_FOUND',
]);

const FORBIDDEN_TOKENS = new Set([
  'PERMISSION_OR_SCOPE_DENIED',
  'PERMISSION_DENIED',
  'SOD_POLICY_BLOCKED',
  'SEGREGATION_OF_DUTIES_VIOLATION',
  'ACTOR_INACTIVE_OR_NOT_LINKED_TO_ACTIVE_STAFF',
  'AUTHENTICATED_ACTOR_REQUIRED',
]);

const BAD_REQUEST_TOKENS = new Set([
  'QUANTITY_MUST_BE_POSITIVE',
  'INVALID_RELEASE_QUANTITY',
  'INVALID_UNRESERVE_QUANTITY',
  'PERMIT_LINE_LOT_MISMATCH',
  'INVALID_LAB_OUTCOME',
  'DECISION_AND_REASON_REQUIRED',
  'REASON_REQUIRED',
  'VALID_IDEMPOTENCY_KEY_REQUIRED',
  'IMPORTER_NOT_ACTIVE',
  'DOCUMENT_TITLE_REQUIRED',
  'INVALID_PERMIT_VALIDITY_WINDOW',
  'INVALID_CERTIFICATE_VALIDITY_WINDOW',
  'PREVIOUS_APPLICATION_REQUIRED',
  'SAME_LOCATION_TRANSFER',
  'BATCH_HOLD_QUANTITY_MISMATCH',
  'INVALID_ADJUSTMENT_QUANTITY',
  'INVALID_COUNT_QUANTITY',
]);

const CONFLICT_TOKENS = new Set([
  'IDEMPOTENCY_CONFLICT',
  'ALLOCATED_STOCK_EXCEEDS_ON_HAND',
  'PERMIT_LINE_RESERVATION_EXCEEDS_REQUEST',
  'PERMIT_NOT_RESERVABLE_AT_SOURCE',
  'PERMIT_NOT_APPROVABLE',
  'PERMIT_NOT_READY',
  'PERMIT_NOT_DISPATCHABLE',
  'DISPATCH_EXCEEDS_RESERVED',
  'RECEIPT_EXCEEDS_DISPATCH',
  'DESTINATION_MISMATCH',
  'VALID_PERMIT_RECEIPT_REQUIRED',
  'HOLD_NOT_ACTIVE',
  'RESULT_NOT_APPROVABLE',
  'APPROVAL_NOT_PENDING',
  'APPROVAL_NOT_ASSIGNED_TO_ACTOR',
  'APPROVED_LAB_RESULT_REQUIRED',
  'APPROVED_DESTRUCTION_AND_EVIDENCE_REQUIRED',
  'LAB_OUTCOME_DOES_NOT_AUTHORIZE_RELEASE',
  'LAB_RESULT_HOLD_LOT_MISMATCH',
  'ANALYSIS_AND_INDEPENDENT_REVIEW_REQUIRED',
  'RESULT_NOT_A_DISPOSITION',
  'RECALL_LOT_NOT_REGISTERED',
  'INSUFFICIENT_ON_HAND',
  'READ_ONLY_SIAMED_RECORD',
  'IMPORT_REQUEST_NOT_EDITABLE',
  'IMPORT_REQUEST_NOT_SUBMITTABLE',
  'IMPORT_REQUEST_NOT_REVIEWABLE',
  'IMPORT_REQUEST_NOT_APPROVABLE',
  'IMPORT_REQUEST_NOT_REJECTABLE',
  'IMPORT_REQUEST_NOT_CANCELLABLE',
  'IMPORT_REQUEST_NOT_CLOSABLE',
  'IMPORT_REQUEST_NOT_DELETABLE',
  'IMPORT_REQUEST_NOT_PERMITTABLE',
  'IMPORT_REQUEST_NOT_ARRIVABLE',
  'IMPORT_REQUEST_NOT_INSPECTABLE',
  'IMPORT_REQUEST_NOT_RECONCILABLE',
  'IMPORT_REQUEST_NOT_RELEASABLE',
  'IMPORT_REQUEST_NOT_DOCUMENTABLE',
  'IMPORT_PERMIT_NOT_REVOCABLE',
  'IMPORT_DOCUMENT_NOT_VERIFIABLE',
  'ACTIVE_PERMIT_EXISTS',
  'ACTIVE_RELEASE_EXISTS',
  'RELEASE_NOT_AUTHORIZED',
  'REGISTRATION_APPLICATION_NOT_EDITABLE',
  'REGISTRATION_APPLICATION_NOT_SUBMITTABLE',
  'REGISTRATION_APPLICATION_NOT_REVIEWABLE',
  'REGISTRATION_APPLICATION_NOT_TECHNICALLY_REVIEWABLE',
  'REGISTRATION_APPLICATION_NOT_APPROVABLE',
  'REGISTRATION_APPLICATION_NOT_REJECTABLE',
  'REGISTRATION_APPLICATION_NOT_CANCELLABLE',
  'REGISTRATION_APPLICATION_NOT_CLOSABLE',
  'REGISTRATION_APPLICATION_NOT_DELETABLE',
  'REGISTRATION_APPLICATION_NOT_CERTIFIABLE',
  'REGISTRATION_APPLICATION_NOT_DOCUMENTABLE',
  'REGISTRATION_CERTIFICATE_NOT_REVOCABLE',
  'REGISTRATION_DOCUMENT_NOT_VERIFIABLE',
  'ACTIVE_CERTIFICATE_EXISTS',
  'HOLD_NOT_PENDING_APPROVAL',
  'HOLD_NOT_ACTIVE',
  'QUARANTINE_NOT_ACTIVE',
  'STOCK_COUNT_NOT_RECORDABLE',
  'STOCK_COUNT_NOT_REVIEWABLE',
  'STOCK_COUNT_NOT_APPLIABLE',
  'UNCOUNTED_LINES_EXIST',
  'INSUFFICIENT_AVAILABLE',
  'INSUFFICIENT_HELD',
  'INSUFFICIENT_RESERVED',
  'INSUFFICIENT_QUARANTINED',
]);

function defaultCode(status: number): string {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'AUTHENTICATION_REQUIRED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 422:
      return 'UNPROCESSABLE_ENTITY';
    case 503:
      return 'SERVICE_UNAVAILABLE';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'ERROR';
  }
}

function mapDbError(
  message: string,
  pgCode: string,
): { status: number; code: string } | null {
  const token = message.split(/[\s:]/)[0] ?? '';
  if (NOT_FOUND_TOKENS.has(token) || token.endsWith('_NOT_FOUND'))
    return { status: 404, code: token };
  if (
    FORBIDDEN_TOKENS.has(token) ||
    token.startsWith('RESOURCE_') ||
    token === 'PERMISSION_OR_SCOPE_DENIED'
  ) {
    return { status: 403, code: token };
  }
  if (BAD_REQUEST_TOKENS.has(token)) return { status: 400, code: token };
  if (CONFLICT_TOKENS.has(token)) return { status: 409, code: token };
  if (pgCode === '23505') return { status: 409, code: 'UNIQUE_VIOLATION' };
  if (pgCode === '23503') return { status: 409, code: 'INTEGRITY_CONFLICT' };
  if (pgCode === '23514') return { status: 400, code: 'CHECK_VIOLATION' };
  if (pgCode === '23502') return { status: 400, code: 'NOT_NULL_VIOLATION' };
  return null;
}

/**
 * Uniform error envelope: { error: { code, message, retryable }, meta }.
 * HTTP exceptions keep their coded bodies; database business errors are
 * mapped by their leading token; anything else becomes a leak-free 500.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<
      Request & { actor?: { requestId?: string } }
    >();

    let status = 500;
    let code = 'INTERNAL_ERROR';
    let message = 'Internal server error';
    let retryable = true;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'string') {
        code = defaultCode(status);
        message = response;
      } else if (response && typeof response === 'object') {
        const rec = response as Record<string, unknown>;
        code = typeof rec.code === 'string' ? rec.code : defaultCode(status);
        const rawMessage = rec.message;
        message = Array.isArray(rawMessage)
          ? rawMessage.join('; ')
          : typeof rawMessage === 'string'
            ? rawMessage
            : code;
      }
      retryable = status >= 500;
    } else {
      const raw = exception instanceof Error ? exception.message : '';
      const pgCode =
        (exception as { code?: string } | null)?.code ?? '';
      const mapped = mapDbError(raw, pgCode);
      if (mapped) {
        status = mapped.status;
        code = mapped.code;
        message = mapped.code;
        retryable = false;
      } else {
        this.logger.error(raw || 'Unknown error');
      }
    }

    const headerRequestId = req.headers['x-request-id'];
    const requestId =
      req.actor?.requestId ??
      (typeof headerRequestId === 'string' ? headerRequestId : null);

    res.status(status).json({
      error: { code, message, retryable },
      meta: {
        request_id: requestId,
        served_at: new Date().toISOString(),
      },
    });
  }
}
