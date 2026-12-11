import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PoolClient, QueryResultRow } from 'pg';
import { AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { DatabaseService } from '../../common/database/database.service';
import { OutboxService } from '../../common/outbox/outbox.service';

interface BatchRow extends QueryResultRow {
  id: string;
  batch_ref: string;
  entity_type: string;
  status: string;
  uploaded_by: string | null;
  total_rows: number;
  summary: Record<string, unknown>;
}

interface StagingRow extends QueryResultRow {
  id: string;
  row_number: number;
  source_key: string | null;
  raw_payload: Record<string, unknown>;
  normalized_payload: Record<string, unknown> | null;
  validation_status: string;
  planned_action: string | null;
  validation_errors: unknown;
  match_status: string | null;
  review_status: string;
}

type Raw = Record<string, unknown>;

interface FieldError {
  field: string;
  code: string;
  severity: 'ERROR' | 'WARNING';
  message: string;
}

const VALID_REG_STATUSES = new Set([
  'REGISTERED',
  'UNDER_RENEWAL',
  'SUSPENDED',
  'CANCELLED',
  'EXPIRED',
]);

const REG_STATUS_FALLBACK: Record<string, string> = {
  REGISTERED: 'REGISTERED',
  ACTIVE: 'REGISTERED',
  VALID: 'REGISTERED',
  UNDER_RENEWAL: 'UNDER_RENEWAL',
  RENEWAL: 'UNDER_RENEWAL',
  SUSPENDED: 'SUSPENDED',
  CANCELLED: 'CANCELLED',
  REVOKED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
};

const LOCAL_STATUS_BY_SIAMED: Record<string, string> = {
  REGISTERED: 'VALIDATED',
  UNDER_RENEWAL: 'VALIDATED',
  SUSPENDED: 'SUSPENDED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'CANCELLED',
};

function str(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

function isoDate(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const [y, m, day] = value.split('-').map(Number);
  if (d.getUTCFullYear() !== y || d.getUTCMonth() + 1 !== m || d.getUTCDate() !== day) {
    return null;
  }
  return value;
}

function parseYes(value: unknown): boolean {
  const v = str(value).toUpperCase();
  return v === 'YES' || v === 'TRUE' || v === '1' || v === 'نعم';
}

/**
 * File-based SIAMED import pipeline (Phase 6 prompt sections 5-6): staged
 * rows are validated and reconciled server-side, reviewed by a human, and
 * committed transactionally into the existing mdm.* entities. No external
 * SIAMED connection exists or is assumed; the python ETL tool produces the
 * same staging shape from DBF/CSV/XLSX sources.
 */
@Injectable()
export class SiamedImportService {
  constructor(
    private readonly runner: AuthorizationCommandRunner,
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
  ) {}

  async createBatch(
    actor: AuthenticatedActor,
    input: {
      entityType: string;
      sourceFileName: string;
      sourceSha256?: string;
      sourceEncoding?: string;
    },
  ): Promise<{ batchId: string; batchRef: string }> {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const batchRef = `IMP-SIAMED-${stamp}-${randomBytes(3).toString('hex').toUpperCase()}`;
    return this.runner.run(actor, 'integration.upload', {}, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO integration.import_batches(
           batch_ref, source_code, entity_type, source_file_name,
           source_sha256, source_encoding, status, uploaded_by, started_at)
         VALUES ($1, 'SIAMED', $2, $3, $4, $5, 'STAGED', $6, now())
         RETURNING id`,
        [
          batchRef,
          input.entityType,
          input.sourceFileName,
          input.sourceSha256 ?? null,
          input.sourceEncoding ?? null,
          actor.userId,
        ],
      );
      const batchId = created.rows[0].id;
      await this.audit(client, actor, 'BATCH_CREATED', { batchId, batchRef });
      return { batchId, batchRef };
    });
  }

  async stageRows(
    actor: AuthenticatedActor,
    batchId: string,
    rows: Raw[],
  ): Promise<{ staged: number; totalRows: number }> {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new BadRequestException({ code: 'ROWS_REQUIRED' });
    }
    return this.runner.run(
      actor,
      'integration.upload',
      { schema: 'integration', table: 'import_batches', id: batchId },
      async (client) => {
        const batch = await this.lockBatch(client, batchId);
        if (['COMMITTED', 'ROLLED_BACK', 'CANCELLED'].includes(batch.status)) {
          throw new ConflictException({ code: 'BATCH_NOT_STAGABLE' });
        }
        const existing = await client.query<{ c: number }>(
          'SELECT count(*)::int AS c FROM integration.staging_records WHERE batch_id = $1',
          [batchId],
        );
        const base = existing.rows[0]?.c ?? 0;
        for (let i = 0; i < rows.length; i++) {
          const raw = rows[i];
          const sourceKey =
            str(raw['siamed_reg_no']) ||
            str(raw['siamed_mfg_id']) ||
            str(raw['siamed_agent_id']) ||
            null;
          await client.query(
            `INSERT INTO integration.staging_records(
               batch_id, row_number, entity_type, source_record_id, source_key, raw_payload)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
            [
              batchId,
              base + i + 1,
              batch.entity_type,
              str(raw['siamed_prod_id']) || null,
              sourceKey,
              JSON.stringify(raw),
            ],
          );
        }
        await client.query(
          'UPDATE integration.import_batches SET total_rows = total_rows + $2 WHERE id = $1',
          [batchId, rows.length],
        );
        return { staged: rows.length, totalRows: base + rows.length };
      },
    );
  }

  async validateBatch(
    actor: AuthenticatedActor,
    batchId: string,
  ): Promise<{ batchId: string; total: number; valid: number; errors: number; warnings: number }> {
    return this.runner.run(
      actor,
      'integration.validate',
      { schema: 'integration', table: 'import_batches', id: batchId },
      async (client) => {
        const batch = await this.lockBatch(client, batchId);
        if (batch.status === 'COMMITTED') {
          throw new ConflictException({ code: 'BATCH_ALREADY_COMMITTED' });
        }
        const ctx = await this.loadContext(client);
        const rows = await client.query<StagingRow>(
          `SELECT id::text AS id, row_number, source_key, raw_payload,
                  normalized_payload, validation_status, planned_action,
                  validation_errors, match_status, review_status
             FROM integration.staging_records
            WHERE batch_id = $1
            ORDER BY row_number
            FOR UPDATE`,
          [batchId],
        );
        const seen = new Map<string, number>();
        let valid = 0;
        let errors = 0;
        let warnings = 0;
        for (const row of rows.rows) {
          const normalized = this.normalizeRow(batch.entity_type, row.raw_payload ?? {}, ctx);
          const rowErrors = [...normalized.errors];
          const rowWarnings = [...normalized.warnings];
          const key = row.source_key ?? '';
          let matchStatus: string;
          let planned: string;
          if (key) {
            if (seen.has(key)) {
              rowErrors.push({
                field: 'source_key',
                code: 'DUPLICATE_IN_BATCH',
                severity: 'ERROR',
                message: `Duplicate key ${key} (first at row ${seen.get(key)})`,
              });
            } else {
              seen.set(key, row.row_number);
            }
          }
          const exists = !key
            ? false
            : batch.entity_type === 'PRODUCTS'
              ? ctx.regNos.has(key)
              : batch.entity_type === 'MANUFACTURERS'
                ? ctx.mfgs.has(key)
                : ctx.agents.has(key);
          if (rowErrors.length > 0) {
            matchStatus = 'CONFLICT';
            planned = 'ERROR';
            errors++;
          } else {
            matchStatus = exists ? 'MATCHED' : 'NEW';
            planned = exists ? 'UPDATE' : 'INSERT';
            valid++;
            warnings += rowWarnings.length;
            if (rowWarnings.length > 0) {
              // WARNING rows remain committable after approval.
            }
          }
          const validationStatus =
            rowErrors.length > 0 ? 'ERROR' : rowWarnings.length > 0 ? 'WARNING' : 'VALID';
          await client.query(
            `UPDATE integration.staging_records
                SET normalized_payload = $1::jsonb,
                    validation_status = $2,
                    planned_action = $3,
                    validation_errors = $4::jsonb,
                    match_status = $5,
                    processed_at = now()
              WHERE id = $6`,
            [
              JSON.stringify(normalized.data),
              validationStatus,
              planned,
              JSON.stringify([...rowErrors, ...rowWarnings]),
              matchStatus,
              row.id,
            ],
          );
        }
        const summary = {
          ...((batch.summary as Record<string, unknown>) ?? {}),
          validation: {
            valid,
            errors,
            warnings,
            validatedAt: new Date().toISOString(),
          },
        };
        await client.query(
          `UPDATE integration.import_batches
              SET valid_rows = $2, error_rows = $3,
                  status = CASE WHEN $3 > 0 THEN 'STAGED' ELSE 'VALIDATED' END,
                  summary = $4::jsonb
            WHERE id = $1`,
          [batchId, valid, errors, JSON.stringify(summary)],
        );
        return { batchId, total: rows.rows.length, valid, errors, warnings };
      },
    );
  }

  async dryRun(
    actor: AuthenticatedActor,
    batchId: string,
  ): Promise<Record<string, unknown>> {
    const batch = await this.db.query(
      'SELECT id, status, entity_type FROM integration.import_batches WHERE id = $1',
      [batchId],
    );
    if (batch.rows.length === 0) {
      throw new NotFoundException({ code: 'BATCH_NOT_FOUND' });
    }
    const counts = await this.db.query<{ planned_action: string | null; c: number }>(
      `SELECT planned_action, count(*)::int AS c
         FROM integration.staging_records
        WHERE batch_id = $1
        GROUP BY planned_action`,
      [batchId],
    );
    const pending = await this.db.query<{ c: number }>(
      `SELECT count(*)::int AS c FROM integration.staging_records
        WHERE batch_id = $1 AND (
          (validation_status = 'ERROR' AND review_status <> 'REJECTED')
          OR (validation_status IN ('VALID', 'WARNING') AND review_status <> 'APPROVED'))`,
      [batchId],
    );
    const byAction = new Map<string, number>();
    for (const r of counts.rows) byAction.set(r.planned_action ?? 'PENDING', r.c);
    const pendingReviews = pending.rows[0]?.c ?? 0;
    return {
      batchId,
      plannedInsert: byAction.get('INSERT') ?? 0,
      plannedUpdate: byAction.get('UPDATE') ?? 0,
      plannedError: byAction.get('ERROR') ?? 0,
      pendingReviews,
      readyToCommit: pendingReviews === 0 && (byAction.get('INSERT') ?? 0) + (byAction.get('UPDATE') ?? 0) > 0,
    };
  }

  async reviewRow(
    actor: AuthenticatedActor,
    x: { batchId: string; rowId: string; decision: 'APPROVED' | 'REJECTED' },
  ): Promise<{ rowId: string; reviewStatus: string }> {
    return this.runner.run(actor, 'integration.review', {}, async (client) => {
        const batch = await this.lockBatch(client, x.batchId);
        if (batch.status === 'COMMITTED') {
          throw new ConflictException({ code: 'BATCH_ALREADY_COMMITTED' });
        }
        const updated = await client.query(
          `UPDATE integration.staging_records
              SET review_status = $3, reviewed_by = $4, reviewed_at = now()
            WHERE id = $1 AND batch_id = $2
            RETURNING id`,
          [x.rowId, x.batchId, x.decision, actor.userId],
        );
        if (updated.rows.length === 0) {
          throw new NotFoundException({ code: 'STAGING_ROW_NOT_FOUND' });
        }
        await this.audit(client, actor, 'STAGING_ROW_REVIEWED', {
          rowId: x.rowId,
          batchId: x.batchId,
          decision: x.decision,
        });
        return { rowId: x.rowId, reviewStatus: x.decision };
      },
    );
  }

  async approveBatch(
    actor: AuthenticatedActor,
    batchId: string,
  ): Promise<{ batchId: string; approved: boolean }> {
    return this.runner.run(
      actor,
      'integration.approve',
      { schema: 'integration', table: 'import_batches', id: batchId },
      async (client) => {
        const batch = await this.lockBatch(client, batchId);
        if (batch.status === 'COMMITTED') {
          throw new ConflictException({ code: 'BATCH_ALREADY_COMMITTED' });
        }
        if (batch.uploaded_by === actor.userId) {
          throw new ConflictException({ code: 'SEGREGATION_OF_DUTIES_VIOLATION' });
        }
        const total = await client.query<{ c: number }>(
          'SELECT count(*)::int AS c FROM integration.staging_records WHERE batch_id = $1',
          [batchId],
        );
        if ((total.rows[0]?.c ?? 0) === 0) {
          throw new ConflictException({ code: 'BATCH_EMPTY' });
        }
        const pending = await client.query<{ c: number }>(
          `SELECT count(*)::int AS c FROM integration.staging_records
            WHERE batch_id = $1 AND (
              (validation_status = 'ERROR' AND review_status <> 'REJECTED')
              OR (validation_status IN ('VALID', 'WARNING') AND review_status <> 'APPROVED'))`,
          [batchId],
        );
        if ((pending.rows[0]?.c ?? 0) > 0) {
          throw new ConflictException({
            code: 'BATCH_NOT_APPROVABLE',
            pendingReviews: pending.rows[0].c,
          });
        }
        const summary = {
          ...((batch.summary as Record<string, unknown>) ?? {}),
          approvedBy: actor.userId,
          approvedAt: new Date().toISOString(),
        };
        await client.query(
          `UPDATE integration.import_batches
              SET status = 'VALIDATED', summary = $2::jsonb
            WHERE id = $1`,
          [batchId, JSON.stringify(summary)],
        );
        await this.audit(client, actor, 'BATCH_APPROVED', { batchId });
        return { batchId, approved: true };
      },
    );
  }

  async commitBatch(
    actor: AuthenticatedActor,
    batchId: string,
  ): Promise<{ batchId: string; inserted: number; updated: number; alreadyCommitted: boolean }> {
    return this.runner.run(
      actor,
      'integration.execute',
      { schema: 'integration', table: 'import_batches', id: batchId },
      async (client) => {
        await client.query("SELECT set_config('app.import_commit', 'on', true)");
        const batch = await this.lockBatch(client, batchId);
        if (batch.status === 'COMMITTED') {
          const counts = await client.query<{ inserted_rows: number; updated_rows: number }>(
            'SELECT inserted_rows, updated_rows FROM integration.import_batches WHERE id = $1',
            [batchId],
          );
          return {
            batchId,
            inserted: counts.rows[0]?.inserted_rows ?? 0,
            updated: counts.rows[0]?.updated_rows ?? 0,
            alreadyCommitted: true,
          };
        }
        const summary = (batch.summary as Record<string, unknown>) ?? {};
        if (!summary['approvedBy']) {
          throw new ConflictException({ code: 'BATCH_NOT_APPROVED' });
        }
        const pending = await client.query<{ c: number }>(
          `SELECT count(*)::int AS c FROM integration.staging_records
            WHERE batch_id = $1 AND (
              (validation_status = 'ERROR' AND review_status <> 'REJECTED')
              OR (validation_status IN ('VALID', 'WARNING') AND review_status <> 'APPROVED'))`,
          [batchId],
        );
        if ((pending.rows[0]?.c ?? 0) > 0) {
          throw new ConflictException({ code: 'INVALID_ROWS_REMAIN', pending: pending.rows[0].c });
        }
        const rows = await client.query<StagingRow>(
          `SELECT id::text AS id, row_number, source_key, raw_payload,
                  normalized_payload, validation_status, planned_action,
                  validation_errors, match_status, review_status
             FROM integration.staging_records
            WHERE batch_id = $1
              AND validation_status IN ('VALID', 'WARNING')
              AND review_status = 'APPROVED'
            ORDER BY row_number
            FOR UPDATE`,
          [batchId],
        );
        let inserted = 0;
        let updated = 0;
        for (const row of rows.rows) {
          const data = (row.normalized_payload ?? {}) as Record<string, unknown>;
          let targetId = '';
          let outcome: 'INSERT' | 'UPDATE' = 'INSERT';
          if (batch.entity_type === 'PRODUCTS') {
            const committed = await this.commitProduct(client, data);
            targetId = committed.targetId;
            outcome = committed.outcome;
          } else if (batch.entity_type === 'MANUFACTURERS') {
            const committed = await this.upsertManufacturer(client, data);
            targetId = committed.targetId;
            outcome = committed.outcome;
          } else if (batch.entity_type === 'IMPORTERS') {
            const committed = await this.upsertImporter(client, data);
            targetId = committed.targetId;
            outcome = committed.outcome;
          } else {
            throw new BadRequestException({ code: 'UNSUPPORTED_ENTITY_TYPE' });
          }
          if (outcome === 'INSERT') inserted++;
          else updated++;
          await client.query(
            `UPDATE integration.staging_records
                SET target_entity_id = $2, committed_at = now()
              WHERE id = $1`,
            [row.id, targetId],
          );
        }
        const newSummary = {
          ...summary,
          committedBy: actor.userId,
          committedAt: new Date().toISOString(),
        };
        await client.query(
          `UPDATE integration.import_batches
              SET status = 'COMMITTED', committed_at = now(),
                  inserted_rows = $2, updated_rows = $3, summary = $4::jsonb
            WHERE id = $1`,
          [batchId, inserted, updated, JSON.stringify(newSummary)],
        );
        await this.outbox.record(client, {
          aggregateSchema: 'integration',
          aggregateTable: 'import_batches',
          aggregateId: batchId,
          eventType: 'integration.import.committed',
          payload: {
            batchId,
            inserted,
            updated,
            recipientUserId: batch.uploaded_by ?? actor.userId,
          },
        });
        return { batchId, inserted, updated, alreadyCommitted: false };
      },
    );
  }

  async rollbackBatch(
    actor: AuthenticatedActor,
    batchId: string,
  ): Promise<{ batchId: string; status: string }> {
    return this.runner.run(
      actor,
      'integration.rollback',
      { schema: 'integration', table: 'import_batches', id: batchId },
      async (client) => {
        const batch = await this.lockBatch(client, batchId);
        if (batch.status === 'COMMITTED') {
          throw new ConflictException({ code: 'BATCH_NOT_ROLLBACKABLE' });
        }
        await client.query(
          'DELETE FROM integration.staging_records WHERE batch_id = $1',
          [batchId],
        );
        await client.query(
          `UPDATE integration.import_batches
              SET status = 'ROLLED_BACK', finished_at = now()
            WHERE id = $1`,
          [batchId],
        );
        await this.audit(client, actor, 'BATCH_ROLLED_BACK', { batchId });
        return { batchId, status: 'ROLLED_BACK' };
      },
    );
  }

  async getBatch(
    actor: AuthenticatedActor,
    batchId: string,
  ): Promise<Record<string, unknown>> {
    void actor;
    const batch = await this.db.query(
      'SELECT * FROM integration.import_batches WHERE id = $1',
      [batchId],
    );
    if (batch.rows.length === 0) {
      throw new NotFoundException({ code: 'BATCH_NOT_FOUND' });
    }
    const counts = await this.db.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE validation_status = 'ERROR')::int AS errors,
              count(*) FILTER (WHERE validation_status IN ('VALID', 'WARNING'))::int AS valid,
              count(*) FILTER (WHERE review_status = 'PENDING')::int AS pending_reviews
         FROM integration.staging_records
        WHERE batch_id = $1`,
      [batchId],
    );
    return { batch: batch.rows[0], counts: counts.rows[0] };
  }

  async listBatches(limit = 50): Promise<Array<Record<string, unknown>>> {
    const safeLimit = Math.min(200, Math.max(1, limit));
    const result = await this.db.query(
      `SELECT id, batch_ref, source_code, entity_type, source_file_name,
              source_sha256, source_encoding, total_rows, valid_rows,
              error_rows, inserted_rows, updated_rows, skipped_rows,
              status, uploaded_by, started_at, committed_at, finished_at
         FROM integration.import_batches
        ORDER BY started_at DESC
        LIMIT $1`,
      [safeLimit],
    );
    return result.rows as Array<Record<string, unknown>>;
  }

  async listRows(
    actor: AuthenticatedActor,
    batchId: string,
    filter: { validationStatus?: string; reviewStatus?: string; limit?: number; offset?: number },
  ): Promise<Array<Record<string, unknown>>> {
    void actor;
    const limit = Math.min(200, Math.max(1, filter.limit ?? 100));
    const offset = Math.max(0, filter.offset ?? 0);
    const result = await this.db.query(
      `SELECT id, batch_id, row_number, entity_type, source_record_id, source_key,
              raw_payload, normalized_payload, validation_status, planned_action,
              validation_errors, match_status, review_status, reviewed_by,
              reviewed_at, target_entity_id, committed_at, processed_at
         FROM integration.staging_records
        WHERE batch_id = $1
          AND ($2::text IS NULL OR validation_status = $2)
          AND ($3::text IS NULL OR review_status = $3)
        ORDER BY row_number
        LIMIT $4 OFFSET $5`,
      [batchId, filter.validationStatus ?? null, filter.reviewStatus ?? null, limit, offset],
    );
    return result.rows as Array<Record<string, unknown>>;
  }

  // ---------------------------------------------------------------------------
  // Commit transforms (existing mdm.* model; import_commit GUC bypasses the
  // read-only mirror trigger only inside this transaction).
  // ---------------------------------------------------------------------------

  private async commitProduct(
    client: PoolClient,
    d: Record<string, unknown>,
  ): Promise<{ targetId: string; outcome: 'INSERT' | 'UPDATE' }> {
    const mfg = await client.query<{ id: string }>(
      'SELECT id FROM mdm.manufacturers WHERE siamed_mfg_id = $1',
      [str(d['siamed_mfg_id'])],
    );
    if (!mfg.rows[0]) {
      throw new ConflictException({ code: 'MANUFACTURER_NOT_FOUND' });
    }
    const imp = await client.query<{ id: string }>(
      'SELECT id FROM mdm.importers WHERE siamed_agent_id = $1',
      [str(d['siamed_agent_id'])],
    );
    if (!imp.rows[0]) {
      throw new ConflictException({ code: 'IMPORTER_NOT_FOUND' });
    }
    const localStatus = LOCAL_STATUS_BY_SIAMED[str(d['reg_status']).toUpperCase()] ?? 'UNREVIEWED';
    const existingReg = await client.query<{ id: string; product_id: string }>(
      'SELECT id, product_id FROM mdm.product_registrations WHERE siamed_reg_no = $1',
      [str(d['siamed_reg_no'])],
    );
    const cold = parseYes(d['is_cold_chain']);
    if (existingReg.rows[0]) {
      const reg = existingReg.rows[0];
      await client.query(
        `UPDATE mdm.products
            SET trade_name = $2, generic_display_name = $3, mah_name = $4,
                siamed_product_id = COALESCE($5, siamed_product_id),
                source_system = 'SIAMED', last_synced_at = now()
          WHERE id = $1`,
        [
          reg.product_id,
          str(d['trade_name']),
          str(d['generic_name_inn']) || null,
          str(d['mah_name']) || null,
          str(d['siamed_prod_id']) || null,
        ],
      );
      await this.upsertPresentation(client, reg.product_id, reg.id, d, cold);
      await client.query(
        `UPDATE mdm.product_registrations
            SET manufacturer_id = $2, importer_id = $3,
                registration_date = $4, expiry_date = $5,
                siamed_status = $6, local_regulatory_status = $7,
                source_system = 'SIAMED'
          WHERE id = $1`,
        [
          reg.id,
          mfg.rows[0].id,
          imp.rows[0].id,
          str(d['reg_date']) || null,
          str(d['reg_expiry_date']) || null,
          str(d['reg_status']) || null,
          localStatus,
        ],
      );
      await this.linkIngredient(client, reg.product_id, d);
      return { targetId: reg.id, outcome: 'UPDATE' };
    }
    const product = await client.query<{ id: string }>(
      `INSERT INTO mdm.products(
         trade_name, generic_display_name, mah_name, siamed_product_id,
         source_system, last_synced_at)
       VALUES ($1, $2, $3, $4, 'SIAMED', now())
       RETURNING id`,
      [
        str(d['trade_name']),
        str(d['generic_name_inn']) || null,
        str(d['mah_name']) || null,
        str(d['siamed_prod_id']) || null,
      ],
    );
    const productId = product.rows[0].id;
    const presentationId = await this.upsertPresentation(client, productId, null, d, cold);
    void presentationId;
    const registration = await client.query<{ id: string }>(
      `INSERT INTO mdm.product_registrations(
         product_id, siamed_reg_no, manufacturer_id, importer_id,
         registration_date, expiry_date, siamed_status,
         local_regulatory_status, source_system)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'SIAMED')
       RETURNING id`,
      [
        productId,
        str(d['siamed_reg_no']),
        mfg.rows[0].id,
        imp.rows[0].id,
        str(d['reg_date']) || null,
        str(d['reg_expiry_date']) || null,
        str(d['reg_status']) || null,
        localStatus,
      ],
    );
    await this.linkIngredient(client, productId, d);
    return { targetId: registration.rows[0].id, outcome: 'INSERT' };
  }

  private async upsertPresentation(
    client: PoolClient,
    productId: string,
    registrationId: string | null,
    d: Record<string, unknown>,
    cold: boolean,
  ): Promise<string> {
    const dosage = str(d['dosage_form_code']);
    const strength = str(d['strength_display']);
    const pack = str(d['pack_size']);
    const found = await client.query<{ id: string }>(
      `SELECT id FROM mdm.product_presentations
        WHERE product_id = $1 AND dosage_form_code = $2
          AND strength_display = $3 AND pack_description = $4
        LIMIT 1`,
      [productId, dosage, strength, pack],
    );
    if (found.rows[0]) {
      await client.query(
        `UPDATE mdm.product_presentations
            SET registration_id = COALESCE($2, registration_id),
                route_code = $3, atc_code = $4, storage_conditions = $5,
                is_cold_chain = $6, prescription_type = $7
          WHERE id = $1`,
        [
          found.rows[0].id,
          registrationId,
          str(d['route_code']) || null,
          str(d['atc_code']) || null,
          str(d['storage_conditions']) || null,
          cold,
          str(d['prescription_type']) || null,
        ],
      );
      return found.rows[0].id;
    }
    const created = await client.query<{ id: string }>(
      `INSERT INTO mdm.product_presentations(
         product_id, registration_id, dosage_form_code, route_code,
         strength_display, pack_description, atc_code, storage_conditions,
         is_cold_chain, prescription_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id`,
      [
        productId,
        registrationId,
        dosage,
        str(d['route_code']) || null,
        strength,
        pack,
        str(d['atc_code']) || null,
        str(d['storage_conditions']) || null,
        cold,
        str(d['prescription_type']) || null,
      ],
    );
    return created.rows[0].id;
  }

  private async linkIngredient(
    client: PoolClient,
    productId: string,
    d: Record<string, unknown>,
  ): Promise<void> {
    const generic = str(d['generic_name_inn']);
    if (!generic) return;
    try {
      await client.query('SAVEPOINT ingredient_link');
      let ingredient = await client.query<{ id: string }>(
        'SELECT id FROM ref.active_ingredients WHERE upper(name_en) = upper($1) LIMIT 1',
        [generic],
      );
      if (!ingredient.rows[0]) {
        const innCode = `SIAMED-${generic.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 40)}`;
        const created = await client.query<{ id: string }>(
          `INSERT INTO ref.active_ingredients(inn_code, name_en, atc_code)
           VALUES ($1, $2, $3)
           ON CONFLICT (inn_code) DO NOTHING
           RETURNING id`,
          [innCode, generic, str(d['atc_code']).slice(0, 7) || null],
        );
        if (created.rows[0]) {
          ingredient = created;
        } else {
          ingredient = await client.query<{ id: string }>(
            'SELECT id FROM ref.active_ingredients WHERE inn_code = $1',
            [innCode],
          );
        }
      }
      const ingredientId = ingredient.rows[0]?.id;
      if (!ingredientId) {
        await client.query('RELEASE SAVEPOINT ingredient_link');
        return;
      }
      const presentation = await client.query<{ id: string }>(
        `SELECT id FROM mdm.product_presentations
          WHERE product_id = $1 AND dosage_form_code = $2
            AND strength_display = $3 AND pack_description = $4
          LIMIT 1`,
        [
          productId,
          str(d['dosage_form_code']),
          str(d['strength_display']),
          str(d['pack_size']),
        ],
      );
      const presentationId = presentation.rows[0]?.id;
      if (!presentationId) {
        await client.query('RELEASE SAVEPOINT ingredient_link');
        return;
      }
      const strengthMatch = str(d['strength_display']).match(/[0-9]+(?:\.[0-9]+)?/);
      const strengthValue = strengthMatch ? Number(strengthMatch[0]) : null;
      const unitMatch = str(d['strength_display']).match(/[0-9]+(?:\.[0-9]+)?\s*([A-Za-z%]+)/);
      const unitRaw = unitMatch?.[1]?.toUpperCase() ?? null;
      let unitCode: string | null = null;
      if (unitRaw) {
        const unit = await client.query<{ unit_code: string }>(
          'SELECT unit_code FROM ref.units WHERE upper(unit_code) = $1 OR upper(siamed_code) = $1 LIMIT 1',
          [unitRaw],
        );
        unitCode = unit.rows[0]?.unit_code ?? null;
      }
      await client.query(
        `INSERT INTO mdm.product_ingredients(
           presentation_id, ingredient_id, strength_value, strength_unit_code, is_primary)
         VALUES ($1, $2, $3, $4, true)
         ON CONFLICT DO NOTHING`,
        [presentationId, ingredientId, strengthValue, unitCode],
      );
      await client.query('RELEASE SAVEPOINT ingredient_link');
    } catch {
      await client.query('ROLLBACK TO SAVEPOINT ingredient_link');
    }
  }

  private async upsertManufacturer(
    client: PoolClient,
    d: Record<string, unknown>,
  ): Promise<{ targetId: string; outcome: 'INSERT' | 'UPDATE' }> {
    const siamedId = str(d['siamed_mfg_id']);
    const existing = await client.query<{ id: string }>(
      'SELECT id FROM mdm.manufacturers WHERE siamed_mfg_id = $1',
      [siamedId],
    );
    const status = str(d['status']) || 'ACTIVE';
    if (existing.rows[0]) {
      await client.query(
        `UPDATE mdm.manufacturers
            SET name_en = $2, name_ar = $3, country_code = $4, address = $5,
                gmp_cert_no = $6, gmp_expiry_date = $7, notes = $8,
                local_regulatory_status = $9, source_system = 'SIAMED',
                last_synced_at = now()
          WHERE id = $1`,
        [
          existing.rows[0].id,
          str(d['name_en']),
          str(d['name_ar']) || null,
          str(d['country_code']) || null,
          str(d['address']) || null,
          str(d['gmp_cert_no']) || null,
          str(d['gmp_expiry_date']) || null,
          str(d['notes']) || null,
          status,
        ],
      );
      return { targetId: existing.rows[0].id, outcome: 'UPDATE' };
    }
    const created = await client.query<{ id: string }>(
      `INSERT INTO mdm.manufacturers(
         siamed_mfg_id, name_en, name_ar, country_code, address,
         gmp_cert_no, gmp_expiry_date, notes, local_regulatory_status,
         source_system, last_synced_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'SIAMED', now())
       RETURNING id`,
      [
        siamedId,
        str(d['name_en']),
        str(d['name_ar']) || null,
        str(d['country_code']) || null,
        str(d['address']) || null,
        str(d['gmp_cert_no']) || null,
        str(d['gmp_expiry_date']) || null,
        str(d['notes']) || null,
        status,
      ],
    );
    return { targetId: created.rows[0].id, outcome: 'INSERT' };
  }

  private async upsertImporter(
    client: PoolClient,
    d: Record<string, unknown>,
  ): Promise<{ targetId: string; outcome: 'INSERT' | 'UPDATE' }> {
    const siamedId = str(d['siamed_agent_id']);
    const existing = await client.query<{ id: string }>(
      'SELECT id FROM mdm.importers WHERE siamed_agent_id = $1',
      [siamedId],
    );
    const status = str(d['status']) || 'ACTIVE';
    const hasAden = d['has_aden_warehouse'] === true || parseYes(d['has_aden_warehouse']);
    if (existing.rows[0]) {
      await client.query(
        `UPDATE mdm.importers
            SET name_ar = $2, name_en = $3, local_license_no = $4,
                license_issue_date = $5, license_expiry_date = $6,
                governorate_code = $7, has_aden_warehouse = $8,
                aden_warehouse_address = $9, owner_name = $10, phone = $11,
                email = $12, local_operational_status = $13,
                source_system = 'SIAMED', last_synced_at = now()
          WHERE id = $1`,
        [
          existing.rows[0].id,
          str(d['name_ar']),
          str(d['name_en']) || null,
          str(d['local_license_no']) || null,
          str(d['license_issue_date']) || null,
          str(d['license_expiry_date']) || null,
          str(d['governorate_code']) || null,
          hasAden,
          str(d['aden_warehouse_address']) || null,
          str(d['owner_name']) || null,
          str(d['phone']) || null,
          str(d['email']) || null,
          status,
        ],
      );
      return { targetId: existing.rows[0].id, outcome: 'UPDATE' };
    }
    const created = await client.query<{ id: string }>(
      `INSERT INTO mdm.importers(
         siamed_agent_id, name_ar, name_en, local_license_no,
         license_issue_date, license_expiry_date, governorate_code,
         has_aden_warehouse, aden_warehouse_address, owner_name, phone,
         email, local_operational_status, source_system, last_synced_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'SIAMED', now())
       RETURNING id`,
      [
        siamedId,
        str(d['name_ar']),
        str(d['name_en']) || null,
        str(d['local_license_no']) || null,
        str(d['license_issue_date']) || null,
        str(d['license_expiry_date']) || null,
        str(d['governorate_code']) || null,
        hasAden,
        str(d['aden_warehouse_address']) || null,
        str(d['owner_name']) || null,
        str(d['phone']) || null,
        str(d['email']) || null,
        status,
      ],
    );
    return { targetId: created.rows[0].id, outcome: 'INSERT' };
  }

  // ---------------------------------------------------------------------------
  // Validation / normalization.
  // ---------------------------------------------------------------------------

  private async lockBatch(client: PoolClient, batchId: string): Promise<BatchRow> {
    const result = await client.query<BatchRow>(
      'SELECT id, batch_ref, entity_type, status, uploaded_by, total_rows, summary FROM integration.import_batches WHERE id = $1 FOR UPDATE',
      [batchId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new NotFoundException({ code: 'BATCH_NOT_FOUND' });
    }
    return row;
  }

  private async loadContext(client: PoolClient) {
    const dosage = new Map<string, string>();
    const dosageTargets = new Set<string>();
    for (const r of (
      await client.query<{ form_code: string; siamed_code: string | null }>(
        'SELECT form_code, siamed_code FROM ref.dosage_forms',
      )
    ).rows) {
      dosage.set(r.form_code.toUpperCase(), r.form_code);
      if (r.siamed_code) dosage.set(r.siamed_code.toUpperCase(), r.form_code);
      dosageTargets.add(r.form_code);
    }
    const routes = new Map<string, string>();
    const routeTargets = new Set<string>();
    for (const r of (
      await client.query<{ route_code: string; siamed_code: string | null }>(
        'SELECT route_code, siamed_code FROM ref.routes',
      )
    ).rows) {
      routes.set(r.route_code.toUpperCase(), r.route_code);
      if (r.siamed_code) routes.set(r.siamed_code.toUpperCase(), r.route_code);
      routeTargets.add(r.route_code);
    }
    const countries = new Map<string, string>();
    for (const r of (
      await client.query<{ country_code: string; siamed_code: string | null }>(
        'SELECT country_code, siamed_code FROM ref.countries',
      )
    ).rows) {
      countries.set(r.country_code.toUpperCase(), r.country_code);
      if (r.siamed_code) countries.set(r.siamed_code.toUpperCase(), r.country_code);
    }
    const govs = new Set<string>();
    for (const r of (
      await client.query<{ governorate_code: string }>(
        'SELECT governorate_code FROM ref.governorates',
      )
    ).rows) {
      govs.add(r.governorate_code);
    }
    const statusMap = new Map<string, string>();
    for (const r of (
      await client.query<{ source_value: string; target_value: string }>(
        `SELECT source_value, target_value FROM integration.code_mappings
          WHERE source_code = 'SIAMED' AND domain = 'REG_STATUS' AND is_active`,
      )
    ).rows) {
      statusMap.set(r.source_value.toUpperCase(), r.target_value);
    }
    const mfgs = new Set<string>(
      (
        await client.query<{ siamed_mfg_id: string }>(
          'SELECT siamed_mfg_id FROM mdm.manufacturers WHERE siamed_mfg_id IS NOT NULL',
        )
      ).rows.map((r) => r.siamed_mfg_id),
    );
    const agents = new Set<string>(
      (
        await client.query<{ siamed_agent_id: string }>(
          'SELECT siamed_agent_id FROM mdm.importers WHERE siamed_agent_id IS NOT NULL',
        )
      ).rows.map((r) => r.siamed_agent_id),
    );
    const regNos = new Set<string>(
      (
        await client.query<{ siamed_reg_no: string }>(
          'SELECT siamed_reg_no FROM mdm.product_registrations',
        )
      ).rows.map((r) => r.siamed_reg_no),
    );
    const ingredients = new Set<string>(
      (
        await client.query<{ n: string }>(
          'SELECT upper(name_en) AS n FROM ref.active_ingredients',
        )
      ).rows.map((r) => r.n),
    );
    return {
      dosage,
      dosageTargets,
      routes,
      routeTargets,
      countries,
      govs,
      statusMap,
      mfgs,
      agents,
      regNos,
      ingredients,
    };
  }

  private normalizeRow(
    entityType: string,
    raw: Raw,
    ctx: Awaited<ReturnType<typeof this.loadContext>>,
  ): { data: Record<string, unknown>; errors: FieldError[]; warnings: FieldError[] } {
    if (entityType === 'MANUFACTURERS') return this.normalizeManufacturer(raw, ctx);
    if (entityType === 'IMPORTERS') return this.normalizeImporter(raw, ctx);
    return this.normalizeProduct(raw, ctx);
  }

  private normalizeProduct(
    raw: Raw,
    ctx: Awaited<ReturnType<typeof this.loadContext>>,
  ): { data: Record<string, unknown>; errors: FieldError[]; warnings: FieldError[] } {
    const errors: FieldError[] = [];
    const warnings: FieldError[] = [];
    const err = (field: string, code: string, message: string) =>
      errors.push({ field, code, severity: 'ERROR', message });
    const siamed_reg_no = str(raw['siamed_reg_no']);
    const siamed_prod_id = str(raw['siamed_prod_id']);
    const trade_name = str(raw['trade_name']);
    const generic_name_inn = str(raw['generic_name_inn']);
    const dosageRaw = str(raw['dosage_form_code']);
    const strength_display = str(raw['strength_display']);
    const pack_size = str(raw['pack_size']);
    const routeRaw = str(raw['route_code']);
    const atc_code = str(raw['atc_code']).toUpperCase();
    const siamed_mfg_id = str(raw['siamed_mfg_id']);
    const mah_name = str(raw['mah_name']);
    const siamed_agent_id = str(raw['siamed_agent_id']);
    const regDateIn = str(raw['reg_date']) || str(raw['reg_date_raw']);
    const expDateIn = str(raw['reg_expiry_date']) || str(raw['reg_expiry_date_raw']);
    const statusIn = str(raw['reg_status']) || str(raw['reg_status_raw']);
    const storage_conditions = str(raw['storage_conditions']);
    const coldRaw = raw['is_cold_chain'] ?? raw['is_cold_chain_raw'];
    const rxIn = (str(raw['prescription_type']) || str(raw['prescription_type_raw']) || 'POM').toUpperCase();

    const dosage_form_code =
      ctx.dosage.get(dosageRaw.toUpperCase()) ?? dosageRaw.toUpperCase();
    const route_code = routeRaw
      ? (ctx.routes.get(routeRaw.toUpperCase()) ?? routeRaw.toUpperCase())
      : '';
    const reg_status =
      ctx.statusMap.get(statusIn.toUpperCase()) ??
      REG_STATUS_FALLBACK[statusIn.toUpperCase()] ??
      statusIn.toUpperCase();
    const reg_date = isoDate(regDateIn);
    const reg_expiry_date = isoDate(expDateIn);

    const required: Array<[string, string]> = [
      ['siamed_reg_no', siamed_reg_no],
      ['trade_name', trade_name],
      ['generic_name_inn', generic_name_inn],
      ['dosage_form_code', dosageRaw],
      ['strength_display', strength_display],
      ['pack_size', pack_size],
      ['siamed_mfg_id', siamed_mfg_id],
      ['siamed_agent_id', siamed_agent_id],
    ];
    for (const [field, value] of required) {
      if (!value) err(field, 'REQUIRED_FIELD_MISSING', `${field} is required`);
    }
    if (!reg_date) err('reg_date', 'INVALID_DATE', `Invalid registration date: ${regDateIn}`);
    if (!reg_expiry_date) {
      err('reg_expiry_date', 'INVALID_DATE', `Invalid expiry date: ${expDateIn}`);
    }
    if (reg_date && reg_expiry_date && reg_expiry_date < reg_date) {
      err('reg_expiry_date', 'DATE_ORDER_INVALID', 'Expiry date precedes registration date');
    }
    if (dosage_form_code && ctx.dosageTargets.size > 0 && !ctx.dosageTargets.has(dosage_form_code)) {
      err('dosage_form_code', 'UNKNOWN_DOSAGE_FORM', `Unknown dosage form: ${dosageRaw}`);
    }
    if (route_code && ctx.routeTargets.size > 0 && !ctx.routeTargets.has(route_code)) {
      err('route_code', 'UNKNOWN_ROUTE', `Unknown route: ${routeRaw}`);
    }
    if (!VALID_REG_STATUSES.has(reg_status)) {
      err('reg_status', 'UNKNOWN_REG_STATUS', `Unknown registration status: ${statusIn}`);
    }
    if (!['POM', 'OTC', 'CONTROLLED', 'HOSPITAL_ONLY'].includes(rxIn)) {
      err('prescription_type', 'UNKNOWN_PRESCRIPTION_TYPE', `Unknown prescription type: ${rxIn}`);
    }
    if (siamed_mfg_id && !ctx.mfgs.has(siamed_mfg_id)) {
      err('siamed_mfg_id', 'MANUFACTURER_NOT_FOUND', `Manufacturer not found: ${siamed_mfg_id}`);
    }
    if (siamed_agent_id && !ctx.agents.has(siamed_agent_id)) {
      err('siamed_agent_id', 'IMPORTER_NOT_FOUND', `Importer not found: ${siamed_agent_id}`);
    }
    if (generic_name_inn && !ctx.ingredients.has(generic_name_inn.toUpperCase())) {
      warnings.push({
        field: 'generic_name_inn',
        code: 'INGREDIENT_WILL_BE_CREATED',
        severity: 'WARNING',
        message: `Active ingredient will be created on commit: ${generic_name_inn}`,
      });
    }
    return {
      data: {
        siamed_reg_no,
        siamed_prod_id: siamed_prod_id || null,
        trade_name,
        generic_name_inn,
        dosage_form_code,
        strength_display,
        pack_size,
        route_code: route_code || null,
        atc_code: atc_code || null,
        siamed_mfg_id,
        mah_name: mah_name || null,
        siamed_agent_id,
        reg_date: reg_date ?? regDateIn,
        reg_expiry_date: reg_expiry_date ?? expDateIn,
        reg_status,
        storage_conditions: storage_conditions || null,
        is_cold_chain: parseYes(coldRaw) ? 'YES' : 'NO',
        prescription_type: rxIn,
      },
      errors,
      warnings,
    };
  }

  private normalizeManufacturer(
    raw: Raw,
    ctx: Awaited<ReturnType<typeof this.loadContext>>,
  ): { data: Record<string, unknown>; errors: FieldError[]; warnings: FieldError[] } {
    const errors: FieldError[] = [];
    const err = (field: string, code: string, message: string) =>
      errors.push({ field, code, severity: 'ERROR', message });
    const siamed_mfg_id = str(raw['siamed_mfg_id']);
    const name_en = str(raw['name_en']);
    const name_ar = str(raw['name_ar']);
    const countryRaw = str(raw['country_code']);
    const country_code = countryRaw
      ? (ctx.countries.get(countryRaw.toUpperCase()) ?? countryRaw.toUpperCase())
      : '';
    const status = (str(raw['status']) || 'ACTIVE').toUpperCase();
    const gmpExpiry = str(raw['gmp_expiry_date']);
    if (!siamed_mfg_id) err('siamed_mfg_id', 'REQUIRED_FIELD_MISSING', 'siamed_mfg_id is required');
    if (!name_en) err('name_en', 'REQUIRED_FIELD_MISSING', 'name_en is required');
    if (countryRaw && ctx.countries.size > 0 && !ctx.countries.has(countryRaw.toUpperCase())) {
      err('country_code', 'UNKNOWN_COUNTRY', `Unknown country: ${countryRaw}`);
    }
    if (!['ACTIVE', 'SUSPENDED', 'REVOKED', 'UNDER_REVIEW'].includes(status)) {
      err('status', 'UNKNOWN_STATUS', `Unknown manufacturer status: ${status}`);
    }
    if (gmpExpiry && !isoDate(gmpExpiry)) {
      err('gmp_expiry_date', 'INVALID_DATE', `Invalid GMP expiry date: ${gmpExpiry}`);
    }
    return {
      data: {
        siamed_mfg_id,
        name_en,
        name_ar: name_ar || null,
        country_code: country_code || null,
        address: str(raw['address']) || null,
        gmp_cert_no: str(raw['gmp_cert_no']) || null,
        gmp_expiry_date: gmpExpiry || null,
        status,
        notes: str(raw['notes']) || null,
      },
      errors,
      warnings: [],
    };
  }

  private normalizeImporter(
    raw: Raw,
    ctx: Awaited<ReturnType<typeof this.loadContext>>,
  ): { data: Record<string, unknown>; errors: FieldError[]; warnings: FieldError[] } {
    const errors: FieldError[] = [];
    const err = (field: string, code: string, message: string) =>
      errors.push({ field, code, severity: 'ERROR', message });
    const siamed_agent_id = str(raw['siamed_agent_id']);
    const name_ar = str(raw['name_ar']);
    const governorate_code = str(raw['governorate_code']);
    const status = (str(raw['status']) || 'ACTIVE').toUpperCase();
    const issueDate = str(raw['license_issue_date']);
    const expiryDate = str(raw['license_expiry_date']);
    if (!siamed_agent_id) err('siamed_agent_id', 'REQUIRED_FIELD_MISSING', 'siamed_agent_id is required');
    if (!name_ar) err('name_ar', 'REQUIRED_FIELD_MISSING', 'name_ar is required');
    if (governorate_code && ctx.govs.size > 0 && !ctx.govs.has(governorate_code)) {
      err('governorate_code', 'UNKNOWN_GOVERNORATE', `Unknown governorate: ${governorate_code}`);
    }
    if (!['ACTIVE', 'SUSPENDED', 'FROZEN', 'REVOKED', 'UNDER_REVIEW'].includes(status)) {
      err('status', 'UNKNOWN_STATUS', `Unknown importer status: ${status}`);
    }
    if (issueDate && !isoDate(issueDate)) {
      err('license_issue_date', 'INVALID_DATE', `Invalid license issue date: ${issueDate}`);
    }
    if (expiryDate && !isoDate(expiryDate)) {
      err('license_expiry_date', 'INVALID_DATE', `Invalid license expiry date: ${expiryDate}`);
    }
    if (issueDate && expiryDate && isoDate(issueDate) && isoDate(expiryDate) && expiryDate < issueDate) {
      err('license_expiry_date', 'DATE_ORDER_INVALID', 'License expiry precedes issue date');
    }
    return {
      data: {
        siamed_agent_id,
        name_ar,
        name_en: str(raw['name_en']) || null,
        local_license_no: str(raw['license_no']) || str(raw['local_license_no']) || null,
        license_issue_date: issueDate || null,
        license_expiry_date: expiryDate || null,
        governorate_code: governorate_code || null,
        has_aden_warehouse: parseYes(raw['has_aden_warehouse']),
        aden_warehouse_address: str(raw['aden_warehouse_address']) || null,
        owner_name: str(raw['owner_name']) || null,
        phone: str(raw['phone']) || null,
        email: str(raw['email']) || null,
        status,
      },
      errors,
      warnings: [],
    };
  }

  private async audit(
    client: PoolClient,
    actor: AuthenticatedActor,
    action: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    await client.query(
      `INSERT INTO audit.security_events(
         event_type, outcome, actor_user_id, request_id, reason_code, details)
       VALUES ('ADMIN_SECURITY_CHANGE', 'SUCCESS', $1, $2, $3, $4::jsonb)`,
      [actor.userId, actor.requestId, action, JSON.stringify(details)],
    );
  }
}
