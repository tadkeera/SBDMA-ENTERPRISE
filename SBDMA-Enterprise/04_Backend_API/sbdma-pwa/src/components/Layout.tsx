import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { isDemoMode } from '../api/demo';
import { visibleNavItems } from '../lib/permissions';
import { formatNumber } from '../lib/format';

export function Footer() {
  return (
    <footer className="app-footer">
      <span>
        تطوير:{' '}
        <a
          href="https://link.gettap.co/tadkrah"
          target="_blank"
          rel="noopener noreferrer"
        >
          تذكرة للحلول البرمجية
        </a>
      </span>
    </footer>
  );
}

export function Layout() {
  const { actor, logout } = useAuth();
  const items = visibleNavItems(actor);
  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <strong>SBDMA</strong>
          <span>الهيئة العليا للأدوية والمستلزمات الطبية</span>
        </div>
        <nav aria-label="التنقل الرئيسي">
          {items.map((item) => (
            <NavLink
              key={item.key}
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                isActive ? 'nav-link active' : 'nav-link'
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="main-col">
        {isDemoMode() ? (
          <div className="demo-banner" role="note">
            نسخة عرض تجريبي على GitHub Pages — جميع البيانات اصطناعية ولا يوجد
            اتصال بخادم إنتاجي. للتشغيل الحقيقي شغّل الخلفية محلياً.
          </div>
        ) : null}
        <header className="topbar">
          <span className="topbar-title">منظومة الرقابة الدوائية الموحدة</span>
          <span className="topbar-user">
            {actor ? `المستخدم ${actor.userId.slice(0, 8)}…` : ''}
            {actor
              ? ` · صلاحيات فعالة: ${formatNumber(actor.permissions.length)}`
              : ''}
          </span>
          <button
            type="button"
            className="btn secondary"
            onClick={() => void logout()}
          >
            تسجيل الخروج
          </button>
        </header>
        <main className="content">
          <Outlet />
        </main>
        <Footer />
      </div>
    </div>
  );
}
