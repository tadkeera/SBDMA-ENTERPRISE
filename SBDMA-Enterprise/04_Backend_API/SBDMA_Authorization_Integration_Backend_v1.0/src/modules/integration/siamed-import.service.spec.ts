import { SiamedImportService } from './siamed-import.service';

const actor = {
  userId: 'creator-1',
  staffId: 'staff-1',
  requestId: 'req-1',
  permissions: ['integration.validate'],
};

function makeRunner(client: { query: jest.Mock }) {
  return {
    run: jest.fn(
      async (
        _actor: unknown,
        _permission: unknown,
        _target: unknown,
        work: (client: unknown) => Promise<unknown>,
      ) => work(client),
    ),
  };
}

describe('SiamedImportService.validateBatch', () => {
  it('flags a row whose manufacturer does not exist', async () => {
    const updates: Array<{ sql: string; params: unknown[] }> = [];
    const client = {
      query: jest.fn(async (sql: string, params: unknown[] = []) => {
        if (sql.includes('FROM integration.import_batches')) {
          return {
            rows: [
              {
                id: 'batch-1',
                batch_ref: 'IMP-1',
                entity_type: 'PRODUCTS',
                status: 'STAGED',
                uploaded_by: 'creator-1',
                total_rows: 1,
                summary: {},
              },
            ],
          };
        }
        if (sql.includes('FROM ref.dosage_forms')) {
          return { rows: [{ form_code: 'TAB', siamed_code: 'TABLET' }] };
        }
        if (sql.includes('FROM ref.routes')) {
          return { rows: [{ route_code: 'ORAL', siamed_code: 'PO' }] };
        }
        if (sql.includes('FROM ref.countries')) {
          return { rows: [{ country_code: 'JOR', siamed_code: 'JO' }] };
        }
        if (sql.includes('FROM ref.governorates')) {
          return { rows: [{ governorate_code: 'ADN' }] };
        }
        if (sql.includes('FROM integration.code_mappings')) return { rows: [] };
        if (sql.includes('FROM mdm.manufacturers')) return { rows: [] };
        if (sql.includes('FROM mdm.importers')) {
          return { rows: [{ siamed_agent_id: 'IMP-01' }] };
        }
        if (sql.includes('FROM mdm.product_registrations')) return { rows: [] };
        if (sql.includes('FROM ref.active_ingredients')) {
          return { rows: [{ n: 'AMOXICILLIN + CLAVULANIC ACID' }] };
        }
        if (sql.includes('FROM integration.staging_records')) {
          return {
            rows: [
              {
                id: 'row-1',
                row_number: 1,
                source_key: 'REG-1',
                raw_payload: {
                  siamed_reg_no: 'REG-1',
                  siamed_prod_id: 'P1',
                  trade_name: 'Smoke',
                  generic_name_inn: 'Amoxicillin + Clavulanic Acid',
                  dosage_form_code: 'TAB',
                  strength_display: '10mg',
                  pack_size: '10 Tablets',
                  route_code: 'ORAL',
                  atc_code: 'A01AA01',
                  siamed_mfg_id: 'MFG-MISSING',
                  mah_name: 'M',
                  siamed_agent_id: 'IMP-01',
                  reg_date: '2024-01-01',
                  reg_expiry_date: '2029-01-01',
                  reg_status: 'REGISTERED',
                  storage_conditions: '',
                  is_cold_chain: 'NO',
                  prescription_type: 'POM',
                },
                normalized_payload: null,
                validation_status: 'PENDING',
                planned_action: null,
                validation_errors: [],
                match_status: null,
                review_status: 'PENDING',
              },
            ],
          };
        }
        if (sql.includes('UPDATE integration.staging_records')) {
          updates.push({ sql, params });
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
    };
    const service = new SiamedImportService(
      makeRunner(client) as never,
      {} as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
    );

    const result = await service.validateBatch(actor, 'batch-1');
    expect(result.errors).toBe(1);
    expect(result.valid).toBe(0);
    const rowUpdate = updates.find((u) =>
      u.sql.includes('UPDATE integration.staging_records'),
    );
    expect(String(rowUpdate?.params[3])).toContain('MANUFACTURER_NOT_FOUND');
  });
});

describe('SiamedImportService.commitBatch', () => {
  it('rejects committing a batch that was never approved', async () => {
    const client = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM integration.import_batches')) {
          return {
            rows: [
              {
                id: 'batch-1',
                batch_ref: 'IMP-1',
                entity_type: 'PRODUCTS',
                status: 'VALIDATED',
                uploaded_by: 'creator-1',
                total_rows: 1,
                summary: {},
              },
            ],
          };
        }
        return { rows: [], rowCount: 1 };
      }),
    };
    const service = new SiamedImportService(
      makeRunner(client) as never,
      {} as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
    );

    await expect(service.commitBatch(actor, 'batch-1')).rejects.toMatchObject({
      response: { code: 'BATCH_NOT_APPROVED' },
    });
  });
});
