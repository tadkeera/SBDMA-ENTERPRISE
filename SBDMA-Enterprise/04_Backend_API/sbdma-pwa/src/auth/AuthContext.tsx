import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  ActorDto,
  authApi,
  getStoredToken,
  LoginResult,
  meApi,
  setStoredToken,
} from '../api/client';

interface AuthContextValue {
  actor: ActorDto | null;
  token: string | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<LoginResult>;
  completeMfa: (
    mfaToken: string,
    code: string,
  ) => Promise<Extract<LoginResult, { status: 'SUCCESS' }>>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [actor, setActor] = useState<ActorDto | null>(null);
  const [loading, setLoading] = useState<boolean>(() => !!getStoredToken());

  const refresh = useCallback(async () => {
    if (!getStoredToken()) {
      setActor(null);
      setLoading(false);
      return;
    }
    try {
      const me = await meApi.me();
      setActor(me);
    } catch {
      setStoredToken(null);
      setToken(null);
      setActor(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(
    async (username: string, password: string): Promise<LoginResult> => {
      const result = await authApi.login(username, password);
      if (result.status === 'SUCCESS') {
        setStoredToken(result.accessToken);
        setToken(result.accessToken);
        await refresh();
      }
      return result;
    },
    [refresh],
  );

  const completeMfa = useCallback(
    async (mfaToken: string, code: string) => {
      const result = await authApi.completeMfa(mfaToken, code);
      setStoredToken(result.accessToken);
      setToken(result.accessToken);
      await refresh();
      return result;
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Local session is cleared regardless of network outcome.
    }
    setStoredToken(null);
    setToken(null);
    setActor(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ actor, token, loading, login, completeMfa, logout, refresh }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
