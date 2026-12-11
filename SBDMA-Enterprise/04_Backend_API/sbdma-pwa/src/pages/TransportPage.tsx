import { FormEvent, useState } from 'react';
import { newIdempotencyKey, transportApi } from '../api/client';
import { errorMessage } from '../components/States';

export function TransportPage() {
  const [permitId, setPermitId] = useState('');
  const [decisionReason, setDecisionReason] = useState('');
  const [manifestNo, setManifestNo] = useState('');
  const [lineId, setLineId] = useState('');
  const [lineQty, setLineQty] = useState('');
  const [manifestId, setManifestId] = useState('');
  const [dispatchRef, setDispatchRef] = useState('');
  const [destLoc, setDestLoc] = useState('');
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
      <h1>النقل والتصاريح</h1>
      {notice ? <p role="status"><span className="badge ok">{notice}</span></p> : null}
      {error ? <p role="alert"><span className="badge err">{error}</span></p> : null}

      <section className="card">
        <h2>اعتماد تصريح وحجز كل الأسطر (ذري)</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await transportApi.approveAndReserve(
            permitId,
            { decisionReason },
            newIdempotencyKey('approve-reserve'),
          );
          return `اكتمل الاعتماد والحجز: ${JSON.stringify(res)}`;
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="ap-permit">معرّف التصريح</label><input id="ap-permit" dir="ltr" required value={permitId} onChange={(e) => setPermitId(e.target.value)} /></div>
            <div className="field"><label htmlFor="ap-reason">سبب الاعتماد</label><input id="ap-reason" required value={decisionReason} onChange={(e) => setDecisionReason(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>اعتماد وحجز</button>
        </form>
      </section>

      <section className="card">
        <h2>إنشاء بيان نقل</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await transportApi.createManifest(
            permitId,
            { manifestNo, lines: [{ permitLineId: lineId, quantity: lineQty }] },
            newIdempotencyKey('manifest'),
          );
          const id = String((res as { manifestId?: unknown }).manifestId ?? '');
          setManifestId(id);
          return `تم إنشاء البيان: ${id}`;
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="mn-no">رقم البيان</label><input id="mn-no" dir="ltr" required value={manifestNo} onChange={(e) => setManifestNo(e.target.value)} /></div>
            <div className="field"><label htmlFor="mn-line">معرّف سطر التصريح</label><input id="mn-line" dir="ltr" required value={lineId} onChange={(e) => setLineId(e.target.value)} /></div>
            <div className="field"><label htmlFor="mn-qty">الكمية</label><input id="mn-qty" dir="ltr" required inputMode="decimal" value={lineQty} onChange={(e) => setLineQty(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>إنشاء البيان</button>
        </form>
      </section>

      <section className="card">
        <h2>إرسال بيان</h2>
        <form onSubmit={(e) => void run(e, async () => {
          await transportApi.dispatch(
            manifestId,
            { dispatchReference: dispatchRef, dispatchedAt: new Date().toISOString() },
            newIdempotencyKey('dispatch'),
          );
          return 'تم إرسال البيان بنجاح';
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="dp-manifest">معرّف البيان</label><input id="dp-manifest" dir="ltr" required value={manifestId} onChange={(e) => setManifestId(e.target.value)} /></div>
            <div className="field"><label htmlFor="dp-ref">مرجع الإرسال</label><input id="dp-ref" dir="ltr" required value={dispatchRef} onChange={(e) => setDispatchRef(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>تنفيذ الإرسال</button>
        </form>
      </section>

      <section className="card">
        <h2>استلام نقل</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await transportApi.receipt(
            {
              permitId,
              destinationLocationId: destLoc,
              lines: [{ permitLineId: lineId, receivedQuantity: lineQty, conditionStatus: 'ACCEPTED' }],
            },
            newIdempotencyKey('treceipt'),
          );
          return `تم تسجيل الاستلام: ${String((res as { receiptId?: unknown }).receiptId ?? '')}`;
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="tr-dest">معرّف موقع الوجهة</label><input id="tr-dest" dir="ltr" required value={destLoc} onChange={(e) => setDestLoc(e.target.value)} /></div>
          </div>
          <p>يُستخدم معرّف التصريح وسطر التصريح والكمية من النماذج أعلاه مع حالة قبول كاملة.</p>
          <button type="submit" className="btn primary" disabled={busy}>تسجيل الاستلام</button>
        </form>
      </section>

      <section className="card">
        <h2>إلغاء حجز سطر</h2>
        <form onSubmit={(e) => void run(e, async () => {
          await transportApi.unreserve(
            lineId,
            { quantity: lineQty, reason: decisionReason || 'إلغاء حجز بسير العمل' },
            newIdempotencyKey('unreserve'),
          );
          return 'تم إلغاء الحجز بنجاح';
        })}>
          <button type="submit" className="btn secondary" disabled={busy}>إلغاء الحجز</button>
        </form>
      </section>
    </>
  );
}
