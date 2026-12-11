import { FormEvent, useEffect, useState } from 'react';
import { complaintsApi } from '../api/client';
import { EmptyState, ErrorState, errorMessage, LoadingState } from '../components/States';
import { formatDateTime } from '../lib/format';

type Row = Record<string, unknown>;

export function ComplaintsPage() {
  const [cases, setCases] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [complaintNo, setComplaintNo] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('NORMAL');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoadError(null);
    try {
      setCases((await complaintsApi.list()) as Row[]);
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
      const res = await complaintsApi.create({ complaintNo, subject, description, priority });
      setNotice(`تم إنشاء الشكوى: ${String((res as { caseId?: unknown }).caseId ?? '')}`);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>الشكاوى والبلاغات</h1>
      {notice ? <p role="status"><span className="badge ok">{notice}</span></p> : null}
      {error ? <p role="alert"><span className="badge err">{error}</span></p> : null}
      <section className="card">
        <h2>الحالات</h2>
        {loadError ? (
          <ErrorState message={loadError} onRetry={() => void load()} />
        ) : cases === null ? (
          <LoadingState />
        ) : cases.length === 0 ? (
          <EmptyState title="لا توجد شكاوى" hint="أنشئ شكوى جديدة من النموذج أدناه." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>الرقم</th><th>الموضوع</th><th>الأولوية</th><th>الحالة</th><th>الاستلام</th></tr></thead>
              <tbody>
                {cases.map((c) => (
                  <tr key={String(c['id'])}>
                    <td dir="ltr">{String(c['complaint_no'] ?? '—')}</td>
                    <td>{String(c['subject'] ?? '—')}</td>
                    <td><span className="badge warn">{String(c['priority'] ?? '—')}</span></td>
                    <td><span className="badge">{String(c['status'] ?? '—')}</span></td>
                    <td>{formatDateTime(c['received_at'] as string | null)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="card">
        <h2>شكوى جديدة</h2>
        <form onSubmit={onCreate}>
          <div className="form-grid">
            <div className="field"><label htmlFor="cp-no">رقم الشكوى</label><input id="cp-no" dir="ltr" required value={complaintNo} onChange={(e) => setComplaintNo(e.target.value)} /></div>
            <div className="field"><label htmlFor="cp-subject">الموضوع</label><input id="cp-subject" required value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
            <div className="field">
              <label htmlFor="cp-priority">الأولوية</label>
              <select id="cp-priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option value="LOW">منخفضة</option>
                <option value="NORMAL">عادية</option>
                <option value="HIGH">عالية</option>
                <option value="URGENT">عاجلة</option>
              </select>
            </div>
          </div>
          <div className="field"><label htmlFor="cp-desc">الوصف</label><textarea id="cp-desc" required rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
          <button type="submit" className="btn primary" disabled={busy}>إنشاء الشكوى</button>
        </form>
      </section>
    </>
  );
}
