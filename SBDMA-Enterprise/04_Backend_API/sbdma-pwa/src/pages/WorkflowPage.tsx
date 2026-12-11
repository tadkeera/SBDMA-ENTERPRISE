import { FormEvent, useEffect, useState } from 'react';
import { newIdempotencyKey, workflowApi } from '../api/client';
import { EmptyState, ErrorState, errorMessage, LoadingState } from '../components/States';
import { formatDateTime } from '../lib/format';

type Row = Record<string, unknown>;

export function WorkflowPage() {
  const [tasks, setTasks] = useState<Row[] | null>(null);
  const [approvals, setApprovals] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [approvalId, setApprovalId] = useState('');
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED' | 'RETURNED'>('APPROVED');
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoadError(null);
    try {
      const [t, a] = await Promise.all([workflowApi.tasks(), workflowApi.approvals()]);
      setTasks(t as Row[]);
      setApprovals(a as Row[]);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function onDecide(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await workflowApi.decide(approvalId, { decision, reason }, newIdempotencyKey('decide'));
      setNotice(`تم تسجيل القرار: ${String((res as { decisionId?: unknown }).decisionId ?? '')}`);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return (<><h1>سير العمل</h1><ErrorState message={loadError} onRetry={() => void load()} /></>);
  if (tasks === null || approvals === null) return (<><h1>سير العمل</h1><LoadingState /></>);

  return (
    <>
      <h1>سير العمل</h1>
      {notice ? <p role="status"><span className="badge ok">{notice}</span></p> : null}
      {error ? <p role="alert"><span className="badge err">{error}</span></p> : null}

      <section className="card">
        <h2>مهامي</h2>
        {tasks.length === 0 ? (
          <EmptyState title="لا توجد مهام مسندة إليك حالياً" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>الرقم</th><th>العنوان</th><th>الحالة</th><th>الاستحقاق</th></tr></thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={String(t['id'])}>
                    <td dir="ltr">{String(t['task_no'] ?? '—')}</td>
                    <td>{String(t['title'] ?? '—')}</td>
                    <td><span className="badge">{String(t['status'] ?? '—')}</span></td>
                    <td>{formatDateTime(t['due_at'] as string | null)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>اعتمادات واردة</h2>
        {approvals.length === 0 ? (
          <EmptyState title="لا توجد اعتمادات واردة" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>المرحلة</th><th>الكيان</th><th>القرار</th><th>الإنشاء</th></tr></thead>
              <tbody>
                {approvals.map((a) => (
                  <tr key={String(a['id'])}>
                    <td>{String(a['approval_stage'] ?? '—')}</td>
                    <td dir="ltr">{String(a['entity_schema'] ?? '')}.{String(a['entity_table'] ?? '')}</td>
                    <td><span className="badge">{String(a['decision'] ?? '—')}</span></td>
                    <td>{formatDateTime(a['created_at'] as string | null)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>قرار اعتماد جديد</h2>
        <form onSubmit={onDecide}>
          <div className="form-grid">
            <div className="field"><label htmlFor="wf-id">معرّف الاعتماد</label><input id="wf-id" dir="ltr" required value={approvalId} onChange={(e) => setApprovalId(e.target.value)} /></div>
            <div className="field">
              <label htmlFor="wf-decision">القرار</label>
              <select id="wf-decision" value={decision} onChange={(e) => setDecision(e.target.value as typeof decision)}>
                <option value="APPROVED">موافقة</option>
                <option value="REJECTED">رفض</option>
                <option value="RETURNED">إعادة للمراجعة</option>
              </select>
            </div>
            <div className="field"><label htmlFor="wf-reason">سبب القرار</label><input id="wf-reason" required value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>تسجيل القرار</button>
        </form>
      </section>
    </>
  );
}
