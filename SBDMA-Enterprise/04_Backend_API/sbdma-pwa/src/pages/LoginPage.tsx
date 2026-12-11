import { FormEvent, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { isDemoMode } from '../api/demo';
import { useAuth } from '../auth/AuthContext';
import { Footer } from '../components/Layout';
import { errorMessage } from '../components/States';

export function LoginPage() {
  const { token, login, completeMfa } = useAuth();
  const demo = isDemoMode();
  const [username, setUsername] = useState(demo ? 'demo' : '');
  const [password, setPassword] = useState(demo ? 'demo' : '');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (token) return <Navigate to="/" replace />;

  async function onLogin(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await login(username, password);
      if (result.status === 'MFA_REQUIRED') {
        setMfaToken(result.mfaToken);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function onMfa(event: FormEvent) {
    event.preventDefault();
    if (!mfaToken) return;
    setError(null);
    setBusy(true);
    try {
      await completeMfa(mfaToken, mfaCode);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-brand">
          <strong>SBDMA</strong>
          <span>الهيئة العليا للأدوية والمستلزمات الطبية</span>
        </div>
        {demo ? (
          <div className="demo-hint" role="note">
            نسخة العرض التجريبي على GitHub Pages — بيانات اصطناعية بالكامل.
            الدخول: <b dir="ltr">demo / demo</b>
          </div>
        ) : null}
        {error ? (
          <div className="state error" role="alert" style={{ padding: '10px 0' }}>
            <p>{error}</p>
          </div>
        ) : null}
        {!mfaToken ? (
          <form onSubmit={onLogin}>
            <div className="field">
              <label htmlFor="username">اسم المستخدم</label>
              <input
                id="username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="password">كلمة المرور</label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn primary" style={{ width: '100%' }} disabled={busy}>
              {busy ? 'جارٍ الدخول…' : 'دخول'}
            </button>
          </form>
        ) : (
          <form onSubmit={onMfa}>
            <p>تم التحقق من كلمة المرور. أدخل رمز التحقق الثنائي (TOTP):</p>
            <div className="field">
              <label htmlFor="mfa-code">رمز التحقق</label>
              <input
                id="mfa-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn primary" style={{ width: '100%' }} disabled={busy}>
              {busy ? 'جارٍ التحقق…' : 'تأكيد الرمز'}
            </button>
          </form>
        )}
        <Footer />
      </div>
    </div>
  );
}
