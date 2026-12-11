import { FormEvent, useEffect, useState } from 'react';
import { inspectionApi } from '../api/client';
import { EmptyState, ErrorState, errorMessage, LoadingState } from '../components/States';
import { formatDate } from '../lib/format';

type Row = Record<string, unknown>;

export function InspectionPage() {
  const [items, setItems] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [inspectionNo, setInspectionNo] = useState('');
  const [facilityId, setFacilityId] = useState('');
  const [importerId, setImporterId] = useState('');
  const [inspectionType, setInspectionType] = useState('ROUTINE');
  const [selectedId, setSelectedId] = useState('');
  const [severity, setSeverity] = useState('HIGH');
  const [description, setDescription] = useState('');
  const [staffId, setStaffId] = useState('');

  async function load() {
    setLoadError(null);
    try {
      setItems((await inspectionApi.list()) as Row[]);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function run(event: FormEvent, action: () => Promise<string>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      setNotice(await action());
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>التفتيش</h1>
      {notice ? <p role="status"><span className="badge ok">{notice}</span></p> : null}
      {error ? <p role="alert"><span className="badge err">{error}</span></p> : null}

      <section className="card">
        <h2>إنشاء تفتيش</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await inspectionApi.create({
            inspectionNo,
            facilityId,
            importerId: importerId || undefined,
            inspectionType,
          });
          const id = String((res as { inspectionId?: unknown }).inspectionId ?? '');
          setSelectedId(id);
          return `تم إنشاء التفتيش: ${id}`;
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="in-no">رقم التفتيش</label><input id="in-no" dir="ltr" required value={inspectionNo} onChange={(e) => setInspectionNo(e.target.value)} /></div>
            <div className="field"><label htmlFor="in-fac">معرّف المنشأة</label><input id="in-fac" dir="ltr" required value={facilityId} onChange={(e) => setFacilityId(e.target.value)} /></div>
            <div className="field"><label htmlFor="in-imp">معرّف المستورد (اختياري)</label><input id="in-imp" dir="ltr" value={importerId} onChange={(e) => setImporterId(e.target.value)} /></div>
            <div className="field"><label htmlFor="in-type">نوع التفتيش</label><input id="in-type" required value={inspectionType} onChange={(e) => setInspectionType(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>إنشاء التفتيش</button>
        </form>
      </section>

      <section className="card">
        <h2>التفتيشات</h2>
        {loadError ? (
          <ErrorState message={loadError} onRetry={() => void load()} />
        ) : items === null ? (
          <LoadingState />
        ) : items.length === 0 ? (
          <EmptyState title="لا توجد تفتيشات" hint="أنشئ تفتيشاً جديداً من النموذج أعلاه." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>الرقم</th><th>النوع</th><th>الحالة</th><th>المخطط له</th><th>إجراء</th></tr></thead>
              <tbody>
                {items.map((r) => (
                  <tr key={String(r['id'])}>
                    <td dir="ltr">{String(r['inspection_no'] ?? '—')}</td>
                    <td>{String(r['inspection_type'] ?? '—')}</td>
                    <td><span className="badge">{String(r['status'] ?? '—')}</span></td>
                    <td>{formatDate(r['planned_at'] as string | null)}</td>
                    <td>
                      <button type="button" className="btn secondary" onClick={() => setSelectedId(String(r['id']))}>
                        اختيار
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="field" style={{ marginTop: 12 }}>
          <label htmlFor="in-selected">التفتيش المحدد</label>
          <input id="in-selected" dir="ltr" value={selectedId} onChange={(e) => setSelectedId(e.target.value)} />
        </div>
        <div className="actions">
          <button type="button" className="btn secondary" disabled={busy || !selectedId} onClick={() => void run({ preventDefault: () => undefined } as never, async () => {
            await inspectionApi.start(selectedId);
            return 'تم بدء التفتيش';
          })}>بدء</button>
          <button type="button" className="btn primary" disabled={busy || !selectedId} onClick={() => void run({ preventDefault: () => undefined } as never, async () => {
            const res = await inspectionApi.complete(selectedId);
            return `اكتمل التفتيش: ${String((res as { status?: unknown }).status ?? '')}`;
          })}>إكمال التفتيش</button>
        </div>
      </section>

      <section className="card">
        <h2>إضافة عضو فريق</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await inspectionApi.team(selectedId, { staffId });
          return `نتيجة الإسناد: ${String((res as { assigned?: unknown }).assigned ?? '')}`;
        })}>
          <div className="field"><label htmlFor="tm-staff">معرّف الموظف</label><input id="tm-staff" dir="ltr" required value={staffId} onChange={(e) => setStaffId(e.target.value)} /></div>
          <button type="submit" className="btn secondary" disabled={busy}>إضافة للفريق</button>
        </form>
      </section>

      <section className="card">
        <h2>تسجيل مخالفة</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await inspectionApi.violation(selectedId, { severity, description });
          return `تم تسجيل المخالفة: ${String((res as { violationId?: unknown }).violationId ?? '')}`;
        })}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="vi-sev">الخطورة</label>
              <select id="vi-sev" value={severity} onChange={(e) => setSeverity(e.target.value)}>
                <option value="LOW">منخفضة</option>
                <option value="MEDIUM">متوسطة</option>
                <option value="HIGH">عالية</option>
                <option value="CRITICAL">حرجة</option>
              </select>
            </div>
            <div className="field"><label htmlFor="vi-desc">وصف المخالفة</label><input id="vi-desc" required value={description} onChange={(e) => setDescription(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>تسجيل المخالفة</button>
        </form>
      </section>
    </>
  );
}
