import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { loadSession, onAuthChange } from './api-client';

interface SessionState {
  /** True once the cold-start refresh probe has resolved (splash can hide). */
  ready: boolean;
  authed: boolean;
}

const SessionContext = createContext<SessionState>({ ready: false, authed: false });

/**
 * Holds auth state for the router gate. On mount it tries to restore a session
 * (rotate the stored refresh token), and it tracks live login/logout via the
 * api-client's auth events, so a failed refresh anywhere flips the app to login.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ ready: false, authed: false });

  useEffect(() => {
    const unsubscribe = onAuthChange((authed) => {
      setState({ ready: true, authed });
    });
    // 'offline' keeps the user signed in: a stored token the server has not
    // rejected is still a session; requests retry the rotation when back online.
    void loadSession().then((restored) =>
      setState({ ready: true, authed: restored !== 'signed-out' }),
    );
    return unsubscribe;
  }, []);

  return <SessionContext.Provider value={state}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  return useContext(SessionContext);
}
