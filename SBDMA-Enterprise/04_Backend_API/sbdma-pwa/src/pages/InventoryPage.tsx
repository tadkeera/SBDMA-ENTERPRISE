import { FormEvent, useEffect, useState } from 'react';
import { inventoryApi, newIdempotencyKey } from '../api/client';
import { EmptyState, ErrorState, errorMessage, LoadingState } from '../components/States';
import { formatDateTime, formatQuantity } from '../lib/format';

interface AccountRow {
  lot_id?: string;
  location_id?: string;
  quantity_on_hand?: string;
  quantity_held?: string;
  quantity_reserved?: string;
  updated_at?: string;
}

export function InventoryPage() {
  const [accounts, setAccounts] = useState<AccountRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lotFilter, setLotFilter] = useState('');
  const [locFilter, setLocFilter] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [lotId, setLotId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [sourceType, setSourceType] = useState('shipment');
  const [sourceId, setSourceId] = useState('');
  const [holdNo, setHoldNo] = useState('');
  const [releaseHoldId, setReleaseHoldId] = useState('');
  const [releaseQty, setReleaseQty] = useState('');

  async function loadAccounts(lot?: string, loc?: string) {
    setLoadError(null);
    try {
      const res = await inventoryApi.accounts({ lot_id: lot || undefined, location_id: loc || undefined });
      setAccounts(res.data as AccountRow[]);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  useEffect(() => {
    void loadAccounts();
  }, []);

  async function submit(event: FormEvent, action: () => Promise<string>) {
    event.preventDefault();
    setFormError(null);
    setNotice(null);
    setBusy(true);
    try {
      const message = await action();
      setNotice(message);
      await loadAccounts(lotFilter || undefined, locFilter || undefined);
    } catch (e) {
      setFormError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>المخزون</h1>
      {notice ? <p role="status"><span className="badge ok">{notice}</span></p> : null}
      {formError ? (
        <div role="alert"><span className="badge err">{formError}</span></div>
      ) : null}

      <section className="card">
        <h2>أرصدة المخزون</h2>
        <form
          className="form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            void loadAccounts(lotFilter || undefined, locFilter || undefined);
          }}
        >
          <div className="field">
            <label htmlFor="acc-lot">معرّف التشغيلة</label>
            <input id="acc-lot" dir="ltr" value={lotFilter} onChange={(e) => setLotFilter(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="acc-loc">معرّف الموقع</label>
            <input id="acc-loc" dir="ltr" value={locFilter} onChange={(e) => setLocFilter(e.target.value)} />
          </div>
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="btn primary">عرض الأرصدة</button>
          </div>
        </form>
        {loadError ? (
          <ErrorState message={loadError} onRetry={() => void loadAccounts()} />
        ) : accounts === null ? (
          <LoadingState />
        ) : accounts.length === 0 ? (
          <EmptyState title="لا توجد أرصدة مطابقة" hint="جرّب تغيير مرشحات البحث أو استلم تشغيلة جديدة أولاً." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th>التشغيلة</th><th>الموقع</th><th>المتوفر</th><th>محجوز تحريز</th><th>محجوز نقل</th><th>آخر تحديث</th></tr>
              </thead>
              <tbody>
                {accounts.map((r, i) => (
                  <tr key={i}>
                    <td dir="ltr">{r.lot_id ?? '—'}</td>
                    <td dir="ltr">{r.location_id ?? '—'}</td>
                    <td>{formatQuantity(r.quantity_on_hand)}</td>
                    <td>{formatQuantity(r.quantity_held)}</td>
                    <td>{formatQuantity(r.quantity_reserved)}</td>
                    <td>{formatDateTime(r.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>استلام مخزون</h2>
        <form onSubmit={(e) => void submit(e, async () => {
          const res = await inventoryApi.receive(
            { lotId, locationId, quantity, reason, sourceReference: { type: sourceType, id: sourceId } },
            newIdempotencyKey('receive'),
          );
          return `تم الاستلام: ${String((res as { transactionId?: unknown }).transactionId ?? '')}`;
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="rc-lot">معرّف التشغيلة</label><input id="rc-lot" dir="ltr" required value={lotId} onChange={(e) => setLotId(e.target.value)} /></div>
            <div className="field"><label htmlFor="rc-loc">معرّف الموقع</label><input id="rc-loc" dir="ltr" required value={locationId} onChange={(e) => setLocationId(e.target.value)} /></div>
            <div className="field"><label htmlFor="rc-qty">الكمية</label><input id="rc-qty" dir="ltr" required inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></div>
            <div className="field"><label htmlFor="rc-src-type">نوع المرجع</label><input id="rc-src-type" dir="ltr" required value={sourceType} onChange={(e) => setSourceType(e.target.value)} /></div>
            <div className="field"><label htmlFor="rc-src-id">معرّف المرجع</label><input id="rc-src-id" dir="ltr" required value={sourceId} onChange={(e) => setSourceId(e.target.value)} /></div>
            <div className="field"><label htmlFor="rc-reason">السبب</label><input id="rc-reason" required value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>تنفيذ الاستلام</button>
        </form>
      </section>

      <section className="card">
        <h2>تحريز تشغيلة</h2>
        <form onSubmit={(e) => void submit(e, async () => {
          const res = await inventoryApi.placeHold(
            { lotId, locationId, quantity, holdNo, reason, sourceReference: { type: sourceType, id: sourceId } },
            newIdempotencyKey('hold'),
          );
          return `تم التحريز: ${String((res as { holdId?: unknown }).holdId ?? '')}`;
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="hd-no">رقم التحريز</label><input id="hd-no" dir="ltr" required value={holdNo} onChange={(e) => setHoldNo(e.target.value)} /></div>
          </div>
          <p>يُستخدم معرّف التشغيلة والموقع والكمية والسبب من نموذج الاستلام أعلاه.</p>
          <button type="submit" className="btn primary" disabled={busy}>تنفيذ التحريز</button>
        </form>
      </section>

      <section className="card">
        <h2>تحرير جزئي من تحريز</h2>
        <form onSubmit={(e) => void submit(e, async () => {
          const res = await inventoryApi.partialRelease(
            releaseHoldId,
            { quantity: releaseQty, reason },
            newIdempotencyKey('release'),
          );
          return `تم التحرير: ${String((res as { transactionId?: unknown }).transactionId ?? '')}`;
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="rl-hold">معرّف التحريز</label><input id="rl-hold" dir="ltr" required value={releaseHoldId} onChange={(e) => setReleaseHoldId(e.target.value)} /></div>
            <div className="field"><label htmlFor="rl-qty">كمية التحرير</label><input id="rl-qty" dir="ltr" required inputMode="decimal" value={releaseQty} onChange={(e) => setReleaseQty(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>تنفيذ التحرير الجزئي</button>
        </form>
      </section>
    </>
  );
}
