import { FormEvent, useEffect, useState } from 'react';
import { securityApi } from '../api/client';
import { EmptyState, ErrorState, errorMessage, LoadingState } from '../components/States';
import { formatNumber } from '../lib/format';

type Row = Record<string, unknown>;

export function SecurityAdminPage() {
  const [users, setUsers] = useState<Row[] | null>(null);
  const [roles, setRoles] = useState<Row[] | null>(null);
  const [screens, setScreens] = useState<Row[] | null>(null);
  const [versions, setVersions] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [staffId, setStaffId] = useState('');
  const [initialPassword, setInitialPassword] = useState('');
  const [assignRoleId, setAssignRoleId] = useState('');
  const [effectiveUserId, setEffectiveUserId] = useState('');
  const [effective, setEffective] = useState<Row | null>(null);
  const [permRoleId, setPermRoleId] = useState('');
  const [permCodes, setPermCodes] = useState('');

  async function load() {
    setLoadError(null);
    try {
      const [u, r, s, v] = await Promise.all([
        securityApi.listUsers(),
        securityApi.listRoles(),
        securityApi.matrixScreens(),
        securityApi.matrixVersions(),
      ]);
      setUsers(u as Row[]);
      setRoles(r as Row[]);
      setScreens(s as Row[]);
      setVersions(v as Row[]);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function run(event: FormEvent, action: () => Promise<string>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      setNotice(await action());
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (loadError) {
    return (<><h1>إدارة الأمن</h1><ErrorState message={loadError} onRetry={() => void load()} /></>);
  }
  if (users === null || roles === null) {
    return (<><h1>إدارة الأمن</h1><LoadingState /></>);
  }

  return (
    <>
      <h1>إدارة الأمن والأدوار</h1>
      {notice ? <p role="status"><span className="badge ok">{notice}</span></p> : null}
      {error ? <p role="alert"><span className="badge err">{error}</span></p> : null}

      <section className="card">
        <h2>المستخدمون المحليون</h2>
        {users.length === 0 ? (
          <EmptyState title="لا يوجد مستخدمون" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>اسم المستخدم</th><th>الاسم</th><th>الحالة</th><th>تغيير إجباري</th><th>MFA</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={String(u['id'])}>
                    <td dir="ltr">{String(u['username'] ?? '—')}</td>
                    <td>{String(u['display_name'] ?? '—')}</td>
                    <td><span className="badge">{String(u['account_status'] ?? '—')}</span></td>
                    <td>{u['must_change_password'] ? 'نعم' : 'لا'}</td>
                    <td>{u['mfa_enabled'] ? 'مفعّل' : 'غير مفعّل'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>إنشاء مستخدم محلي</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await securityApi.createUser({
            username,
            displayName,
            staffId,
            initialPassword,
            assignments: assignRoleId ? [{ roleId: assignRoleId, grantReason: 'phase7 admin screen' }] : undefined,
          });
          return `تم إنشاء المستخدم: ${String((res as { userId?: unknown }).userId ?? '')}`;
        })}>
          <div className="form-grid">
            <div className="field"><label htmlFor="sa-username">اسم المستخدم</label><input id="sa-username" dir="ltr" required value={username} onChange={(e) => setUsername(e.target.value)} /></div>
            <div className="field"><label htmlFor="sa-display">الاسم المعروض</label><input id="sa-display" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} /></div>
            <div className="field"><label htmlFor="sa-staff">معرّف الموظف</label><input id="sa-staff" dir="ltr" required value={staffId} onChange={(e) => setStaffId(e.target.value)} /></div>
            <div className="field"><label htmlFor="sa-pass">كلمة المرور الأولية</label><input id="sa-pass" type="password" dir="ltr" required value={initialPassword} onChange={(e) => setInitialPassword(e.target.value)} /></div>
            <div className="field">
              <label htmlFor="sa-role">الدور الأول (اختياري)</label>
              <select id="sa-role" value={assignRoleId} onChange={(e) => setAssignRoleId(e.target.value)}>
                <option value="">بدون دور</option>
                {roles.map((r) => (
                  <option key={String(r['id'])} value={String(r['id'])}>{String(r['role_code'] ?? r['id'])}</option>
                ))}
              </select>
            </div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>إنشاء المستخدم</button>
        </form>
      </section>

      <section className="card">
        <h2>الصلاحيات الفعالة لمستخدم</h2>
        <form onSubmit={(e) => void run(e, async () => {
          const res = await securityApi.effectivePermissions(effectiveUserId);
          setEffective(res as Row);
          return 'تم تحميل الصلاحيات الفعالة';
        })}>
          <div className="field"><label htmlFor="sa-eff">معرّف المستخدم</label><input id="sa-eff" dir="ltr" required value={effectiveUserId} onChange={(e) => setEffectiveUserId(e.target.value)} /></div>
          <button type="submit" className="btn secondary" disabled={busy}>عرض الفعالة</button>
        </form>
        {effective ? (
          <div style={{ marginTop: 12 }}>
            <div className="chips">
              {Array.isArray(effective['permissions'])
                ? (effective['permissions'] as string[]).map((p) => (
                    <span key={p} className="badge" dir="ltr">{p}</span>
                  ))
                : null}
            </div>
            <p>عدد الصلاحيات: {formatNumber(Array.isArray(effective['permissions']) ? (effective['permissions'] as unknown[]).length : 0)}</p>
          </div>
        ) : null}
      </section>

      <section className="card">
        <h2>الأدوار</h2>
        {roles.length === 0 ? (
          <EmptyState title="لا توجد أدوار" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>الرمز</th><th>الاسم</th><th>الوصف/الحالة</th><th>الصلاحيات</th></tr></thead>
              <tbody>
                {roles.map((r) => (
                  <tr key={String(r['id'])}>
                    <td dir="ltr">{String(r['role_code'] ?? '—')}</td>
                    <td>{String(r['role_name_ar'] ?? '—')}</td>
                    <td>{String(r['role_name_en'] ?? '—')}</td>
                    <td>{formatNumber(r['permission_count'] as number | string | null)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <form onSubmit={(e) => void run(e, async () => {
          const codes = permCodes.split(',').map((s) => s.trim()).filter(Boolean);
          await securityApi.setRolePermissions(permRoleId, { permissionCodes: codes });
          return 'تم تحديث صلاحيات الدور';
        })}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="sa-perm-role">الدور</label>
              <select id="sa-perm-role" required value={permRoleId} onChange={(e) => setPermRoleId(e.target.value)}>
                <option value="">اختر دوراً</option>
                {roles.map((r) => (
                  <option key={String(r['id'])} value={String(r['id'])}>{String(r['role_code'] ?? r['id'])}</option>
                ))}
              </select>
            </div>
            <div className="field"><label htmlFor="sa-perm-codes">رموز الصلاحيات (بفاصلة)</label><input id="sa-perm-codes" dir="ltr" required value={permCodes} onChange={(e) => setPermCodes(e.target.value)} /></div>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>حفظ صلاحيات الدور</button>
        </form>
      </section>

      <section className="card">
        <h2>كتالوج الشاشات ونسخ المصفوفة</h2>
        <p>الشاشات المعرفة: {formatNumber(screens?.length ?? 0)}</p>
        {versions && versions.length > 0 ? (
          <div className="chips">
            {versions.map((v, i) => (
              <span key={i} className="badge warn">{String(v['version'] ?? '')}: {String(v['status'] ?? '')}</span>
            ))}
          </div>
        ) : null}
        <p>ظهور الشاشات في التنقل يعتمد على صلاحيات حسابك الفعلية؛ القرار النهائي دائماً للخادم.</p>
      </section>
    </>
  );
}
