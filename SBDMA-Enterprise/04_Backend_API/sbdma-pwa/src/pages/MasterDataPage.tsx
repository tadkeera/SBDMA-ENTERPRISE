import { FormEvent, useEffect, useState } from 'react';
import { masterDataApi } from '../api/client';
import { EmptyState, ErrorState, errorMessage, LoadingState } from '../components/States';
import { formatDate } from '../lib/format';

type Row = Record<string, unknown>;

function DataTable({ title, rows, columns }: { title: string; rows: Row[] | null; columns: Array<{ key: string; label: string }> }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {rows === null ? (
        <LoadingState />
      ) : rows.length === 0 ? (
        <EmptyState title="لا توجد بيانات" />
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr>{columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td key={c.key}>{c.key.includes('date') || c.key.includes('expiry') ? formatDate(r[c.key] as string | null) : String(r[c.key] ?? '—')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function MasterDataPage() {
  const [orgs, setOrgs] = useState<Row[] | null>(null);
  const [facilities, setFacilities] = useState<Row[] | null>(null);
  const [importers, setImporters] = useState<Row[] | null>(null);
  const [products, setProducts] = useState<Row[] | null>(null);
  const [registrations, setRegistrations] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [tradeName, setTradeName] = useState('');
  const [regProductId, setRegProductId] = useState('');
  const [siamedRegNo, setSiamedRegNo] = useState('');
  const [patchId, setPatchId] = useState('');
  const [patchStatus, setPatchStatus] = useState('VALIDATED');

  async function loadAll() {
    setLoadError(null);
    try {
      const [o, f, i, p, r] = await Promise.all([
        masterDataApi.organizations(),
        masterDataApi.facilities(),
        masterDataApi.importers(),
        masterDataApi.products(),
        masterDataApi.registrations(),
      ]);
      setOrgs(o as Row[]);
      setFacilities(f as Row[]);
      setImporters(i as Row[]);
      setProducts(p as Row[]);
      setRegistrations(r as Row[]);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function run(event: FormEvent, action: () => Promise<string>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      setNotice(await action());
      await loadAll();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (loadError) {
    return (<><h1>البيانات المرجعية</h1><ErrorState message={loadError} onRetry={() => void loadAll()} /></>);
  }

  return (
    <>
      <h1>البيانات المرجعية والتسجيلات</h1>
      {notice ? <p role="status"><span className="badge ok">{notice}</span></p> : null}
      {error ? <p role="alert"><span className="badge err">{error}</span></p> : null}

      <DataTable title="المنظمات" rows={orgs} columns={[
        { key: 'organization_code', label: 'الرمز' },
        { key: 'name_ar', label: 'الاسم' },
        { key: 'organization_type', label: 'النوع' },
      ]} />
      <DataTable title="المنشآت" rows={facilities} columns={[
        { key: 'facility_code', label: 'الرمز' },
        { key: 'name_ar', label: 'الاسم' },
        { key: 'facility_type', label: 'النوع' },
      ]} />
      <DataTable title="المستوردون" rows={importers} columns={[
        { key: 'regulatory_uid', label: 'الرقم الرقابي' },
        { key: 'name_ar', label: 'الاسم' },
        { key: 'local_license_no', label: 'رقم الترخيص' },
      ]} />
      <DataTable title="المنتجات" rows={products} columns={[
        { key: 'trade_name', label: 'الاسم التجاري' },
        { key: 'generic_display_name', label: 'الاسم العلمي' },
      ]} />
      <DataTable title="التسجيلات" rows={registrations} columns={[
        { key: 'siamed_reg_no', label: 'رقم سياميد' },
        { key: 'trade_name', label: 'الاسم التجاري' },
        { key: 'local_regulatory_status', label: 'الحالة المحلية' },
        { key: 'expiry_date', label: 'الانتهاء' },
      ]} />

      <section className="card">
        <h2>منتج مسودة جديد</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await masterDataApi.createProduct({ tradeName });
          return `تم إنشاء المنتج: ${String((res as { productId?: unknown }).productId ?? '')}`;
        })}>
          <div className="field"><label htmlFor="md-trade">الاسم التجاري</label><input id="md-trade" required value={tradeName} onChange={(e) => setTradeName(e.target.value)} /></div>
          <button type="submit" className="btn primary" disabled={busy}>إنشاء مسودة منتج</button>
        </form>
      </section>

      <section className="card">
        <h2>تسجيل جديد</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await masterDataApi.createRegistration({ productId: regProductId, siamedRegNo });
          return `تم إنشاء التسجيل: ${String((res as { registrationId?: unknown }).registrationId ?? '')}`;
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="md-prod">معرّف المنتج</label><input id="md-prod" dir="ltr" required value={regProductId} onChange={(e) => setRegProductId(e.target.value)} /></div>
            <div className="field"><label htmlFor="md-regno">رقم التسجيل</label><input id="md-regno" dir="ltr" required value={siamedRegNo} onChange={(e) => setSiamedRegNo(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>إنشاء التسجيل</button>
        </form>
      </section>

      <section className="card">
        <h2>تحديث حالة تسجيل محلي</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await masterDataApi.updateRegistration(patchId, { localRegulatoryStatus: patchStatus });
          return `تم التحديث: ${String((res as { localRegulatoryStatus?: unknown }).localRegulatoryStatus ?? '')}`;
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="md-patch-id">معرّف التسجيل</label><input id="md-patch-id" dir="ltr" required value={patchId} onChange={(e) => setPatchId(e.target.value)} /></div>
            <div className="field">
              <label htmlFor="md-patch-status">الحالة المحلية</label>
              <select id="md-patch-status" value={patchStatus} onChange={(e) => setPatchStatus(e.target.value)}>
                <option value="UNREVIEWED">غير مراجع</option>
                <option value="VALIDATED">معتمد</option>
                <option value="RESTRICTED">مقيد</option>
                <option value="SUSPENDED">موقوف</option>
                <option value="CANCELLED">ملغى</option>
              </select>
            </div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>تحديث الحالة</button>
          <p>السجلات المرآة من SIAMED محمية من التعديل المباشر وستُرفض هنا بـ409.</p>
        </form>
      </section>
    </>
  );
}
