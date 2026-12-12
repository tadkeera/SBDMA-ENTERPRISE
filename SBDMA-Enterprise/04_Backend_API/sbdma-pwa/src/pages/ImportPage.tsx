import { FormEvent, useEffect, useState } from 'react';
import {
  importApi,
  masterDataApi,
  newIdempotencyKey,
} from '../api/client';
import { useAuth } from '../auth/AuthContext';
import {
  EmptyState,
  ErrorState,
  errorMessage,
  LoadingState,
} from '../components/States';
import { formatDateTime } from '../lib/format';
import { hasPermission } from '../lib/permissions';

type Row = Record<string, unknown>;
type Tab = 'requests' | 'permits' | 'documents' | 'importers';

const DOCUMENT_TYPES = [
  ['COMMERCIAL_INVOICE', 'فاتورة تجارية'],
  ['PACKING_LIST', 'قائمة تعبئة'],
  ['BILL_OF_LADING', 'بوليصة شحن'],
  ['CERTIFICATE_OF_ORIGIN', 'شهادة منشأ'],
  ['CUSTOMS_DECLARATION', 'إقرار جمركي'],
  ['IMPORT_PERMIT', 'تصريح استيراد'],
  ['EXPORT_PERMIT', 'تصريح تصدير'],
  ['PRODUCT_REGISTRATION', 'شهادة تسجيل منتج'],
  ['ANALYSIS_CERTIFICATE', 'شهادة تحليل'],
  ['INSURANCE_CERTIFICATE', 'شهادة تأمين'],
];

