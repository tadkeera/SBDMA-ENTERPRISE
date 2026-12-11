import { FormEvent, useEffect, useState } from 'react';
import { documentsApi } from '../api/client';
import { EmptyState, ErrorState, errorMessage, LoadingState } from '../components/States';
import { formatDateTime } from '../lib/format';

type Row = Record<string, unknown>;

export function DocumentsPage() {
  const [items, setItems] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [documentNo, setDocumentNo] = useState('');
  const [storageKey, setStorageKey] = useState('');
  const [originalFilename, setOriginalFilename] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoadError(null);
    try {
      setItems((await documentsApi.list()) as Row[]);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await documentsApi.create({
        title,
        documentNo: documentNo || undefined,
        version: { storageKey, originalFilename },
      });
      setNotice(`تم إنشاء المستند: ${String((res as { documentId?: unknown }).documentId ?? '')}`);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>المستندات</h1>
      {notice ? <p role="status"><span className="badge ok">{notice}</span></p> : null}
      {error ? <p role="alert"><span className="badge err">{error}</span></p> : null}
      <section className="card">
        <h2>المستندات المسجلة</h2>
        {loadError ? (
          <ErrorState message={loadError} onRetry={() => void load()} />
        ) : items === null ? (
          <LoadingState />
        ) : items.length === 0 ? (
          <EmptyState title="لا توجد مستندات" hint="سجّل مستنداً جديداً من النموذج أدناه." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>الرقم</th><th>العنوان</th><th>السرية</th><th>آخر نسخة</th><th>الإنشاء</th></tr></thead>
              <tbody>
                {items.map((d) => (
                  <tr key={String(d['id'])}>
                    <td dir="ltr">{String(d['document_no'] ?? '—')}</td>
                    <td>{String(d['title'] ?? '—')}</td>
                    <td><span className="badge">{String(d['confidentiality'] ?? '—')}</span></td>
                    <td>{String(d['latest_version'] ?? '—')}</td>
                    <td>{formatDateTime(d['created_at'] as string | null)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="card">
        <h2>مستند جديد (أول نسخة)</h2>
        <form onSubmit={onCreate}>
          <div className="form-grid">
            <div className="field"><label htmlFor="dc-title">العنوان</label><input id="dc-title" required value={title} onChange={(e) => setTitle(e.target.value)} /></div>
            <div className="field"><label htmlFor="dc-no">رقم المستند (اختياري)</label><input id="dc-no" dir="ltr" value={documentNo} onChange={(e) => setDocumentNo(e.target.value)} /></div>
            <div className="field"><label htmlFor="dc-key">مفتاح التخزين</label><input id="dc-key" dir="ltr" required value={storageKey} onChange={(e) => setStorageKey(e.target.value)} /></div>
            <div className="field"><label htmlFor="dc-file">اسم الملف الأصلي</label><input id="dc-file" dir="ltr" required value={originalFilename} onChange={(e) => setOriginalFilename(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>حفظ المستند</button>
        </form>
      </section>
    </>
  );
}
