import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { LoadingState } from '../components/States';
import { formatNumber } from '../lib/format';
import { visibleNavItems } from '../lib/permissions';

export function DashboardPage() {
  const { actor, loading } = useAuth();
  if (loading) return <LoadingState label="جارٍ تحميل لوحة المتابعة…" />;
  if (!actor) return null;
  const items = visibleNavItems(actor).filter((i) => i.path !== '/');
  return (
    <>
      <h1>لوحة المتابعة</h1>
      <p>مرحباً بك في منظومة SBDMA. تظهر لك الأقسام التي تملك صلاحية الوصول إليها وفق مصفوفة الأدوار الحالية.</p>
      <div className="card">
        <h2>بيانات المستخدم</h2>
        <div className="grid">
          <div>
            <strong>معرّف المستخدم</strong>
            <div dir="ltr" style={{ textAlign: 'start' }}>{actor.userId}</div>
          </div>
          <div>
            <strong>معرّف الموظف</strong>
            <div dir="ltr" style={{ textAlign: 'start' }}>{actor.staffId}</div>
          </div>
          <div>
            <strong>عدد الصلاحيات الفعالة</strong>
            <div>{formatNumber(actor.permissions.length)}</div>
          </div>
        </div>
        <p>
          <span className="badge ok">مصفوفة الأدوار v1.0 — APPROVED</span>{' '}
          معتمدة كخط أساس تشغيلي بقرار مالك المشروع (2026-12-11)؛ يبقى الاعتماد القانوني النهائي للمراجعة المختصة.
        </p>
      </div>
      <div className="card">
        <h2>الأقسام المتاحة لك</h2>
        {items.length === 0 ? (
          <p>لا توجد أقسام متاحة لحسابك حالياً. راجع مسؤول حسابات المستخدمين.</p>
        ) : (
          <div className="grid">
            {items.map((item) => (
              <Link key={item.key} to={item.path} className="card" style={{ textDecoration: 'none', color: 'inherit', marginBottom: 0 }}>
                <strong>{item.label}</strong>
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
