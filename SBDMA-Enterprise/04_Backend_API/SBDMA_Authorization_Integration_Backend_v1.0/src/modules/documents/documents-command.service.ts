import { Injectable } from '@nestjs/common';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { DatabaseService } from '../../common/database/database.service';
import { OutboxService } from '../../common/outbox/outbox.service';

export interface CreateDocumentInput {
  documentTypeCode?: string;
  documentNo?: string;
  title: string;
  issuer?: string;
  issueDate?: string;
  expiryDate?: string;
  confidentiality?: string;
  version: {
    storageKey: string;
    originalFilename: string;
    mimeType?: string;
    fileSizeBytes?: number;
    sha256?: string;
  };
}

@Injectable()
export class DocumentsCommandService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
  ) {}

  createDocument(
    actor: AuthenticatedActor,
    input: CreateDocumentInput,
  ): Promise<{ documentId: string }> {
    return this.runner.run(actor, 'documents.create', {}, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO documents.documents(
           document_type_code, document_no, title, issuer,
           issue_date, expiry_date, confidentiality, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, 'INTERNAL'), $8)
         RETURNING id`,
        [
          input.documentTypeCode ?? null,
          input.documentNo ?? null,
          input.title,
          input.issuer ?? null,
          input.issueDate ?? null,
          input.expiryDate ?? null,
          input.confidentiality ?? null,
          actor.userId,
        ],
      );
      const documentId = created.rows[0].id;
      await client.query(
        `INSERT INTO documents.document_versions(
           document_id, version_no, storage_key, original_filename,
           mime_type, file_size_bytes, sha256, uploaded_by)
         VALUES ($1, 1, $2, $3, $4, $5, $6, $7)`,
        [
          documentId,
          input.version.storageKey,
          input.version.originalFilename,
          input.version.mimeType ?? null,
          input.version.fileSizeBytes ?? null,
          input.version.sha256 ?? null,
          actor.userId,
        ],
      );
      await this.outbox.record(client, {
        aggregateSchema: 'documents',
        aggregateTable: 'documents',
        aggregateId: documentId,
        eventType: 'documents.document.created',
        payload: { documentId, title: input.title },
      });
      return { documentId };
    });
  }

  async listDocuments(
    search?: string,
    limit = 100,
  ): Promise<Array<Record<string, unknown>>> {
    const safeLimit = Math.min(200, Math.max(1, limit));
    const result = await this.db.query(
      `SELECT d.id, d.document_type_code, d.document_no, d.title, d.issuer,
              d.confidentiality, d.created_at,
              (SELECT max(v.version_no) FROM documents.document_versions v
                WHERE v.document_id = d.id) AS latest_version
         FROM documents.documents d
        WHERE ($1::text IS NULL OR d.title ILIKE '%' || $1 || '%')
        ORDER BY d.created_at DESC
        LIMIT $2`,
      [search ?? null, safeLimit],
    );
    return result.rows as Array<Record<string, unknown>>;
  }
}
