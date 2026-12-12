import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../common/database/database.service';

type Row = Record<string, unknown>;

export interface ListRegistrationApplicationsQuery {
  status?: string;
  applicationType?: string;
  productId?: string;
  search?: string;
  limit?: number;
}

@Injectable()
export class RegistrationQueryService {
  constructor(private readonly db: DatabaseService) {}

  async summary(): Promise<Row[]> {
    const result = await this.db.query(
      `SELECT application_type, status, count(*)::int AS count
         FROM registration.applications
        WHERE deleted_at IS NULL
        GROUP BY application_type, status
        ORDER BY application_type, status`,
    );
    return result.rows as Row[];
  }

  async listApplications(query: ListRegistrationApplicationsQuery): Promise<Row[]> {
    const limit = Math.min(200, Math.max(1, query.limit ?? 50));
    const result = await this.db.query(
      `SELECT a.id, a.application_no, a.application_type, a.priority,
              a.product_id, p.trade_name AS product_name,
              a.manufacturer_id, a.importer_id,
              a.mah_name, a.applicant_name, a.previous_application_id,
              a.requested_validity_years, a.status,
              a.submitted_at, a.reviewed_at, a.approved_at,
              a.created_at, a.updated_at
         FROM registration.applications a
         JOIN mdm.products p ON p.id = a.product_id
        WHERE a.deleted_at IS NULL
          AND ($1::text IS NULL OR a.status = $1)
          AND ($2::text IS NULL OR a.application_type = $2)
          AND ($3::uuid IS NULL OR a.product_id = $3)
          AND ($4::text IS NULL OR
               a.application_no ILIKE '%' || $4 || '%' OR
               p.trade_name ILIKE '%' || $4 || '%' OR
               a.mah_name ILIKE '%' || $4 || '%' OR
               a.applicant_name ILIKE '%' || $4 || '%')
        ORDER BY a.created_at DESC
        LIMIT $5`,
      [
        query.status ?? null,
        query.applicationType ?? null,
        query.productId ?? null,
        query.search ?? null,
        limit,
      ],
    );
    return result.rows as Row[];
  }

  async getApplication(applicationId: string): Promise<Record<string, unknown>> {
    const header = await this.db.query(
      `SELECT a.*, p.trade_name AS product_name, p.generic_display_name,
              m.name_ar AS manufacturer_name, i.name_ar AS importer_name
         FROM registration.applications a
         JOIN mdm.products p ON p.id = a.product_id
         LEFT JOIN mdm.manufacturers m ON m.id = a.manufacturer_id
         LEFT JOIN mdm.importers i ON i.id = a.importer_id
        WHERE a.id = $1 AND a.deleted_at IS NULL`,
      [applicationId],
    );
    if (!header.rows[0]) {
      throw new NotFoundException({ code: 'REGISTRATION_APPLICATION_NOT_FOUND' });
    }
    const [documents, reviews, decisions, certificates, history] = await Promise.all([
      this.db.query(
        `SELECT ad.*, d.title AS document_title,
                d.confidentiality, d.created_at AS document_created_at
           FROM registration.application_documents ad
           JOIN documents.documents d ON d.id = ad.document_id
          WHERE ad.application_id = $1
          ORDER BY ad.created_at DESC`,
        [applicationId],
      ),
      this.db.query(
        `SELECT * FROM registration.technical_reviews
          WHERE application_id = $1 ORDER BY reviewed_at DESC`,
        [applicationId],
      ),
      this.db.query(
        `SELECT * FROM registration.decisions
          WHERE application_id = $1 ORDER BY decided_at DESC`,
        [applicationId],
      ),
      this.db.query(
        `SELECT * FROM registration.certificates
          WHERE application_id = $1 ORDER BY issued_at DESC`,
        [applicationId],
      ),
      this.db.query(
        `SELECT * FROM registration.status_history
          WHERE registration_application_id = $1
          ORDER BY occurred_at DESC, id DESC
          LIMIT 100`,
        [applicationId],
      ),
    ]);
    return {
      ...header.rows[0],
      application_documents: documents.rows,
      technical_reviews: reviews.rows,
      decisions: decisions.rows,
      certificates: certificates.rows,
      history: history.rows,
    };
  }

  async listCertificates(query: {
    status?: string;
    applicationId?: string;
    limit?: number;
  }): Promise<Row[]> {
    const limit = Math.min(200, Math.max(1, query.limit ?? 100));
    const result = await this.db.query(
      `SELECT c.*, a.application_no, a.application_type, p.trade_name AS product_name
         FROM registration.certificates c
         JOIN registration.applications a ON a.id = c.application_id
         JOIN mdm.products p ON p.id = a.product_id
        WHERE ($1::text IS NULL OR c.status = $1)
          AND ($2::uuid IS NULL OR c.application_id = $2)
        ORDER BY c.issued_at DESC
        LIMIT $3`,
      [query.status ?? null, query.applicationId ?? null, limit],
    );
    return result.rows as Row[];
  }

  async listDocuments(query: {
    status?: string;
    applicationId?: string;
    limit?: number;
  }): Promise<Row[]> {
    const limit = Math.min(200, Math.max(1, query.limit ?? 100));
    const result = await this.db.query(
      `SELECT ad.*, d.title AS document_title, a.application_no
         FROM registration.application_documents ad
         JOIN documents.documents d ON d.id = ad.document_id
         JOIN registration.applications a ON a.id = ad.application_id
        WHERE ($1::text IS NULL OR ad.verification_status = $1)
          AND ($2::uuid IS NULL OR ad.application_id = $2)
        ORDER BY ad.created_at DESC
        LIMIT $3`,
      [query.status ?? null, query.applicationId ?? null, limit],
    );
    return result.rows as Row[];
  }
}