function statusBadge(status: string): string {
  if (['APPROVED', 'RELEASED', 'CLOSED', 'VERIFIED', 'BALANCED', 'ACTIVE'].includes(status)) {
    return 'badge ok';
  }
  if (['REJECTED', 'CANCELLED', 'FAILED', 'DISCREPANCY', 'REVOKED'].includes(status)) {
    return 'badge err';
  }
  return 'badge warn';
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function inDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

export function ImportPage() {
  const { actor } = useAuth();
  const [tab, setTab] = useState<Tab>('requests');
  const [requests, setRequests] = useState<Row[] | null>(null);
  const [permits, setPermits] = useState<Row[] | null>(null);
  const [shipmentDocuments, setShipmentDocuments] = useState<Row[] | null>(null);
  const [importers, setImporters] = useState<Row[] | null>(null);
  const [detail, setDetail] = useState<Row | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [direction, setDirection] = useState('IMPORT');
  const [importerId, setImporterId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(today());
  const [currency, setCurrency] = useState('USD');
  const [totalValue, setTotalValue] = useState('');
  const [portOfEntry, setPortOfEntry] = useState('عدن');
  const [expectedArrivalDate, setExpectedArrivalDate] = useState(inDays(14));
  const [originCountryCode, setOriginCountryCode] = useState('DEU');
  const [justification, setJustification] = useState('');

  const [reason, setReason] = useState('إجراء تشغيلي وفق الصلاحية');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewDecision, setReviewDecision] = useState('FORWARD');
  const [validFrom, setValidFrom] = useState(today());
  const [validTo, setValidTo] = useState(inDays(90));
  const [conditions, setConditions] = useState('');
  const [declarationNo, setDeclarationNo] = useState('');
  const [declarationDate, setDeclarationDate] = useState(today());
  const [arrivalNo, setArrivalNo] = useState('');
  const [arrivalDate, setArrivalDate] = useState(today());
  const [inspectionOutcome, setInspectionOutcome] = useState('PASSED');
  const [inspectionFindings, setInspectionFindings] = useState('');
  const [declaredQuantity, setDeclaredQuantity] = useState('');
  const [arrivedQuantity, setArrivedQuantity] = useState('');
  const [releasedQuantity, setReleasedQuantity] = useState('0');
  const [unitCode, setUnitCode] = useState('BOX');
  const [releaseDecision, setReleaseDecision] = useState('APPROVED');
  const [releaseConditions, setReleaseConditions] = useState('');
  const [validUntil, setValidUntil] = useState(inDays(180));
  const [documentRequestId, setDocumentRequestId] = useState('');
  const [documentTitle, setDocumentTitle] = useState('');
  const [documentTypeCode, setDocumentTypeCode] = useState('COMMERCIAL_INVOICE');
  const [documentNo, setDocumentNo] = useState('');
  const [revokeReason, setRevokeReason] = useState('إلغاء إداري مسبب');

  async function loadAll() {
    setLoadError(null);
    try {
      const [requestRows, permitRows, documentRows, importerRows] =
        await Promise.all([
          importApi.listRequests(),
          importApi.listPermits(),
          importApi.listDocuments(),
          masterDataApi.importers(),
        ]);
      setRequests(requestRows);
      setPermits(permitRows);
      setShipmentDocuments(documentRows);
      setImporters(importerRows);
      if (!importerId && importerRows.length > 0) {
        setImporterId(String(importerRows[0]['id'] ?? ''));
      }
      if (!documentRequestId && requestRows.length > 0) {
        setDocumentRequestId(String(requestRows[0]['id'] ?? ''));
      }
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  async function loadDetail(requestId: string) {
    if (!requestId) {
      setDetail(null);
      return;
    }
    try {
      setDetail(await importApi.getRequest(requestId));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function execute(
    label: string,
    action: () => Promise<unknown>,
  ): Promise<unknown> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await action();
      setNotice(label);
      await loadAll();
      if (selectedId) await loadDetail(selectedId);
      return result;
    } catch (e) {
      setError(errorMessage(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function createRequest(event: FormEvent) {
    event.preventDefault();
    const result = (await execute('تم إنشاء طلب الاستيراد/التصدير', () =>
      importApi.createRequest(
        {
          direction,
          importerId,
          requestType: 'STANDARD',
          originCountryCode,
          supplierName: supplierName || undefined,
          invoiceNo: invoiceNo || undefined,
          invoiceDate,
          currency,
          totalValue: totalValue ? Number(totalValue) : undefined,
          portOfEntry,
          expectedArrivalDate,
          justification: justification || undefined,
        },
        newIdempotencyKey('import-create'),
      ),
    )) as { requestId?: string } | undefined;
    if (result?.requestId) {
      setSelectedId(result.requestId);
      setDocumentRequestId(result.requestId);
      setTab('requests');
      await loadDetail(result.requestId);
    }
  }

  async function selectRequest(requestId: string) {
    setSelectedId(requestId);
    setDocumentRequestId(requestId);
    await loadDetail(requestId);
  }

  const selectedStatus = String(detail?.['status'] ?? '');
  const can = (code: string) => hasPermission(actor, code);

  function actionButton(
    label: string,
    action: () => Promise<unknown>,
    className = 'btn primary',
  ) {
    return (
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={() => void execute(label, action)}
      >
        {label}
      </button>
    );
  }

  return (
    <>
      <h1>الاستيراد والتصدير</h1>
      {notice ? (
        <p role="status">
          <span className="badge ok">{notice}</span>
        </p>
      ) : null}
      {error ? (
        <p role="alert">
          <span className="badge err">{error}</span>
        </p>
      ) : null}

      <nav className="card" aria-label="تبويبات الاستيراد والتصدير">
        {(
          [
            ['requests', 'الطلبات'],
            ['permits', 'التصاريح'],
            ['documents', 'مستندات الشحنات'],
            ['importers', 'المستوردون'],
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

      {tab === 'requests' ? (
        <>
          {can('import.create') ? (
            <section className="card">
              <h2>طلب استيراد / تصدير جديد</h2>
              <form onSubmit={(e) => void createRequest(e)}>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="imp-direction">الاتجاه</label>
                    <select
                      id="imp-direction"
                      value={direction}
                      onChange={(e) => setDirection(e.target.value)}
                    >
                      <option value="IMPORT">استيراد</option>
                      <option value="EXPORT">تصدير</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="imp-importer">المستورد</label>
                    <select
                      id="imp-importer"
                      required
                      value={importerId}
                      onChange={(e) => setImporterId(e.target.value)}
                    >
                      <option value="">— اختر مستورداً —</option>
                      {(importers ?? []).map((importer) => (
                        <option key={String(importer['id'])} value={String(importer['id'])}>
                          {String(importer['name_ar'] ?? importer['regulatory_uid'] ?? '')}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="imp-supplier">المورد</label>
                    <input
                      id="imp-supplier"
                      value={supplierName}
                      onChange={(e) => setSupplierName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-country">بلد المنشأ (ISO3)</label>
                    <input
                      id="imp-country"
                      dir="ltr"
                      maxLength={3}
                      value={originCountryCode}
                      onChange={(e) => setOriginCountryCode(e.target.value.toUpperCase())}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-invoice">رقم الفاتورة</label>
                    <input
                      id="imp-invoice"
                      dir="ltr"
                      value={invoiceNo}
                      onChange={(e) => setInvoiceNo(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-invoice-date">تاريخ الفاتورة</label>
                    <input
                      id="imp-invoice-date"
                      type="date"
                      value={invoiceDate}
                      onChange={(e) => setInvoiceDate(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-currency">العملة</label>
                    <input
                      id="imp-currency"
                      dir="ltr"
                      maxLength={3}
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-value">القيمة الإجمالية</label>
                    <input
                      id="imp-value"
                      dir="ltr"
                      inputMode="decimal"
                      value={totalValue}
                      onChange={(e) => setTotalValue(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-port">منفذ الدخول</label>
                    <input
                      id="imp-port"
                      value={portOfEntry}
                      onChange={(e) => setPortOfEntry(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-eta">الوصول المتوقع</label>
                    <input
                      id="imp-eta"
                      type="date"
                      value={expectedArrivalDate}
                      onChange={(e) => setExpectedArrivalDate(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-justification">المبرر</label>
                    <input
                      id="imp-justification"
                      value={justification}
                      onChange={(e) => setJustification(e.target.value)}
                    />
                  </div>
                </div>
                <button type="submit" className="btn primary" disabled={busy}>
                  إنشاء الطلب
                </button>
              </form>
            </section>
          ) : null}

          <section className="card">
            <h2>سجل الطلبات</h2>
            {loadError ? <ErrorState message={loadError} /> : null}
            {!requests ? (
              <LoadingState label="جارٍ تحميل الطلبات…" />
            ) : requests.length === 0 ? (
              <EmptyState title="لا توجد طلبات استيراد/تصدير بعد." />
            ) : (
              <>
                <div className="field">
                  <label htmlFor="imp-select">اختر طلباً لعرض ملفه وإجراءاته</label>
                  <select
                    id="imp-select"
                    value={selectedId}
                    onChange={(e) => void selectRequest(e.target.value)}
                  >
                    <option value="">— بدون تحديد —</option>
                    {requests.map((request) => (
                      <option key={String(request['id'])} value={String(request['id'])}>
                        {String(request['request_no'])} — {String(request['status'])} —{' '}
                        {String(request['importer_name'] ?? '')}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>رقم الطلب</th>
                        <th>الاتجاه</th>
                        <th>المستورد</th>
                        <th>المورد</th>
                        <th>القيمة</th>
                        <th>الحالة</th>
                        <th>أُنشئ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {requests.map((request) => (
                        <tr key={String(request['id'])}>
                          <td dir="ltr">{String(request['request_no'])}</td>
                          <td>
                            {String(request['direction']) === 'EXPORT' ? 'تصدير' : 'استيراد'}
                          </td>
                          <td>{String(request['importer_name'] ?? '—')}</td>
                          <td>{String(request['supplier_name'] ?? '—')}</td>
                          <td dir="ltr">
                            {String(request['total_value'] ?? '—')}{' '}
                            {String(request['currency'] ?? '')}
                          </td>
                          <td>
                            <span className={statusBadge(String(request['status']))}>
                              {String(request['status'])}
                            </span>
                          </td>
                          <td>{formatDateTime(String(request['created_at'] ?? ''))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          {detail ? (
            <section className="card">
              <h2>ملف الطلب {String(detail['request_no'])}</h2>
              <p>
                <span className={statusBadge(selectedStatus)}>{selectedStatus}</span>{' '}
                <span className="badge">{String(detail['direction'])}</span>{' '}
                {String(detail['importer_name'] ?? '')}
              </p>
              <p>
                المورد: {String(detail['supplier_name'] ?? '—')} | الفاتورة:{' '}
                {String(detail['invoice_no'] ?? '—')} | المنفذ:{' '}
                {String(detail['port_of_entry'] ?? '—')}
              </p>

              <h3>التصاريح</h3>
              {Array.isArray(detail['permits']) && detail['permits'].length > 0 ? (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>رقم التصريح</th>
                        <th>النوع</th>
                        <th>الحالة</th>
                        <th>الصلاحية</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail['permits'] as Row[]).map((permit) => (
                        <tr key={String(permit['id'])}>
                          <td dir="ltr">{String(permit['permit_no'])}</td>
                          <td>{String(permit['permit_type'])}</td>
                          <td>
                            <span className={statusBadge(String(permit['status']))}>
                              {String(permit['status'])}
                            </span>
                          </td>
                          <td dir="ltr">
                            {String(permit['valid_from'])} → {String(permit['valid_to'])}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>لا توجد تصاريح صادرة لهذا الطلب.</p>
              )}

              <h3>مستندات الشحنة</h3>
              {Array.isArray(detail['shipment_documents']) &&
              detail['shipment_documents'].length > 0 ? (
                <div className="table-wrap">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>المستند</th>
                        <th>النوع</th>
                        <th>الرقم</th>
                        <th>التحقق</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail['shipment_documents'] as Row[]).map((document) => (
                        <tr key={String(document['id'])}>
                          <td>{String(document['document_title'] ?? '—')}</td>
                          <td>{String(document['document_type_code'] ?? '—')}</td>
                          <td dir="ltr">{String(document['document_no'] ?? '—')}</td>
                          <td>
                            <span
                              className={statusBadge(String(document['verification_status']))}
                            >
                              {String(document['verification_status'])}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>لا توجد مستندات مرتبطة بعد.</p>
              )}

              <h3>سجل الحالات</h3>
              {Array.isArray(detail['history']) && detail['history'].length > 0 ? (
                <ul>
                  {(detail['history'] as Row[]).slice(0, 8).map((entry) => (
                    <li key={String(entry['id'])}>
                      {String(entry['action'])} — {String(entry['from_status'] ?? '—')} →{' '}
                      {String(entry['to_status'])} — {String(entry['occurred_at'])}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>لا يوجد سجل حالات بعد.</p>
              )}
            </section>
          ) : null}

          {detail ? (
            <>
              <section className="card">
                <h2>إدارة دورة حياة الطلب</h2>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="imp-reason">سبب الإجراء</label>
                    <input
                      id="imp-reason"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </div>
                </div>
                <p>
                  {selectedStatus === 'DRAFT' && can('import.submit')
                    ? actionButton('تقديم للمراجعة', () =>
                        importApi.submit(
                          selectedId,
                          { reason },
                          newIdempotencyKey('import-submit'),
                        ),
                      )
                    : null}{' '}
                  {['DRAFT', 'SUBMITTED'].includes(selectedStatus) && can('import.update')
                    ? actionButton(
                        'إلغاء الطلب',
                        () =>
                          importApi.cancel(
                            selectedId,
                            { reason },
                            newIdempotencyKey('import-cancel'),
                          ),
                        'btn secondary',
                      )
                    : null}{' '}
                  {['DRAFT', 'CANCELLED'].includes(selectedStatus) && can('import.delete')
                    ? actionButton(
                        'حذف ناعم (استرداد إداري)',
                        () =>
                          importApi.remove(
                            selectedId,
                            { reason },
                            newIdempotencyKey('import-delete'),
                          ),
                        'btn danger',
                      )
                    : null}{' '}
                  {selectedStatus === 'RELEASED' && can('import.approve')
                    ? actionButton('إغلاق الملف', () =>
                        importApi.close(
                          selectedId,
                          { reason },
                          newIdempotencyKey('import-close'),
                        ),
                      )
                    : null}
                </p>
              </section>

              <section className="card">
                <h2>المراجعة والاعتماد</h2>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="imp-review-notes">ملاحظات المراجعة</label>
                    <input
                      id="imp-review-notes"
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-review-decision">قرار المراجعة</label>
                    <select
                      id="imp-review-decision"
                      value={reviewDecision}
                      onChange={(e) => setReviewDecision(e.target.value)}
                    >
                      <option value="FORWARD">إحالة للاعتماد</option>
                      <option value="RETURN">إعادة للمُنشئ</option>
                    </select>
                  </div>
                </div>
                <p>
                  {selectedStatus === 'SUBMITTED' && can('import.review')
                    ? actionButton('تسجيل المراجعة', () =>
                        importApi.review(
                          selectedId,
                          {
                            notes: reviewNotes || 'مراجعة مستقلة',
                            decision: reviewDecision,
                          },
                          newIdempotencyKey('import-review'),
                        ),
                      )
                    : null}{' '}
                  {selectedStatus === 'UNDER_REVIEW' && can('import.approve')
                    ? actionButton('اعتماد الطلب', () =>
                        importApi.approve(
                          selectedId,
                          { reason },
                          newIdempotencyKey('import-approve'),
                        ),
                      )
                    : null}{' '}
                  {['SUBMITTED', 'UNDER_REVIEW'].includes(selectedStatus) &&
                  can('import.approve')
                    ? actionButton(
                        'رفض الطلب',
                        () =>
                          importApi.reject(
                            selectedId,
                            { reason },
                            newIdempotencyKey('import-reject'),
                          ),
                        'btn danger',
                      )
                    : null}
                </p>
              </section>

              <section className="card">
                <h2>التصريح والوصول والجمارك</h2>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="imp-valid-from">سريان التصريح من</label>
                    <input
                      id="imp-valid-from"
                      type="date"
                      value={validFrom}
                      onChange={(e) => setValidFrom(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-valid-to">سريان التصريح إلى</label>
                    <input
                      id="imp-valid-to"
                      type="date"
                      value={validTo}
                      onChange={(e) => setValidTo(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-conditions">شروط التصريح</label>
                    <input
                      id="imp-conditions"
                      value={conditions}
                      onChange={(e) => setConditions(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-declaration-no">رقم الإقرار الجمركي</label>
                    <input
                      id="imp-declaration-no"
                      dir="ltr"
                      value={declarationNo}
                      onChange={(e) => setDeclarationNo(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-declaration-date">تاريخ الإقرار</label>
                    <input
                      id="imp-declaration-date"
                      type="date"
                      value={declarationDate}
                      onChange={(e) => setDeclarationDate(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-arrival-no">رقم الوصول</label>
                    <input
                      id="imp-arrival-no"
                      dir="ltr"
                      value={arrivalNo}
                      onChange={(e) => setArrivalNo(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-arrival-date">تاريخ الوصول</label>
                    <input
                      id="imp-arrival-date"
                      type="date"
                      value={arrivalDate}
                      onChange={(e) => setArrivalDate(e.target.value)}
                    />
                  </div>
                </div>
                <p>
                  {selectedStatus === 'APPROVED' && can('import.approve')
                    ? actionButton('إصدار التصريح', () =>
                        importApi.issuePermit(
                          selectedId,
                          { validFrom, validTo, conditions: conditions || undefined },
                          newIdempotencyKey('import-permit'),
                        ),
                      )
                    : null}{' '}
                  {['APPROVED', 'PERMIT_ISSUED'].includes(selectedStatus) &&
                  can('import.update')
                    ? actionButton(
                        'تسجيل إقرار جمركي',
                        () =>
                          importApi.recordCustoms(
                            selectedId,
                            {
                              declarationNo: declarationNo || `CUS-${Date.now()}`,
                              declarationDate,
                            },
                            newIdempotencyKey('import-customs'),
                          ),
                        'btn secondary',
                      )
                    : null}{' '}
                  {['APPROVED', 'PERMIT_ISSUED'].includes(selectedStatus) &&
                  can('import.update')
                    ? actionButton(
                        'تسجيل وصول الشحنة',
                        () =>
                          importApi.recordArrival(
                            selectedId,
                            {
                              arrivalNo: arrivalNo || `ARR-${Date.now()}`,
                              arrivalDate,
                              portOfEntry: String(detail['port_of_entry'] ?? ''),
                            },
                            newIdempotencyKey('import-arrival'),
                          ),
                        'btn secondary',
                      )
                    : null}
                </p>
              </section>

              <section className="card">
                <h2>التفتيش والمطابقة والإفراج</h2>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="imp-inspection-outcome">نتيجة التفتيش</label>
                    <select
                      id="imp-inspection-outcome"
                      value={inspectionOutcome}
                      onChange={(e) => setInspectionOutcome(e.target.value)}
                    >
                      <option value="PASSED">مطابق</option>
                      <option value="CONDITIONAL">مطابق بشروط</option>
                      <option value="FAILED">غير مطابق</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="imp-inspection-findings">الملاحظات</label>
                    <input
                      id="imp-inspection-findings"
                      value={inspectionFindings}
                      onChange={(e) => setInspectionFindings(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-declared-qty">الكمية المعلنة</label>
                    <input
                      id="imp-declared-qty"
                      dir="ltr"
                      inputMode="decimal"
                      value={declaredQuantity}
                      onChange={(e) => setDeclaredQuantity(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-arrived-qty">الكمية الواصلة</label>
                    <input
                      id="imp-arrived-qty"
                      dir="ltr"
                      inputMode="decimal"
                      value={arrivedQuantity}
                      onChange={(e) => setArrivedQuantity(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-released-qty">الكمية المفرج عنها</label>
                    <input
                      id="imp-released-qty"
                      dir="ltr"
                      inputMode="decimal"
                      value={releasedQuantity}
                      onChange={(e) => setReleasedQuantity(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-unit">الوحدة</label>
                    <input
                      id="imp-unit"
                      dir="ltr"
                      value={unitCode}
                      onChange={(e) => setUnitCode(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-release-decision">قرار الإفراج</label>
                    <select
                      id="imp-release-decision"
                      value={releaseDecision}
                      onChange={(e) => setReleaseDecision(e.target.value)}
                    >
                      <option value="APPROVED">إفراج</option>
                      <option value="CONDITIONAL">إفراج بشروط</option>
                      <option value="REJECTED">رفض الإفراج</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="imp-release-conditions">شروط الإفراج</label>
                    <input
                      id="imp-release-conditions"
                      value={releaseConditions}
                      onChange={(e) => setReleaseConditions(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-valid-until">صلاحية الإفراج حتى</label>
                    <input
                      id="imp-valid-until"
                      type="date"
                      value={validUntil}
                      onChange={(e) => setValidUntil(e.target.value)}
                    />
                  </div>
                </div>
                <p>
                  {selectedStatus === 'ARRIVED' && can('import.review')
                    ? actionButton('تسجيل تفتيش الشحنة', () =>
                        importApi.recordInspection(
                          selectedId,
                          {
                            outcome: inspectionOutcome,
                            findings: inspectionFindings || undefined,
                          },
                          newIdempotencyKey('import-inspection'),
                        ),
                      )
                    : null}{' '}
                  {['ARRIVED', 'INSPECTED'].includes(selectedStatus) &&
                  can('import.review')
                    ? actionButton(
                        'تسجيل مطابقة الكميات',
                        () =>
                          importApi.recordReconciliation(
                            selectedId,
                            {
                              declaredQuantity: Number(declaredQuantity || 0),
                              arrivedQuantity: Number(arrivedQuantity || 0),
                              releasedQuantity: Number(releasedQuantity || 0),
                              unitCode: unitCode || undefined,
                            },
                            newIdempotencyKey('import-reconciliation'),
                          ),
                        'btn secondary',
                      )
                    : null}{' '}
                  {selectedStatus === 'INSPECTED' && can('import.approve')
                    ? actionButton('تسجيل قرار الإفراج', () =>
                        importApi.recordRelease(
                          selectedId,
                          {
                            decision: releaseDecision,
                            conditions: releaseConditions || undefined,
                            validUntil,
                          },
                          newIdempotencyKey('import-release'),
                        ),
                      )
                    : null}
                </p>
              </section>
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'permits' ? (
        <section className="card">
          <h2>التصاريح</h2>
          {!permits ? (
            <LoadingState label="جارٍ تحميل التصاريح…" />
          ) : permits.length === 0 ? (
            <EmptyState title="لا توجد تصاريح صادرة بعد." />
          ) : (
            <>
              <div className="field">
                <label htmlFor="imp-revoke-reason">سبب الإلغاء</label>
                <input
                  id="imp-revoke-reason"
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                />
              </div>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>رقم التصريح</th>
                      <th>الطلب</th>
                      <th>الاتجاه</th>
                      <th>النوع</th>
                      <th>الحالة</th>
                      <th>الصلاحية</th>
                      <th>إجراء</th>
                    </tr>
                  </thead>
                  <tbody>
                    {permits.map((permit) => (
                      <tr key={String(permit['id'])}>
                        <td dir="ltr">{String(permit['permit_no'])}</td>
                        <td dir="ltr">{String(permit['request_no'] ?? '—')}</td>
                        <td>{String(permit['direction'])}</td>
                        <td>{String(permit['permit_type'])}</td>
                        <td>
                          <span className={statusBadge(String(permit['status']))}>
                            {String(permit['status'])}
                          </span>
                        </td>
                        <td dir="ltr">
                          {String(permit['valid_from'])} → {String(permit['valid_to'])}
                        </td>
                        <td>
                          {['ISSUED', 'USED'].includes(String(permit['status'])) &&
                          can('import.approve')
                            ? actionButton(
                                'إلغاء التصريح',
                                () =>
                                  importApi.revokePermit(
                                    String(permit['id']),
                                    { reason: revokeReason },
                                    newIdempotencyKey('import-permit-revoke'),
                                  ),
                                'btn danger',
                              )
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      ) : null}

      {tab === 'documents' ? (
        <>
          {can('import.create') ? (
            <section className="card">
              <h2>إضافة مستند شحنة</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const requestId = documentRequestId || selectedId;
                  if (!requestId) {
                    setError('اختر طلباً أولاً.');
                    return;
                  }
                  void execute('تمت إضافة مستند الشحنة', () =>
                    importApi.addDocument(
                      requestId,
                      {
                        title: documentTitle,
                        documentTypeCode,
                        documentNo: documentNo || undefined,
                      },
                      newIdempotencyKey('import-document'),
                    ),
                  );
                }}
              >
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="imp-doc-request">الطلب</label>
                    <select
                      id="imp-doc-request"
                      required
                      value={documentRequestId}
                      onChange={(e) => setDocumentRequestId(e.target.value)}
                    >
                      <option value="">— اختر طلباً —</option>
                      {(requests ?? []).map((request) => (
                        <option key={String(request['id'])} value={String(request['id'])}>
                          {String(request['request_no'])} — {String(request['status'])}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="imp-doc-title">عنوان المستند</label>
                    <input
                      id="imp-doc-title"
                      required
                      value={documentTitle}
                      onChange={(e) => setDocumentTitle(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="imp-doc-type">نوع المستند</label>
                    <select
                      id="imp-doc-type"
                      value={documentTypeCode}
                      onChange={(e) => setDocumentTypeCode(e.target.value)}
                    >
                      {DOCUMENT_TYPES.map(([code, label]) => (
                        <option key={code} value={code}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="imp-doc-no">رقم المستند</label>
                    <input
                      id="imp-doc-no"
                      dir="ltr"
                      value={documentNo}
                      onChange={(e) => setDocumentNo(e.target.value)}
                    />
                  </div>
                </div>
                <button type="submit" className="btn primary" disabled={busy}>
                  إضافة المستند
                </button>
              </form>
            </section>
          ) : null}

          <section className="card">
            <h2>مستندات الشحنات</h2>
            {!shipmentDocuments ? (
              <LoadingState label="جارٍ تحميل المستندات…" />
            ) : shipmentDocuments.length === 0 ? (
              <EmptyState title="لا توجد مستندات شحنات بعد." />
            ) : (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>الطلب</th>
                      <th>العنوان</th>
                      <th>النوع</th>
                      <th>الرقم</th>
                      <th>التحقق</th>
                      <th>إجراء</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shipmentDocuments.map((document) => (
                      <tr key={String(document['id'])}>
                        <td dir="ltr">{String(document['request_no'] ?? '—')}</td>
                        <td>{String(document['document_title'] ?? '—')}</td>
                        <td>{String(document['document_type_code'] ?? '—')}</td>
                        <td dir="ltr">{String(document['document_no'] ?? '—')}</td>
                        <td>
                          <span
                            className={statusBadge(String(document['verification_status']))}
                          >
                            {String(document['verification_status'])}
                          </span>
                        </td>
                        <td>
                          {String(document['verification_status']) === 'PENDING' &&
                          can('import.review') ? (
                            <>
                              {actionButton(
                                'تحقق',
                                () =>
                                  importApi.verifyDocument(
                                    String(document['id']),
                                    { decision: 'VERIFIED' },
                                    newIdempotencyKey('import-doc-verify'),
                                  ),
                                'btn primary',
                              )}{' '}
                              {actionButton(
                                'رفض',
                                () =>
                                  importApi.verifyDocument(
                                    String(document['id']),
                                    { decision: 'REJECTED' },
                                    newIdempotencyKey('import-doc-reject'),
                                  ),
                                'btn danger',
                              )}
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}

      {tab === 'importers' ? (
        <section className="card">
          <h2>المستوردون (بيانات رئيسية)</h2>
          <p>
            بيانات المستوردين تُدار في وحدة البيانات المرجعية ولا تُكرَّر داخل وحدة
            الاستيراد.
          </p>
          {!importers ? (
            <LoadingState label="جارٍ تحميل المستوردين…" />
          ) : importers.length === 0 ? (
            <EmptyState title="لا يوجد مستوردون مسجلون." />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>الاسم</th>
                    <th>المعرف التنظيمي</th>
                    <th>الرخصة</th>
                    <th>الحالة</th>
                    <th>إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {importers.map((importer) => (
                    <tr key={String(importer['id'])}>
                      <td>{String(importer['name_ar'] ?? '—')}</td>
                      <td dir="ltr">{String(importer['regulatory_uid'] ?? '—')}</td>
                      <td dir="ltr">{String(importer['local_license_no'] ?? '—')}</td>
                      <td>
                        <span
                          className={statusBadge(
                            String(importer['local_operational_status'] ?? 'ACTIVE'),
                          )}
                        >
                          {String(importer['local_operational_status'] ?? 'ACTIVE')}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => {
                            setImporterId(String(importer['id']));
                            setTab('requests');
                          }}
                        >
                          استخدام في طلب
                        </button>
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
  );
}
