import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../common/database/database.service';

type Row = Record<string, unknown>;

export interface ListImportRequestsQuery {
  status?: string;
  direction?: string;
  importerId?: string;
  search?: string;
  limit?: number;
}

@Injectable()
export class ImportQueryService {
  constructor(private readonly db: DatabaseService) {}

  async summary(): Promise<Row[]> {
    const result = await this.db.query(
      `SELECT direction, status, count(*)::int AS count
         FROM import.requests
        WHERE deleted_at IS NULL
        GROUP BY direction, status
        ORDER BY direction, status`,
    );
    return result.rows as Row[];
  }

  async listRequests(query: ListImportRequestsQuery): Promise<Row[]> {
    const limit = Math.min(200, Math.max(1, query.limit ?? 50));
    const result = await this.db.query(
      `SELECT r.id, r.request_no, r.direction, r.request_type,
              r.importer_id, i.name_ar AS importer_name,
              i.local_license_no, r.origin_country_code, r.supplier_name,
              r.invoice_no, r.invoice_date, r.currency, r.total_value,
              r.port_of_entry, r.expected_arrival_date, r.status,
              r.submitted_at, r.reviewed_at, r.approved_at,
              r.created_at, r.updated_at
         FROM import.requests r
         JOIN mdm.importers i ON i.id = r.importer_id
        WHERE r.deleted_at IS NULL
          AND ($1::text IS NULL OR r.status = $1)
          AND ($2::text IS NULL OR r.direction = $2)
          AND ($3::uuid IS NULL OR r.importer_id = $3)
          AND ($4::text IS NULL OR
               r.request_no ILIKE '%' || $4 || '%' OR
               r.supplier_name ILIKE '%' || $4 || '%' OR
               r.invoice_no ILIKE '%' || $4 || '%' OR
               i.name_ar ILIKE '%' || $4 || '%')
        ORDER BY r.created_at DESC
        LIMIT $5`,
      [
        query.status ?? null,
        query.direction ?? null,
        query.importerId ?? null,
        query.search ?? null,
        limit,
      ],
    );
    return result.rows as Row[];
  }

  async getRequest(requestId: string): Promise<Record<string, unknown>> {
    const header = await this.db.query(
      `SELECT r.*, i.name_ar AS importer_name, i.local_license_no
         FROM import.requests r
         JOIN mdm.importers i ON i.id = r.importer_id
        WHERE r.id = $1 AND r.deleted_at IS NULL`,
      [requestId],
    );
    if (!header.rows[0]) {
      throw new NotFoundException({ code: 'IMPORT_REQUEST_NOT_FOUND' });
    }
    const [permits, documents, customs, arrivals, inspections, reconciliations, releases, history] =
      await Promise.all([
        this.db.query(
          `SELECT * FROM import.permits
            WHERE request_id = $1 ORDER BY issued_at DESC`,
          [requestId],
        ),
        this.db.query(
          `SELECT sd.*, d.title AS document_title,
                  d.confidentiality, d.created_at AS document_created_at
             FROM import.shipment_documents sd
             JOIN documents.documents d ON d.id = sd.document_id
            WHERE sd.request_id = $1
            ORDER BY sd.created_at DESC`,
          [requestId],
        ),
        this.db.query(
          `SELECT * FROM import.customs_declarations
            WHERE request_id = $1 ORDER BY declaration_date DESC, created_at DESC`,
          [requestId],
        ),
        this.db.query(
          `SELECT * FROM import.arrivals
            WHERE request_id = $1 ORDER BY arrival_date DESC, created_at DESC`,
          [requestId],
        ),
        this.db.query(
          `SELECT * FROM import.consignment_inspections
            WHERE request_id = $1 ORDER BY inspected_at DESC`,
          [requestId],
        ),
        this.db.query(
          `SELECT * FROM import.quantity_reconciliations
            WHERE request_id = $1 ORDER BY created_at DESC`,
          [requestId],
        ),
        this.db.query(
          `SELECT * FROM import.regulatory_releases
            WHERE request_id = $1 ORDER BY released_at DESC`,
          [requestId],
        ),
        this.db.query(
          `SELECT * FROM import.status_history
            WHERE import_request_id = $1
            ORDER BY occurred_at DESC, id DESC
            LIMIT 100`,
          [requestId],
        ),
      ]);
    return {
      ...header.rows[0],
      permits: permits.rows,
      shipment_documents: documents.rows,
      customs_declarations: customs.rows,
      arrivals: arrivals.rows,
      consignment_inspections: inspections.rows,
      quantity_reconciliations: reconciliations.rows,
      regulatory_releases: releases.rows,
      history: history.rows,
    };
  }

  async listPermits(query: {
    status?: string;
    requestId?: string;
    limit?: number;
  }): Promise<Row[]> {
    const limit = Math.min(200, Math.max(1, query.limit ?? 100));
    const result = await this.db.query(
      `SELECT p.*, r.request_no, r.direction, i.name_ar AS importer_name
         FROM import.permits p
         JOIN import.requests r ON r.id = p.request_id
         JOIN mdm.importers i ON i.id = r.importer_id
        WHERE ($1::text IS NULL OR p.status = $1)
          AND ($2::uuid IS NULL OR p.request_id = $2)
        ORDER BY p.issued_at DESC
        LIMIT $3`,
      [query.status ?? null, query.requestId ?? null, limit],
    );
    return result.rows as Row[];
  }

  async listShipmentDocuments(query: {
    status?: string;
    requestId?: string;
    limit?: number;
  }): Promise<Row[]> {
    const limit = Math.min(200, Math.max(1, query.limit ?? 100));
    const result = await this.db.query(
      `SELECT sd.*, d.title AS document_title, r.request_no
         FROM import.shipment_documents sd
         JOIN documents.documents d ON d.id = sd.document_id
         JOIN import.requests r ON r.id = sd.request_id
        WHERE ($1::text IS NULL OR sd.verification_status = $1)
          AND ($2::uuid IS NULL OR sd.request_id = $2)
        ORDER BY sd.created_at DESC
        LIMIT $3`,
      [query.status ?? null, query.requestId ?? null, limit],
    );
    return result.rows as Row[];
  }
}
