import { FormEvent, useEffect, useState } from 'react';
import {
  masterDataApi,
  newIdempotencyKey,
  registrationApi,
} from '../api/client';
import { useAuth } from '../auth/AuthContext';
import {
  EmptyState,
  ErrorState,
  errorMessage,
  LoadingState,
} from '../components/States';
import { hasPermission } from '../lib/permissions';

type Row = Record<string, unknown>;
type Tab = 'applications' | 'certificates' | 'documents' | 'products';

const DOCUMENT_TYPES = [
  ['REGISTRATION_APPLICATION', 'طلب تسجيل'],
  ['PRODUCT_DOSSIER', 'ملف المنتج الفني'],
  ['GMP_CERTIFICATE', 'شهادة ممارسة تصنيع جيدة'],
  ['FREE_SALE_CERTIFICATE', 'شهادة بيع حر'],
  ['LABEL_SAMPLE', 'نموذج ملصق'],
  ['STABILITY_STUDY_REPORT', 'تقرير الثبات'],
  ['BIOEQUIVALENCE_REPORT', 'تقرير التكافؤ الحيوي'],
  ['MAH_AUTHORIZATION_LETTER', 'تفويض صاحب إذن التسويق'],
];

function statusBadge(status: string): string {
  if (['APPROVED', 'REGISTERED', 'CLOSED', 'VERIFIED', 'ACTIVE', 'ISSUED'].includes(status)) {
    return 'badge ok';
  }
  if (['REJECTED', 'CANCELLED', 'REVOKED', 'NOT_RECOMMENDED'].includes(status)) {
    return 'badge err';
  }
  return 'badge warn';
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function inYears(years: number): string {
  const date = new Date(Date.now() + years * 365 * 86_400_000);
  return date.toISOString().slice(0, 10);
}

export function RegistrationPage() {
  const { actor } = useAuth();
  const [tab, setTab] = useState<Tab>('applications');
  const [applications, setApplications] = useState<Row[] | null>(null);
  const [certificates, setCertificates] = useState<Row[] | null>(null);
  const [applicationDocuments, setApplicationDocuments] = useState<Row[] | null>(null);
  const [products, setProducts] = useState<Row[] | null>(null);
  const [detail, setDetail] = useState<Row | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [applicationType, setApplicationType] = useState('NEW');
  const [priority, setPriority] = useState('NORMAL');
  const [productId, setProductId] = useState('');
  const [mahName, setMahName] = useState('');
  const [applicantName, setApplicantName] = useState('');
  const [previousApplicationId, setPreviousApplicationId] = useState('');
  const [requestedValidityYears, setRequestedValidityYears] = useState('5');
  const [justification, setJustification] = useState('');

  const [reason, setReason] = useState('إجراء تشغيلي وفق الصلاحية');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewDecision, setReviewDecision] = useState('FORWARD');
  const [technicalOutcome, setTechnicalOutcome] = useState('RECOMMENDED');
  const [technicalFindings, setTechnicalFindings] = useState('');
  const [validFrom, setValidFrom] = useState(today());
  const [validTo, setValidTo] = useState(inYears(5));
  const [conditions, setConditions] = useState('');
  const [documentTitle, setDocumentTitle] = useState('');
  const [documentTypeCode, setDocumentTypeCode] = useState('PRODUCT_DOSSIER');
  const [documentNo, setDocumentNo] = useState('');

  async function loadAll() {
    setLoadError(null);
    try {
      const [applicationRows, certificateRows, documentRows, productRows] =
        await Promise.all([
          registrationApi.listApplications(),
          registrationApi.listCertificates(),
          registrationApi.listDocuments(),
          masterDataApi.products(),
        ]);
      setApplications(applicationRows);
      setCertificates(certificateRows);
      setApplicationDocuments(documentRows);
      setProducts(productRows);
      if (!productId && productRows.length > 0) {
        setProductId(String(productRows[0]['id'] ?? ''));
      }
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  async function loadDetail(applicationId: string) {
    if (!applicationId) {
      setDetail(null);
      return;
    }
    try {
      setDetail(await registrationApi.getApplication(applicationId));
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

  async function createApplication(event: FormEvent) {
    event.preventDefault();
    const result = (await execute('تم إنشاء طلب التسجيل', () =>
      registrationApi.createApplication(
        {
          applicationType,
          priority,
          productId,
          mahName: mahName || undefined,
          applicantName: applicantName || undefined,
          previousApplicationId:
            applicationType !== 'NEW' && previousApplicationId
              ? previousApplicationId
              : undefined,
          requestedValidityYears: requestedValidityYears
            ? Number(requestedValidityYears)
            : undefined,
          justification: justification || undefined,
        },
        newIdempotencyKey('registration-create'),
      ),
    )) as { applicationId?: string } | undefined;
    if (result?.applicationId) {
      setSelectedId(result.applicationId);
      setTab('applications');
      await loadDetail(result.applicationId);
    }
  }

  async function selectApplication(applicationId: string) {
    setSelectedId(applicationId);
    await loadDetail(applicationId);
  }

  const selectedStatus = String(detail?.['status'] ?? '');
  const can = (code: string) => hasPermission(actor, code);

  function actionButton(
    label: string,
    action: () => Promise<unknown>,
    className = 'btn primary',
    noticeLabel?: string,
  ) {
    return (
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={() => void execute(noticeLabel ?? label, action)}
      >
        {label}
      </button>
    );
  }

  return (
    <>
      <h1>تسجيل الأدوية</h1>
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

      <nav className="card" aria-label="تبويبات تسجيل الأدوية">
        {(
          [
            ['applications', 'الطلبات'],
            ['certificates', 'الشهادات'],
            ['documents', 'المستندات'],
            ['products', 'المنتجات'],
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

      {tab === 'applications' ? (
        <>
          {can('registration.create') ? (
            <section className="card">
              <h2>طلب تسجيل جديد</h2>
              <form onSubmit={(e) => void createApplication(e)}>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="reg-product">المنتج</label>
                    <select
                      id="reg-product"
                      value={productId}
                      onChange={(e) => setProductId(e.target.value)}
                    >
                      {(products ?? []).map((product) => (
                        <option key={String(product['id'])} value={String(product['id'])}>
                          {String(product['trade_name'] ?? product['id'])}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="reg-type">نوع الطلب</label>
                    <select
                      id="reg-type"
                      value={applicationType}
                      onChange={(e) => setApplicationType(e.target.value)}
                    >
                      <option value="NEW">تسجيل جديد</option>
                      <option value="RENEWAL">تجديد</option>
                      <option value="VARIATION">تعديل</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="reg-priority">الأولوية</label>
                    <select
                      id="reg-priority"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value)}
                    >
                      <option value="NORMAL">عادية</option>
                      <option value="URGENT">عاجلة</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="reg-mah">صاحب إذن التسويق</label>
                    <input
                      id="reg-mah"
                      value={mahName}
                      onChange={(e) => setMahName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="reg-applicant">مقدم الطلب</label>
                    <input
                      id="reg-applicant"
                      value={applicantName}
                      onChange={(e) => setApplicantName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="reg-validity">سنوات الصلاحية المطلوبة</label>
                    <input
                      id="reg-validity"
                      type="number"
                      min="1"
                      max="10"
                      value={requestedValidityYears}
                      onChange={(e) => setRequestedValidityYears(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="reg-previous">الطلب السابق (للتجديد/التعديل)</label>
                    <select
                      id="reg-previous"
                      value={previousApplicationId}
                      onChange={(e) => setPreviousApplicationId(e.target.value)}
                    >
                      <option value="">— بلا سابق —</option>
                      {(applications ?? []).map((application) => (
                        <option
                          key={String(application['id'])}
                          value={String(application['id'])}
                        >
                          {String(application['application_no'] ?? application['id'])}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="reg-justification">التبرير</label>
                    <input
                      id="reg-justification"
                      value={justification}
                      onChange={(e) => setJustification(e.target.value)}
                    />
                  </div>
                </div>
                <button type="submit" className="btn primary" disabled={busy}>
                  إنشاء طلب
                </button>
              </form>
            </section>
          ) : null}

          <section className="card">
            <h2>طلبات التسجيل</h2>
            {loadError ? <ErrorState message={loadError} /> : null}
            {!loadError && applications === null ? (
              <LoadingState label="جارٍ تحميل طلبات التسجيل…" />
            ) : null}
            {applications && applications.length === 0 ? (
              <EmptyState title="لا توجد طلبات تسجيل بعد." />
            ) : null}
            {applications && applications.length > 0 ? (
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>رقم الطلب</th>
                      <th>النوع</th>
                      <th>المنتج</th>
                      <th>صاحب إذن التسويق</th>
                      <th>الحالة</th>
                      <th>الإجراء</th>
                    </tr>
                  </thead>
                  <tbody>
                    {applications.map((application) => (
                      <tr key={String(application['id'])}>
                        <td dir="ltr">{String(application['application_no'] ?? '')}</td>
                        <td>{String(application['application_type'] ?? '')}</td>
                        <td>{String(application['product_name'] ?? '')}</td>
                        <td>{String(application['mah_name'] ?? '')}</td>
                        <td>
                          <span className={statusBadge(String(application['status'] ?? ''))}>
                            {String(application['status'] ?? '')}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn secondary"
                            onClick={() =>
                              void selectApplication(String(application['id'] ?? ''))
                            }
                          >
                            عرض الملف
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>

          {detail ? (
            <>
              <section className="card">
                <h2>
                  ملف الطلب{' '}
                  <span dir="ltr">{String(detail['application_no'] ?? '')}</span> —{' '}
                  {String(detail['product_name'] ?? '')}
                </h2>
                <p>
                  النوع: {String(detail['application_type'] ?? '')} — الحالة:{' '}
                  <span className={statusBadge(selectedStatus)}>{selectedStatus}</span>
                </p>
                {Array.isArray(detail['certificates']) &&
                (detail['certificates'] as Row[]).length > 0 ? (
                  <div className="table-wrap">
                    <table className="data">
                      <thead>
                        <tr>
                          <th>رقم الشهادة</th>
                          <th>الحالة</th>
                          <th>الصلاحية</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(detail['certificates'] as Row[]).map((certificate) => (
                          <tr key={String(certificate['id'])}>
                            <td dir="ltr">{String(certificate['certificate_no'] ?? '')}</td>
                            <td>
                              <span
                                className={statusBadge(
                                  String(certificate['status'] ?? ''),
                                )}
                              >
                                {String(certificate['status'] ?? '')}
                              </span>
                            </td>
                            <td dir="ltr">
                              {String(certificate['valid_from'] ?? '')} ←{' '}
                              {String(certificate['valid_to'] ?? '')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                {Array.isArray(detail['application_documents']) &&
                (detail['application_documents'] as Row[]).length > 0 ? (
                  <div className="table-wrap">
                    <table className="data">
                      <thead>
                        <tr>
                          <th>المستند</th>
                          <th>النوع</th>
                          <th>التحقق</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(detail['application_documents'] as Row[]).map((document) => (
                          <tr key={String(document['id'])}>
                            <td>{String(document['document_title'] ?? '')}</td>
                            <td>{String(document['document_type_code'] ?? '')}</td>
                            <td>
                              <span
                                className={statusBadge(
                                  String(document['verification_status'] ?? ''),
                                )}
                              >
                                {String(document['verification_status'] ?? '')}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </section>

              <section className="card">
                <h2>إجراءات الطلب</h2>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="reg-reason">سبب الإجراء</label>
                    <input
                      id="reg-reason"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </div>
                </div>
                <p>
                  {selectedStatus === 'DRAFT' && can('registration.submit')
                    ? actionButton('تقديم الطلب', () =>
                        registrationApi.submit(
                          selectedId,
                          { reason },
                          newIdempotencyKey('registration-submit'),
                        ),
                      )
                    : null}{' '}
                  {['DRAFT', 'SUBMITTED'].includes(selectedStatus) &&
                  can('registration.update')
                    ? actionButton(
                        'إلغاء الطلب',
                        () =>
                          registrationApi.cancel(
                            selectedId,
                            { reason },
                            newIdempotencyKey('registration-cancel'),
                          ),
                        'btn secondary',
                      )
                    : null}{' '}
                  {['DRAFT', 'CANCELLED'].includes(selectedStatus) &&
                  can('registration.delete')
                    ? actionButton(
                        'حذف ناعم (إداري)',
                        () =>
                          registrationApi.remove(
                            selectedId,
                            { reason },
                            newIdempotencyKey('registration-delete'),
                          ),
                        'btn danger',
                      )
                    : null}{' '}
                  {selectedStatus === 'REGISTERED' && can('registration.approve')
                    ? actionButton('إغلاق التسجيل', () =>
                        registrationApi.close(
                          selectedId,
                          { reason },
                          newIdempotencyKey('registration-close'),
                        ),
                      )
                    : null}
                </p>
              </section>

              <section className="card">
                <h2>المراجعة والقرار</h2>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="reg-review-notes">ملاحظات المراجعة</label>
                    <input
                      id="reg-review-notes"
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="reg-review-decision">قرار المراجعة</label>
                    <select
                      id="reg-review-decision"
                      value={reviewDecision}
                      onChange={(e) => setReviewDecision(e.target.value)}
                    >
                      <option value="FORWARD">إحالة للاعتماد</option>
                      <option value="RETURN">إرجاع مسودة</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="reg-tech-outcome">نتيجة المراجعة الفنية</label>
                    <select
                      id="reg-tech-outcome"
                      value={technicalOutcome}
                      onChange={(e) => setTechnicalOutcome(e.target.value)}
                    >
                      <option value="RECOMMENDED">موصى بالاعتماد</option>
                      <option value="NOT_RECOMMENDED">غير موصى</option>
                      <option value="CONDITIONAL">مشروط</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="reg-tech-findings">نتائج المراجعة الفنية</label>
                    <input
                      id="reg-tech-findings"
                      value={technicalFindings}
                      onChange={(e) => setTechnicalFindings(e.target.value)}
                    />
                  </div>
                </div>
                <p>
                  {selectedStatus === 'SUBMITTED' && can('registration.review')
                    ? actionButton('تسجيل المراجعة', () =>
                        registrationApi.review(
                          selectedId,
                          {
                            notes: reviewNotes || 'مراجعة مستقلة',
                            decision: reviewDecision,
                          },
                          newIdempotencyKey('registration-review'),
                        ),
                      )
                    : null}{' '}
                  {selectedStatus === 'UNDER_REVIEW' && can('registration.review')
                    ? actionButton(
                        'تسجيل المراجعة الفنية',
                        () =>
                          registrationApi.recordTechnicalReview(
                            selectedId,
                            {
                              outcome: technicalOutcome,
                              findings: technicalFindings || 'لا ملاحظات جوهرية',
                            },
                            newIdempotencyKey('registration-technical-review'),
                          ),
                        'btn secondary',
                      )
                    : null}{' '}
                  {selectedStatus === 'UNDER_REVIEW' && can('registration.approve')
                    ? actionButton('اعتماد الطلب', () =>
                        registrationApi.approve(
                          selectedId,
                          { reason, conditions: conditions || undefined },
                          newIdempotencyKey('registration-approve'),
                        ),
                      )
                    : null}{' '}
                  {['SUBMITTED', 'UNDER_REVIEW'].includes(selectedStatus) &&
                  can('registration.approve')
                    ? actionButton(
                        'رفض الطلب',
                        () =>
                          registrationApi.reject(
                            selectedId,
                            { reason, conditions: conditions || undefined },
                            newIdempotencyKey('registration-reject'),
                          ),
                        'btn danger',
                      )
                    : null}
                </p>
              </section>

              <section className="card">
                <h2>الشهادة ومستندات الملف</h2>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="reg-valid-from">الصلاحية من</label>
                    <input
                      id="reg-valid-from"
                      type="date"
                      value={validFrom}
                      onChange={(e) => setValidFrom(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="reg-valid-to">الصلاحية إلى</label>
                    <input
                      id="reg-valid-to"
                      type="date"
                      value={validTo}
                      onChange={(e) => setValidTo(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="reg-conditions">الشروط</label>
                    <input
                      id="reg-conditions"
                      value={conditions}
                      onChange={(e) => setConditions(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="reg-doc-title">عنوان المستند</label>
                    <input
                      id="reg-doc-title"
                      value={documentTitle}
                      onChange={(e) => setDocumentTitle(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="reg-doc-type">نوع المستند</label>
                    <select
                      id="reg-doc-type"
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
                    <label htmlFor="reg-doc-no">رقم المستند</label>
                    <input
                      id="reg-doc-no"
                      dir="ltr"
                      value={documentNo}
                      onChange={(e) => setDocumentNo(e.target.value)}
                    />
                  </div>
                </div>
                <p>
                  {selectedStatus === 'APPROVED' && can('registration.approve')
                    ? actionButton('إصدار الشهادة', () =>
                        registrationApi.issueCertificate(
                          selectedId,
                          { validFrom, validTo, conditions: conditions || undefined },
                          newIdempotencyKey('registration-certificate'),
                        ),
                      )
                    : null}{' '}
                  {!['CANCELLED', 'REJECTED', 'CLOSED'].includes(selectedStatus) &&
                  can('registration.create')
                    ? actionButton(
                        'إرفاق مستند',
                        () =>
                          registrationApi.addDocument(
                            selectedId,
                            {
                              documentTypeCode,
                              documentNo: documentNo || undefined,
                              title: documentTitle || 'مستند تسجيل',
                            },
                            newIdempotencyKey('registration-document'),
                          ),
                        'btn secondary',
                      )
                    : null}
                </p>
              </section>
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'certificates' ? (
        <section className="card">
          <h2>شهادات التسجيل</h2>
          {loadError ? <ErrorState message={loadError} /> : null}
          {!loadError && certificates === null ? (
            <LoadingState label="جارٍ تحميل الشهادات…" />
          ) : null}
          {certificates && certificates.length === 0 ? (
            <EmptyState title="لا توجد شهادات تسجيل بعد." />
          ) : null}
          {certificates && certificates.length > 0 ? (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>رقم الشهادة</th>
                    <th>رقم الطلب</th>
                    <th>المنتج</th>
                    <th>الحالة</th>
                    <th>الصلاحية</th>
                    <th>الإجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {certificates.map((certificate) => (
                    <tr key={String(certificate['id'])}>
                      <td dir="ltr">{String(certificate['certificate_no'] ?? '')}</td>
                      <td dir="ltr">{String(certificate['application_no'] ?? '')}</td>
                      <td>{String(certificate['product_name'] ?? '')}</td>
                      <td>
                        <span
                          className={statusBadge(String(certificate['status'] ?? ''))}
                        >
                          {String(certificate['status'] ?? '')}
                        </span>
                      </td>
                      <td dir="ltr">
                        {String(certificate['valid_from'] ?? '')} ←{' '}
                        {String(certificate['valid_to'] ?? '')}
                      </td>
                      <td>
                        {String(certificate['status']) === 'ISSUED' &&
                        can('registration.approve')
                          ? actionButton(
                              'إلغاء الشهادة',
                              () =>
                                registrationApi.revokeCertificate(
                                  String(certificate['id'] ?? ''),
                                  { reason: 'إلغاء إداري مسبب للشهادة' },
                                  newIdempotencyKey('registration-certificate-revoke'),
                                ),
                              'btn danger',
                            )
                          : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === 'documents' ? (
        <section className="card">
          <h2>مستندات طلبات التسجيل</h2>
          {loadError ? <ErrorState message={loadError} /> : null}
          {!loadError && applicationDocuments === null ? (
            <LoadingState label="جارٍ تحميل المستندات…" />
          ) : null}
          {applicationDocuments && applicationDocuments.length === 0 ? (
            <EmptyState title="لا توجد مستندات بعد." />
          ) : null}
          {applicationDocuments && applicationDocuments.length > 0 ? (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>المستند</th>
                    <th>رقم الطلب</th>
                    <th>النوع</th>
                    <th>التحقق</th>
                    <th>الإجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {applicationDocuments.map((document) => (
                    <tr key={String(document['id'])}>
                      <td>{String(document['document_title'] ?? '')}</td>
                      <td dir="ltr">{String(document['application_no'] ?? '')}</td>
                      <td>{String(document['document_type_code'] ?? '')}</td>
                      <td>
                        <span
                          className={statusBadge(
                            String(document['verification_status'] ?? ''),
                          )}
                        >
                          {String(document['verification_status'] ?? '')}
                        </span>
                      </td>
                      <td>
                        {String(document['verification_status']) === 'PENDING' &&
                        can('registration.review')
                          ? actionButton(
                              'تحقق',
                              () =>
                                registrationApi.verifyDocument(
                                  String(document['id'] ?? ''),
                                  {
                                    decision: 'VERIFIED',
                                    notes: 'تم التحقق من المستند',
                                  },
                                  newIdempotencyKey('registration-document-verify'),
                                ),
                              'btn primary',
                              'تم التحقق من المستند',
                            )
                          : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === 'products' ? (
        <section className="card">
          <h2>منتجات البيانات المرجعية</h2>
          {loadError ? <ErrorState message={loadError} /> : null}
          {!loadError && products === null ? (
            <LoadingState label="جارٍ تحميل المنتجات…" />
          ) : null}
          {products && products.length === 0 ? (
            <EmptyState title="لا توجد منتجات بعد." />
          ) : null}
          {products && products.length > 0 ? (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>الاسم التجاري</th>
                    <th>الاسم العلمي</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((product) => (
                    <tr key={String(product['id'])}>
                      <td>{String(product['trade_name'] ?? '')}</td>
                      <td>{String(product['generic_display_name'] ?? '')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
