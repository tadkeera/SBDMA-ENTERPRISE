import { FormEvent, useState } from 'react';
import { laboratoryApi, newIdempotencyKey } from '../api/client';
import { errorMessage } from '../components/States';

export function LaboratoryPage() {
  const [testOrderId, setTestOrderId] = useState('');
  const [testId, setTestId] = useState('');
  const [resultValue, setResultValue] = useState('');
  const [resultUnit, setResultUnit] = useState('');
  const [resultId, setResultId] = useState('');
  const [outcome, setOutcome] = useState<'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'NOT_APPLICABLE'>('PASS');
  const [note, setNote] = useState('');
  const [holdId, setHoldId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(event: FormEvent, action: () => Promise<string>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      setNotice(await action());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>المختبر</h1>
      {notice ? <p role="status"><span className="badge ok">{notice}</span></p> : null}
      {error ? <p role="alert"><span className="badge err">{error}</span></p> : null}

      <section className="card">
        <h2>إدخال نتيجة فحص (كمحلل)</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await laboratoryApi.createResult({ testOrderId, testId, resultValue: resultValue || undefined, resultUnit: resultUnit || undefined });
          const id = String((res as { resultId?: unknown }).resultId ?? '');
          setResultId(id);
          return `تم إدخال النتيجة: ${id}`;
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="lb-order">معرّف طلب الفحص</label><input id="lb-order" dir="ltr" required value={testOrderId} onChange={(e) => setTestOrderId(e.target.value)} /></div>
            <div className="field"><label htmlFor="lb-test">معرّف الاختبار</label><input id="lb-test" dir="ltr" required value={testId} onChange={(e) => setTestId(e.target.value)} /></div>
            <div className="field"><label htmlFor="lb-value">قيمة النتيجة</label><input id="lb-value" dir="ltr" value={resultValue} onChange={(e) => setResultValue(e.target.value)} /></div>
            <div className="field"><label htmlFor="lb-unit">الوحدة</label><input id="lb-unit" dir="ltr" value={resultUnit} onChange={(e) => setResultUnit(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>حفظ النتيجة</button>
        </form>
      </section>

      <section className="card">
        <h2>مراجعة مستقلة</h2>
        <form onSubmit={(e) => void run(e, async () => {
          await laboratoryApi.review(resultId, {});
          return 'تمت المراجعة المستقلة بنجاح';
        })}>
          <div className="field">
            <label htmlFor="rv-result">معرّف النتيجة</label>
            <input id="rv-result" dir="ltr" required value={resultId} onChange={(e) => setResultId(e.target.value)} />
          </div>
          <button type="submit" className="btn primary" disabled={busy}>تسجيل المراجعة</button>
        </form>
      </section>

      <section className="card">
        <h2>اعتماد النتيجة</h2>
        <form onSubmit={(e) => void run(e, async () => {
          await laboratoryApi.approve(resultId, { outcome, decisionNote: note }, newIdempotencyKey('lab-approve'));
          return 'تم اعتماد النتيجة وقفلها';
        })}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="ap-outcome">النتيجة النهائية</label>
              <select id="ap-outcome" value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}>
                <option value="PASS">ناجح PASS</option>
                <option value="FAIL">فاشل FAIL</option>
                <option value="INCONCLUSIVE">غير حاسم</option>
                <option value="NOT_APPLICABLE">غير منطبق</option>
              </select>
            </div>
            <div className="field"><label htmlFor="ap-note">ملاحظة القرار</label><input id="ap-note" required value={note} onChange={(e) => setNote(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>اعتماد النتيجة</button>
        </form>
      </section>

      <section className="card">
        <h2>قرار إطلاق تحريز بعد نتيجة ناجحة</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await laboratoryApi.disposition(
            resultId,
            { holdId, quantity, reason },
            newIdempotencyKey('lab-disposition'),
          );
          return `تم تطبيق القرار: ${String((res as { transactionId?: unknown }).transactionId ?? '')}`;
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="ds-hold">معرّف التحريز</label><input id="ds-hold" dir="ltr" required value={holdId} onChange={(e) => setHoldId(e.target.value)} /></div>
            <div className="field"><label htmlFor="ds-qty">كمية الإطلاق</label><input id="ds-qty" dir="ltr" required inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></div>
            <div className="field"><label htmlFor="ds-reason">سبب الإطلاق</label><input id="ds-reason" required value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>تطبيق قرار الإطلاق</button>
        </form>
      </section>
    </>
  );
}
