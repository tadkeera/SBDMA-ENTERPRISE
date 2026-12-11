import { FormEvent, useEffect, useState } from 'react';
import { integrationApi } from '../api/client';
import { EmptyState, ErrorState, errorMessage, LoadingState } from '../components/States';
import { formatDateTime } from '../lib/format';

type Row = Record<string, unknown>;

export function NotificationsPage() {
  const [items, setItems] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  async function load() {
    setLoadError(null);
    try {
      setItems((await integrationApi.notifications()) as Row[]);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <>
      <h1>الإشعارات</h1>
      {loadError ? (
        <ErrorState message={loadError} onRetry={() => void load()} />
      ) : items === null ? (
        <LoadingState />
      ) : items.length === 0 ? (
        <EmptyState title="لا توجد إشعارات" hint="ستظهر هنا إشعارات الاستيراد والأحداث ذات الصلة بحسابك." />
      ) : (
        <section className="card">
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>العنوان</th><th>التفاصيل</th><th>الحالة</th><th>التاريخ</th><th>إجراء</th></tr></thead>
              <tbody>
                {items.map((n) => (
                  <tr key={String(n['id'])}>
                    <td>{String(n['title'] ?? '—')}</td>
                    <td>{String(n['body'] ?? '—')}</td>
                    <td>{n['is_read'] ? <span className="badge ok">مقروء</span> : <span className="badge warn">جديد</span>}</td>
                    <td>{formatDateTime(n['created_at'] as string | null)}</td>
                    <td>
                      {!n['is_read'] ? (
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => void integrationApi.markRead(String(n['id'])).then(() => void load())}
                        >
                          تعليم كمقروء
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

export function IntegrationPage() {
  const [batches, setBatches] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [entityType, setEntityType] = useState('PRODUCTS');
  const [sourceFileName, setSourceFileName] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [rowsJson, setRowsJson] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadBatches() {
    setLoadError(null);
    try {
      setBatches((await integrationApi.listBatches()) as Row[]);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  async function loadRows(batchId: string) {
    try {
      setRows((await integrationApi.listRows(batchId)) as Row[]);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  useEffect(() => {
    void loadBatches();
  }, []);

  async function run(event: FormEvent, action: () => Promise<string>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      setNotice(await action());
      await loadBatches();
      if (selectedId) await loadRows(selectedId);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function actionButton(action: () => Promise<string>) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      setNotice(await action());
      await loadBatches();
      if (selectedId) await loadRows(selectedId);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>تكامل SIAMED — استيراد البيانات</h1>
      <p>دورة مضبوطة: دفعات ← تحقق ← مراجعة صفوف ← اعتماد مستقل (SoD) ← التزام. المعاينات والأخطاء لا تمس البيانات المرجعية.</p>
      {notice ? <p role="status"><span className="badge ok">{notice}</span></p> : null}
      {error ? <p role="alert"><span className="badge err">{error}</span></p> : null}

      <section className="card">
        <h2>دفعات الاستيراد</h2>
        {loadError ? (
          <ErrorState message={loadError} onRetry={() => void loadBatches()} />
        ) : batches === null ? (
          <LoadingState />
        ) : batches.length === 0 ? (
          <EmptyState title="لا توجد دفعات بعد" hint="أنشئ دفعة جديدة من النموذج أدناه." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>المرجع</th><th>النوع</th><th>الملف</th><th>الحالة</th><th>الصفوف</th><th>إجراء</th></tr></thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={String(b['id'])}>
                    <td dir="ltr">{String(b['batch_ref'] ?? '—')}</td>
                    <td>{String(b['entity_type'] ?? '—')}</td>
                    <td dir="ltr">{String(b['source_file_name'] ?? '—')}</td>
                    <td><span className="badge">{String(b['status'] ?? '—')}</span></td>
                    <td>{String(b['total_rows'] ?? '—')}</td>
                    <td>
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => {
                          setSelectedId(String(b['id']));
                          void loadRows(String(b['id']));
                        }}
                      >
                        فتح
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>دفعة جديدة</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await integrationApi.createBatch({ entityType, sourceFileName });
          const id = String((res as { batchId?: unknown }).batchId ?? '');
          setSelectedId(id);
          return `تم إنشاء الدفعة: ${String((res as { batchRef?: unknown }).batchRef ?? id)}`;
        })}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="pb-type">نوع الكيان</label>
              <select id="pb-type" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
                <option value="PRODUCTS">منتجات</option>
                <option value="MANUFACTURERS">مصنعون</option>
                <option value="IMPORTERS">مستوردون</option>
              </select>
            </div>
            <div className="field"><label htmlFor="pb-file">اسم الملف المصدر</label><input id="pb-file" dir="ltr" required value={sourceFileName} onChange={(e) => setSourceFileName(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>إنشاء الدفعة</button>
        </form>
      </section>

      <section className="card">
        <h2>تفاصيل الدفعة المحددة</h2>
        <div className="field">
          <label htmlFor="pb-selected">معرّف الدفعة</label>
          <input id="pb-selected" dir="ltr" value={selectedId} onChange={(e) => setSelectedId(e.target.value)} />
        </div>
        <div className="actions">
          <button type="button" className="btn secondary" disabled={busy || !selectedId} onClick={() => void actionButton(async () => {
            const res = await integrationApi.validate(selectedId);
            return `التحقق: ${JSON.stringify(res)}`;
          })}>تحقق</button>
          <button type="button" className="btn secondary" disabled={busy || !selectedId} onClick={() => void actionButton(async () => {
            const res = await integrationApi.dryRun(selectedId);
            return `Dry-Run: ${JSON.stringify(res)}`;
          })}>Dry-Run</button>
          <button type="button" className="btn secondary" disabled={busy || !selectedId} onClick={() => void actionButton(async () => {
            await integrationApi.approve(selectedId);
            return 'تم اعتماد الدفعة من معتمد مستقل';
          })}>اعتماد الدفعة</button>
          <button type="button" className="btn primary" disabled={busy || !selectedId} onClick={() => void actionButton(async () => {
            const res = await integrationApi.commit(selectedId);
            return `التزام: ${JSON.stringify(res)}`;
          })}>التزام الدفعة</button>
          <button type="button" className="btn danger" disabled={busy || !selectedId} onClick={() => void actionButton(async () => {
            await integrationApi.rollback(selectedId);
            return 'تم التراجع عن الدفعة غير الملتزَمة';
          })}>تراجع</button>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => void actionButton(async () => {
            const res = await integrationApi.publishOutbox({ limit: 50 });
            return `نشر Outbox: ${JSON.stringify(res)}`;
          })}>نشر Outbox</button>
        </div>

        <form onSubmit={(e) => void run(e, async () => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(rowsJson) as unknown;
          } catch {
            throw new Error('JSON غير صالح في حقل الصفوف');
          }
          if (!Array.isArray(parsed)) throw new Error('الصفوف يجب أن تكون مصفوفة JSON');
          const res = await integrationApi.stageRows(selectedId, { rows: parsed });
          return `تمت إعادة الصفوف: ${JSON.stringify(res)}`;
        })} style={{ marginTop: 16 }}>
          <div className="field">
            <label htmlFor="pb-rows">صفوف JSON للتحميل (مصفوفة كائنات بمفاتيح القالب)</label>
            <textarea id="pb-rows" dir="ltr" rows={5} required value={rowsJson} onChange={(e) => setRowsJson(e.target.value)} />
          </div>
          <button type="submit" className="btn primary" disabled={busy || !selectedId}>تحميل الصفوف</button>
        </form>

        {rows === null ? (
          <p style={{ color: 'var(--muted)' }}>اختر دفعة من الجدول أعلاه لعرض صفوفها ومراجعتها.</p>
        ) : rows.length === 0 ? (
          <EmptyState title="لا صفوف في هذه الدفعة بعد" />
        ) : (
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="data">
              <thead><tr><th>صف</th><th>المفتاح</th><th>التحقق</th><th>الإجراء المخطط</th><th>المراجعة</th><th>قرار المراجعة</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={String(r['id'])}>
                    <td>{String(r['row_number'] ?? '—')}</td>
                    <td dir="ltr">{String(r['source_key'] ?? '—')}</td>
                    <td><span className="badge">{String(r['validation_status'] ?? '—')}</span></td>
                    <td>{String(r['planned_action'] ?? '—')}</td>
                    <td><span className="badge">{String(r['review_status'] ?? '—')}</span></td>
                    <td>
                      <div className="actions">
                        <button type="button" className="btn secondary" disabled={busy} onClick={() => void actionButton(async () => {
                          await integrationApi.reviewRow(selectedId, String(r['id']), { decision: 'APPROVED' });
                          return 'تمت الموافقة على الصف';
                        })}>موافقة</button>
                        <button type="button" className="btn secondary" disabled={busy} onClick={() => void actionButton(async () => {
                          await integrationApi.reviewRow(selectedId, String(r['id']), { decision: 'REJECTED' });
                          return 'تم رفض الصف';
                        })}>رفض</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
