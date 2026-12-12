import { FormEvent, useEffect, useState } from 'react';
import { inventoryApi, newIdempotencyKey } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { EmptyState, ErrorState, errorMessage, LoadingState } from '../components/States';
import { formatDateTime, formatQuantity } from '../lib/format';
import { hasPermission } from '../lib/permissions';

type Row = Record<string, unknown>;
type Tab = 'balances' | 'movements' | 'holds' | 'counts';

function statusBadge(status: string): string {
  if (['ACTIVE', 'ISSUED', 'CLOSED', 'REVIEWED', 'RELEASED'].includes(status)) {
    return 'badge ok';
  }
  if (['REJECTED', 'CANCELLED', 'EXPIRED'].includes(status)) {
    return 'badge err';
  }
  return 'badge warn';
}

export function InventoryPage() {
  const { actor } = useAuth();
  const can = (code: string) => hasPermission(actor, code);

  const [tab, setTab] = useState<Tab>('balances');
  const [accounts, setAccounts] = useState<Row[] | null>(null);
  const [locations, setLocations] = useState<Row[]>([]);
  const [lots, setLots] = useState<Row[]>([]);
  const [ledger, setLedger] = useState<Row[]>([]);
  const [holds, setHolds] = useState<Row[]>([]);
  const [quarantines, setQuarantines] = useState<Row[]>([]);
  const [stockCounts, setStockCounts] = useState<Row[]>([]);
  const [countDetail, setCountDetail] = useState<Row | null>(null);
  const [trace, setTrace] = useState<Row | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [lotId, setLotId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [toLocationId, setToLocationId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [opReason, setOpReason] = useState('');
  const [adjustDelta, setAdjustDelta] = useState('');

  const [holdNo, setHoldNo] = useState('');
  const [holdQty, setHoldQty] = useState('');
  const [holdReason, setHoldReason] = useState('');
  const [holdReasonCode, setHoldReasonCode] = useState('QUALITY_SUSPECT');
  const [holdLegal, setHoldLegal] = useState('');
  const [holdScope, setHoldScope] = useState('QUANTITY');
  const [holdDecisionReason, setHoldDecisionReason] = useState('قرار موثق وفق الصلاحية');
  const [holdReleaseQty, setHoldReleaseQty] = useState('');

  const [quarQty, setQuarQty] = useState('');
  const [quarReason, setQuarReason] = useState('');
  const [quarLegal, setQuarLegal] = useState('');
  const [quarReleaseQty, setQuarReleaseQty] = useState('');

  const [countNo, setCountNo] = useState('');
  const [countLocationId, setCountLocationId] = useState('');
  const [countedInputs, setCountedInputs] = useState<Record<string, string>>({});
  const [applyReason, setApplyReason] = useState('تطبيق فروقات جرد موثقة');

  async function loadAll() {
    setLoadError(null);
    try {
      const [accountRes, locationRows, lotRows, ledgerRows, holdRows, quarRows, countRows] =
        await Promise.all([
          inventoryApi.accounts({}),
          inventoryApi.listLocations(),
          inventoryApi.listLots(),
          inventoryApi.ledger(),
          inventoryApi.listHolds(),
          inventoryApi.listQuarantines(),
          inventoryApi.listStockCounts(),
        ]);
      setAccounts(accountRes.data as Row[]);
      setLocations(locationRows);
      setLots(lotRows);
      setLedger(ledgerRows);
      setHolds(holdRows);
      setQuarantines(quarRows);
      setStockCounts(countRows);
      if (!lotId && lotRows.length > 0) setLotId(String(lotRows[0]['id'] ?? ''));
      if (!locationId && locationRows.length > 0) {
        setLocationId(String(locationRows[0]['id'] ?? ''));
      }
      if (!toLocationId && locationRows.length > 1) {
        setToLocationId(String(locationRows[1]['id'] ?? ''));
      }
      if (!countLocationId && locationRows.length > 0) {
        setCountLocationId(String(locationRows[0]['id'] ?? ''));
      }
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function execute(label: string, action: () => Promise<unknown>): Promise<unknown> {
    setBusy(true);
    setFormError(null);
    setNotice(null);
    try {
      const result = await action();
      setNotice(label);
      await loadAll();
      return result;
    } catch (e) {
      setFormError(errorMessage(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function submitOp(event: FormEvent, label: string, action: () => Promise<unknown>) {
    event.preventDefault();
    await execute(label, action);
  }

  async function loadTrace() {
    if (!lotId) return;
    try {
      setTrace(await inventoryApi.lotTrace(lotId));
    } catch (e) {
      setFormError(errorMessage(e));
    }
  }

  async function loadCountDetail(stockCountId: string) {
    try {
      const detail = await inventoryApi.getStockCount(stockCountId);
      setCountDetail(detail);
      const inputs: Record<string, string> = {};
      const lines = (detail['lines'] as Row[] | undefined) ?? [];
      lines.forEach((line) => {
        inputs[String(line['id'])] =
          line['counted_quantity'] === null || line['counted_quantity'] === undefined
            ? ''
            : String(line['counted_quantity']);
      });
      setCountedInputs(inputs);
    } catch (e) {
      setFormError(errorMessage(e));
    }
  }

  const lotOptions = (value: string, onChange: (v: string) => void, id: string, label: string) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {lots.map((lot) => (
          <option key={String(lot['id'])} value={String(lot['id'])}>
            {String(lot['lot_number'] ?? lot['id'])}
            {lot['product_name'] ? ` — ${String(lot['product_name'])}` : ''}
          </option>
        ))}
      </select>
    </div>
  );

  const locationOptions = (
    value: string,
    onChange: (v: string) => void,
    id: string,
    label: string,
  ) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {locations.map((location) => (
          <option key={String(location['id'])} value={String(location['id'])}>
            {String(location['location_code'] ?? location['id'])} —{' '}
            {String(location['name_ar'] ?? '')}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <>
      <h1>المخزون</h1>
      {notice ? (
        <p role="status">
          <span className="badge ok">{notice}</span>
        </p>
      ) : null}
      {formError ? (
        <div role="alert">
          <span className="badge err">{formError}</span>
        </div>
      ) : null}

      <nav className="card" aria-label="تبويبات المخزون">
        {(
          [
            ['balances', 'الأرصدة والعمليات'],
            ['movements', 'الحركات والتتبع'],
            ['holds', 'التحريز والحجر'],
            ['counts', 'الجرد والمطابقة'],
          ] as Array<[Tab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'btn primary' : 'btn secondary'}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'balances' ? (
        <>
          <section className="card">
            <h2>أرصدة المخزون</h2>
            {loadError ? <ErrorState message={loadError} onRetry={() => void loadAll()} /> : null}
            {!loadError && accounts === null ? <LoadingState /> : null}
            {accounts && accounts.length === 0 ? (
              <EmptyState
                title="لا توجد أرصدة مطابقة"
                hint="استلم تشغيلة جديدة أولاً أو غيّر المرشحات."
              />
            ) : null}
            {accounts && accounts.length > 0 ? (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>التشغيلة / المنتج</th>
                      <th>الموقع</th>
                      <th>المتوفر</th>
                      <th>محجوز تحريز</th>
                      <th>محجوز نقل</th>
                      <th>محجور</th>
                      <th>على اليد</th>
                      <th>الانتهاء</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.map((r, i) => (
                      <tr key={`${String(r['lot_id'])}-${String(r['location_id'])}-${i}`}>
                        <td>
                          <span dir="ltr">{String(r['lot_number'] ?? r['lot_id'] ?? '')}</span>
                          {r['product_name'] ? (
                            <>
                              <br />
                              {String(r['product_name'])}
                            </>
                          ) : null}
                        </td>
                        <td>
                          <span dir="ltr">{String(r['location_code'] ?? r['location_id'] ?? '')}</span>
                          {r['location_name'] ? (
                            <>
                              <br />
                              {String(r['location_name'])}
                            </>
                          ) : null}
                        </td>
                        <td>{formatQuantity(String(r['quantity_available'] ?? '0'))}</td>
                        <td>{formatQuantity(String(r['quantity_held'] ?? '0'))}</td>
                        <td>{formatQuantity(String(r['quantity_reserved'] ?? '0'))}</td>
                        <td>{formatQuantity(String(r['quantity_quarantined'] ?? '0'))}</td>
                        <td>{formatQuantity(String(r['quantity_on_hand'] ?? '0'))}</td>
                        <td dir="ltr">{String(r['expiry_date'] ?? '—')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>

          {can('inventory.receive') ? (
            <section className="card">
              <h2>استلام مخزون</h2>
              <form
                onSubmit={(e) =>
                  void submitOp(e, 'تم الاستلام', () =>
                    inventoryApi.receive(
                      { lotId, locationId, quantity, reason: opReason, sourceReference: { type: 'shipments', id: lotId } },
                      newIdempotencyKey('receive'),
                    ),
                  )
                }
              >
                <div className="form-grid">
                  {lotOptions(lotId, setLotId, 'rc-lot', 'التشغيلة')}
                  {locationOptions(locationId, setLocationId, 'rc-loc', 'الموقع')}
                  <div className="field">
                    <label htmlFor="rc-qty">الكمية</label>
                    <input id="rc-qty" dir="ltr" required inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="rc-reason">السبب</label>
                    <input id="rc-reason" required value={opReason} onChange={(e) => setOpReason(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="btn primary" disabled={busy}>
                  تنفيذ الاستلام
                </button>
              </form>
            </section>
          ) : null}

          {can('inventory.issue') ? (
            <section className="card">
              <h2>صرف مخزون (إصدار)</h2>
              <form
                onSubmit={(e) =>
                  void submitOp(e, 'تم الصرف', () =>
                    inventoryApi.issue(
                      { lotId, locationId, quantity, reason: opReason },
                      newIdempotencyKey('issue'),
                    ),
                  )
                }
              >
                <div className="form-grid">
                  {lotOptions(lotId, setLotId, 'is-lot', 'التشغيلة')}
                  {locationOptions(locationId, setLocationId, 'is-loc', 'الموقع')}
                  <div className="field">
                    <label htmlFor="is-qty">الكمية</label>
                    <input id="is-qty" dir="ltr" required inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="is-reason">السبب</label>
                    <input id="is-reason" required value={opReason} onChange={(e) => setOpReason(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="btn primary" disabled={busy}>
                  تنفيذ الصرف
                </button>
              </form>
            </section>
          ) : null}

          {can('inventory.transfer') ? (
            <section className="card">
              <h2>تحويل بين المواقع</h2>
              <form
                onSubmit={(e) =>
                  void submitOp(e, 'تم التحويل', () =>
                    inventoryApi.transfer(
                      { lotId, fromLocationId: locationId, toLocationId, quantity, reason: opReason },
                      newIdempotencyKey('transfer'),
                    ),
                  )
                }
              >
                <div className="form-grid">
                  {lotOptions(lotId, setLotId, 'tr-lot', 'التشغيلة')}
                  {locationOptions(locationId, setLocationId, 'tr-from', 'من موقع')}
                  {locationOptions(toLocationId, setToLocationId, 'tr-to', 'إلى موقع')}
                  <div className="field">
                    <label htmlFor="tr-qty">الكمية</label>
                    <input id="tr-qty" dir="ltr" required inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="tr-reason">السبب</label>
                    <input id="tr-reason" required value={opReason} onChange={(e) => setOpReason(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="btn primary" disabled={busy}>
                  تنفيذ التحويل
                </button>
              </form>
            </section>
          ) : null}

          {can('inventory.adjust') ? (
            <section className="card">
              <h2>تسوية مخزون يدوية</h2>
              <form
                onSubmit={(e) =>
                  void submitOp(e, 'تمت التسوية', () =>
                    inventoryApi.adjust(
                      { lotId, locationId, quantityDelta: adjustDelta, reason: opReason },
                      newIdempotencyKey('adjust'),
                    ),
                  )
                }
              >
                <div className="form-grid">
                  {lotOptions(lotId, setLotId, 'ad-lot', 'التشغيلة')}
                  {locationOptions(locationId, setLocationId, 'ad-loc', 'الموقع')}
                  <div className="field">
                    <label htmlFor="ad-delta">الفرق (±)</label>
                    <input id="ad-delta" dir="ltr" required inputMode="decimal" value={adjustDelta} onChange={(e) => setAdjustDelta(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="ad-reason">السبب</label>
                    <input id="ad-reason" required value={opReason} onChange={(e) => setOpReason(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="btn primary" disabled={busy}>
                  تنفيذ التسوية
                </button>
              </form>
            </section>
          ) : null}
        </>
      ) : null}

      {tab === 'movements' ? (
        <>
          <section className="card">
            <h2>سجل حركات المخزون (Ledger)</h2>
            {ledger.length === 0 ? (
              <EmptyState title="لا توجد حركات مسجلة بعد." />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>التشغيلة</th>
                      <th>الموقع</th>
                      <th>النوع</th>
                      <th>الفرق</th>
                      <th>على اليد</th>
                      <th>تحريز</th>
                      <th>حجر</th>
                      <th>السبب</th>
                      <th>الوقت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.map((row) => (
                      <tr key={String(row['id'])}>
                        <td dir="ltr">{String(row['lot_number'] ?? row['lot_id'] ?? '')}</td>
                        <td dir="ltr">{String(row['location_code'] ?? row['location_id'] ?? '')}</td>
                        <td>{String(row['movement_type'] ?? '')}</td>
                        <td>{formatQuantity(String(row['quantity_delta'] ?? '0'))}</td>
                        <td>{formatQuantity(String(row['on_hand_delta'] ?? '0'))}</td>
                        <td>{formatQuantity(String(row['held_delta'] ?? '0'))}</td>
                        <td>{formatQuantity(String(row['quarantined_delta'] ?? '0'))}</td>
                        <td>{String(row['reason'] ?? '')}</td>
                        <td>{formatDateTime(String(row['occurred_at'] ?? ''))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <h2>تتبع التشغيلة (Batch Traceability)</h2>
            <div className="form-grid">
              {lotOptions(lotId, setLotId, 'trace-lot', 'التشغيلة')}
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn primary" onClick={() => void loadTrace()}>
                  عرض التتبع
                </button>
              </div>
            </div>
            {trace ? (
              <>
                <p>
                  التشغيلة <span dir="ltr">{String(trace['lot_number'] ?? '')}</span> —{' '}
                  {String(trace['product_name'] ?? '')} — الانتهاء{' '}
                  <span dir="ltr">{String(trace['expiry_date'] ?? '—')}</span>
                </p>
                <p>
                  الأرصدة: {(trace['accounts'] as Row[] | undefined)?.length ?? 0} موقع — الحركات:{' '}
                  {(trace['ledger'] as Row[] | undefined)?.length ?? 0} — التحريزات:{' '}
                  {(trace['holds'] as Row[] | undefined)?.length ?? 0} — الحجر:{' '}
                  {(trace['quarantines'] as Row[] | undefined)?.length ?? 0}
                </p>
              </>
            ) : (
              <EmptyState title="اختر تشغيلة ثم «عرض التتبع»." />
            )}
          </section>
        </>
      ) : null}

      {tab === 'holds' ? (
        <>
          {can('inventory.hold') ? (
            <section className="card">
              <h2>طلب تحريز (بانتظار الاعتماد)</h2>
              <form
                onSubmit={(e) =>
                  void submitOp(e, 'تم طلب التحريز (بانتظار الاعتماد)', () =>
                    inventoryApi.placeHold(
                      {
                        lotId,
                        locationId,
                        quantity: holdQty,
                        holdNo,
                        reason: holdReason,
                        scopeType: holdScope,
                        reasonCode: holdReasonCode,
                        legalReference: holdLegal || undefined,
                        sourceReference: { type: 'shipments', id: lotId },
                      },
                      newIdempotencyKey('hold-request'),
                    ),
                  )
                }
              >
                <div className="form-grid">
                  {lotOptions(lotId, setLotId, 'hd-lot', 'التشغيلة')}
                  {locationOptions(locationId, setLocationId, 'hd-loc', 'الموقع')}
                  <div className="field">
                    <label htmlFor="hd-no">رقم التحريز</label>
                    <input id="hd-no" dir="ltr" required value={holdNo} onChange={(e) => setHoldNo(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="hd-qty">الكمية</label>
                    <input id="hd-qty" dir="ltr" required inputMode="decimal" value={holdQty} onChange={(e) => setHoldQty(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="hd-scope">نطاق التحريز</label>
                    <select id="hd-scope" value={holdScope} onChange={(e) => setHoldScope(e.target.value)}>
                      <option value="QUANTITY">كمية</option>
                      <option value="BATCH">تشغيلة كاملة بالموقع</option>
                      <option value="PRODUCT">منتج (سبب على مستوى المنتج)</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="hd-code">رمز السبب</label>
                    <select id="hd-code" value={holdReasonCode} onChange={(e) => setHoldReasonCode(e.target.value)}>
                      <option value="QUALITY_SUSPECT">اشتباه جودة</option>
                      <option value="LAB_FAILURE">فشل مختبري</option>
                      <option value="INSPECTION_FINDING">نتيجة تفتيش</option>
                      <option value="REGULATORY_ORDER">أمر تنظيمي</option>
                      <option value="RECALL">استدعاء</option>
                      <option value="DOCUMENT_MISMATCH">عدم تطابق مستندات</option>
                      <option value="OTHER">أخرى</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="hd-reason">سبب التحريز</label>
                    <input id="hd-reason" required value={holdReason} onChange={(e) => setHoldReason(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="hd-legal">المرجع القانوني/التنظيمي</label>
                    <input id="hd-legal" dir="ltr" value={holdLegal} onChange={(e) => setHoldLegal(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="btn primary" disabled={busy}>
                  طلب التحريز
                </button>
              </form>
            </section>
          ) : null}

          <section className="card">
            <h2>قرارات التحريز وسجلها</h2>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="hd-decision-reason">سبب قرار الاعتماد/الرفض/التحرير</label>
                <input id="hd-decision-reason" value={holdDecisionReason} onChange={(e) => setHoldDecisionReason(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="hd-release-qty">كمية التحرير الجزئي</label>
                <input id="hd-release-qty" dir="ltr" inputMode="decimal" value={holdReleaseQty} onChange={(e) => setHoldReleaseQty(e.target.value)} />
              </div>
            </div>
            {holds.length === 0 ? (
              <EmptyState title="لا توجد تحريزات بعد." />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>رقم التحريز</th>
                      <th>التشغيلة / الموقع</th>
                      <th>الكمية / المتبقي</th>
                      <th>النطاق / السبب</th>
                      <th>الحالة</th>
                      <th>الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {holds.map((hold) => (
                      <tr key={String(hold['id'])}>
                        <td dir="ltr">{String(hold['hold_no'] ?? '')}</td>
                        <td>
                          <span dir="ltr">{String(hold['lot_number'] ?? '')}</span> @{' '}
                          <span dir="ltr">{String(hold['location_code'] ?? '')}</span>
                        </td>
                        <td>
                          {formatQuantity(String(hold['quantity'] ?? '0'))} /{' '}
                          {formatQuantity(String(hold['remaining_quantity'] ?? '0'))}
                        </td>
                        <td>
                          {String(hold['scope_type'] ?? '')} — {String(hold['reason_code'] ?? '')}
                          <br />
                          {String(hold['hold_reason'] ?? '')}
                          {hold['legal_reference'] ? (
                            <>
                              <br />
                              <span dir="ltr">{String(hold['legal_reference'])}</span>
                            </>
                          ) : null}
                        </td>
                        <td>
                          <span className={statusBadge(String(hold['status'] ?? ''))}>
                            {String(hold['status'] ?? '')}
                          </span>
                        </td>
                        <td>
                          {String(hold['status']) === 'PENDING_APPROVAL' && can('inventory.approve') ? (
                            <>
                              <button
                                type="button"
                                className="btn primary"
                                disabled={busy}
                                onClick={() =>
                                  void execute('تم اعتماد التحريز', () =>
                                    inventoryApi.approveHold(
                                      String(hold['id']),
                                      { reason: holdDecisionReason },
                                      newIdempotencyKey('hold-approve'),
                                    ),
                                  )
                                }
                              >
                                اعتماد
                              </button>{' '}
                              <button
                                type="button"
                                className="btn danger"
                                disabled={busy}
                                onClick={() =>
                                  void execute('تم رفض التحريز', () =>
                                    inventoryApi.rejectHold(
                                      String(hold['id']),
                                      { reason: holdDecisionReason },
                                      newIdempotencyKey('hold-reject'),
                                    ),
                                  )
                                }
                              >
                                رفض
                              </button>
                            </>
                          ) : null}
                          {['ACTIVE', 'PARTIALLY_RELEASED'].includes(String(hold['status'])) &&
                          can('inventory.release_hold') ? (
                            <>
                              <button
                                type="button"
                                className="btn secondary"
                                disabled={busy || !holdReleaseQty}
                                onClick={() =>
                                  void execute('تم التحرير الجزئي', () =>
                                    inventoryApi.partialRelease(
                                      String(hold['id']),
                                      { quantity: holdReleaseQty, reason: holdDecisionReason },
                                      newIdempotencyKey('hold-partial-release'),
                                    ),
                                  )
                                }
                              >
                                تحرير جزئي
                              </button>{' '}
                              <button
                                type="button"
                                className="btn secondary"
                                disabled={busy}
                                onClick={() =>
                                  void execute('تم التحرير الكلي', () =>
                                    inventoryApi.releaseHoldFull(
                                      String(hold['id']),
                                      { reason: holdDecisionReason },
                                      newIdempotencyKey('hold-full-release'),
                                    ),
                                  )
                                }
                              >
                                تحرير كلي
                              </button>
                            </>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {can('inventory.quarantine') ? (
            <section className="card">
              <h2>حجر مخزون (Quarantine)</h2>
              <form
                onSubmit={(e) =>
                  void submitOp(e, 'تم الحجر', () =>
                    inventoryApi.quarantine(
                      { lotId, locationId, quantity: quarQty, reason: quarReason, legalReference: quarLegal || undefined },
                      newIdempotencyKey('quarantine'),
                    ),
                  )
                }
              >
                <div className="form-grid">
                  {lotOptions(lotId, setLotId, 'qu-lot', 'التشغيلة')}
                  {locationOptions(locationId, setLocationId, 'qu-loc', 'الموقع')}
                  <div className="field">
                    <label htmlFor="qu-qty">الكمية</label>
                    <input id="qu-qty" dir="ltr" required inputMode="decimal" value={quarQty} onChange={(e) => setQuarQty(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="qu-reason">سبب الحجر</label>
                    <input id="qu-reason" required value={quarReason} onChange={(e) => setQuarReason(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="qu-legal">المرجع القانوني/التنظيمي</label>
                    <input id="qu-legal" dir="ltr" value={quarLegal} onChange={(e) => setQuarLegal(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="qu-release-qty">كمية تحرير الحجر</label>
                    <input id="qu-release-qty" dir="ltr" inputMode="decimal" value={quarReleaseQty} onChange={(e) => setQuarReleaseQty(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="btn primary" disabled={busy}>
                  تنفيذ الحجر
                </button>
              </form>
              {quarantines.length === 0 ? (
                <EmptyState title="لا توجد سجلات حجر بعد." />
              ) : (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>رقم الحجر</th>
                        <th>التشغيلة / الموقع</th>
                        <th>الكمية / المتبقي</th>
                        <th>الحالة</th>
                        <th>الإجراء</th>
                      </tr>
                    </thead>
                    <tbody>
                      {quarantines.map((record) => (
                        <tr key={String(record['id'])}>
                          <td dir="ltr">{String(record['quarantine_no'] ?? '')}</td>
                          <td>
                            <span dir="ltr">{String(record['lot_number'] ?? '')}</span> @{' '}
                            <span dir="ltr">{String(record['location_code'] ?? '')}</span>
                          </td>
                          <td>
                            {formatQuantity(String(record['quantity'] ?? '0'))} /{' '}
                            {formatQuantity(String(record['remaining_quantity'] ?? '0'))}
                          </td>
                          <td>
                            <span className={statusBadge(String(record['status'] ?? ''))}>
                              {String(record['status'] ?? '')}
                            </span>
                          </td>
                          <td>
                            {String(record['status']) !== 'RELEASED' &&
                            can('inventory.release_quarantine') ? (
                              <button
                                type="button"
                                className="btn secondary"
                                disabled={busy || !quarReleaseQty}
                                onClick={() =>
                                  void execute('تم تحرير الحجر', () =>
                                    inventoryApi.releaseQuarantine(
                                      String(record['id']),
                                      { quantity: quarReleaseQty, reason: 'تحرير بعد التحقق' },
                                      newIdempotencyKey('quarantine-release'),
                                    ),
                                  )
                                }
                              >
                                تحرير
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}
        </>
      ) : null}

      {tab === 'counts' ? (
        <>
          {can('inventory.reconcile') ? (
            <section className="card">
              <h2>إنشاء جرد</h2>
              <form
                onSubmit={(e) =>
                  void submitOp(e, 'تم إنشاء الجرد', () =>
                    inventoryApi.createStockCount(
                      { locationId: countLocationId, countNo },
                      newIdempotencyKey('stock-count-create'),
                    ),
                  )
                }
              >
                <div className="form-grid">
                  {locationOptions(countLocationId, setCountLocationId, 'cnt-loc', 'موقع الجرد')}
                  <div className="field">
                    <label htmlFor="cnt-no">رقم الجرد</label>
                    <input id="cnt-no" dir="ltr" required value={countNo} onChange={(e) => setCountNo(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="btn primary" disabled={busy}>
                  إنشاء الجرد
                </button>
              </form>
            </section>
          ) : null}

          <section className="card">
            <h2>عمليات الجرد</h2>
            {stockCounts.length === 0 ? (
              <EmptyState title="لا توجد عمليات جرد بعد." />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>رقم الجرد</th>
                      <th>الموقع</th>
                      <th>الحالة</th>
                      <th>الإجراء</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stockCounts.map((count) => (
                      <tr key={String(count['id'])}>
                        <td dir="ltr">{String(count['count_no'] ?? '')}</td>
                        <td dir="ltr">{String(count['location_code'] ?? count['location_id'] ?? '')}</td>
                        <td>
                          <span className={statusBadge(String(count['status'] ?? ''))}>
                            {String(count['status'] ?? '')}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn secondary"
                            onClick={() => void loadCountDetail(String(count['id'] ?? ''))}
                          >
                            عرض الأسطر
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {countDetail ? (
            <section className="card">
              <h2>
                أسطر الجرد <span dir="ltr">{String(countDetail['count_no'] ?? '')}</span> —{' '}
                {String(countDetail['status'] ?? '')}
              </h2>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>التشغيلة</th>
                      <th>نظامي</th>
                      <th>معدود</th>
                      <th>فرق</th>
                      <th>تسجيل العد</th>
                    </tr>
                  </thead>
                  <tbody>
                    {((countDetail['lines'] as Row[] | undefined) ?? []).map((line) => (
                      <tr key={String(line['id'])}>
                        <td dir="ltr">{String(line['lot_number'] ?? line['lot_id'] ?? '')}</td>
                        <td>{formatQuantity(String(line['system_quantity'] ?? '0'))}</td>
                        <td>
                          <input
                            aria-label={`العد للتشغيلة ${String(line['lot_number'] ?? '')}`}
                            dir="ltr"
                            inputMode="decimal"
                            value={countedInputs[String(line['id'])] ?? ''}
                            onChange={(e) =>
                              setCountedInputs((prev) => ({
                                ...prev,
                                [String(line['id'])]: e.target.value,
                              }))
                            }
                          />
                        </td>
                        <td>
                          {line['variance_quantity'] === null || line['variance_quantity'] === undefined
                            ? '—'
                            : formatQuantity(String(line['variance_quantity']))}
                        </td>
                        <td>
                          {can('inventory.reconcile') ? (
                            <button
                              type="button"
                              className="btn secondary"
                              disabled={busy}
                              onClick={() =>
                                void execute('تم تسجيل العد', async () => {
                                  await inventoryApi.recordStockCountLine(
                                    String(countDetail['id']),
                                    {
                                      lotId: String(line['lot_id']),
                                      countedQuantity: countedInputs[String(line['id'])] ?? '0',
                                    },
                                    newIdempotencyKey('stock-count-line'),
                                  );
                                  await loadCountDetail(String(countDetail['id']));
                                })
                              }
                            >
                              تسجيل
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="cnt-apply-reason">سبب تطبيق الفروقات</label>
                  <input id="cnt-apply-reason" value={applyReason} onChange={(e) => setApplyReason(e.target.value)} />
                </div>
              </div>
              <p>
                {String(countDetail['status']) === 'COUNTED' && can('inventory.review')
                  ? (
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={busy}
                      onClick={() =>
                        void execute('تمت مراجعة الجرد', async () => {
                          await inventoryApi.reviewStockCount(
                            String(countDetail['id']),
                            newIdempotencyKey('stock-count-review'),
                          );
                          await loadCountDetail(String(countDetail['id']));
                        })
                      }
                    >
                      مراجعة الجرد
                    </button>
                  )
                  : null}{' '}
                {String(countDetail['status']) === 'REVIEWED' && can('inventory.approve')
                  ? (
                    <button
                      type="button"
                      className="btn primary"
                      disabled={busy}
                      onClick={() =>
                        void execute('تم تطبيق فروقات الجرد', async () => {
                          await inventoryApi.applyStockCount(
                            String(countDetail['id']),
                            { reason: applyReason },
                            newIdempotencyKey('stock-count-apply'),
                          );
                          await loadCountDetail(String(countDetail['id']));
                        })
                      }
                    >
                      تطبيق الفروقات
                    </button>
                  )
                  : null}
              </p>
            </section>
          ) : null}
        </>
      ) : null}
    </>
  );
}
