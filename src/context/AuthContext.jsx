import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { DEFAULT_NEGOCIO } from '../db/seed';
import { verifyPin } from '../utils/security';
import { logAudit } from '../utils/audit';
import AdminPinPrompt from '../components/auth/AdminPinPrompt';

const AuthContext = createContext(null);
const SESSION_KEY = 'pos_zapateria_session_user';
const INACTIVITY_MS = 10 * 60 * 1000; // cierre por inactividad: 10 minutos

export function AuthProvider({ children }) {
  const usuarios = useLiveQuery(() => db.usuarios.toArray(), []);
  const negocioRow = useLiveQuery(() => db.configuracion.get('negocio'), []);

  const [currentUserId, setCurrentUserId] = useState(
    () => Number(localStorage.getItem(SESSION_KEY)) || null
  );
  const [locked, setLocked] = useState(false);
  const [authRequest, setAuthRequest] = useState(null);
  const timerRef = useRef(null);

  const currentUser = useMemo(
    () => (usuarios || []).find((u) => u.id === currentUserId && u.activo) || null,
    [usuarios, currentUserId]
  );

  const negocio = useMemo(
    () => ({
      ...DEFAULT_NEGOCIO,
      ...(negocioRow || {}),
      modulos: { ...DEFAULT_NEGOCIO.modulos, ...(negocioRow?.modulos || {}) }
    }),
    [negocioRow]
  );

  const isAdmin = currentUser?.rol === 'admin';

  const login = useCallback(
    async (userId, pin) => {
      const user = (usuarios || []).find((u) => u.id === userId && u.activo);
      if (!user || !verifyPin(user, pin)) return false;
      localStorage.setItem(SESSION_KEY, String(user.id));
      setCurrentUserId(user.id);
      setLocked(false);
      await logAudit({ usuario: user, accion: 'login', entidad: 'usuario', entidadId: user.id });
      return true;
    },
    [usuarios]
  );

  const logout = useCallback(async () => {
    if (currentUser) {
      await logAudit({ usuario: currentUser, accion: 'logout', entidad: 'usuario', entidadId: currentUser.id });
    }
    localStorage.removeItem(SESSION_KEY);
    setCurrentUserId(null);
    setLocked(false);
  }, [currentUser]);

  const lock = useCallback(() => setLocked(true), []);

  /**
   * Solicita autorización de un Admin. Si el usuario activo es Admin, se autoriza directo.
   * Devuelve { ok: boolean, admin: usuario | null }.
   */
  const requestAdminAuth = useCallback(
    (reason) => {
      if (currentUser?.rol === 'admin') {
        return Promise.resolve({ ok: true, admin: currentUser });
      }
      return new Promise((resolve) => setAuthRequest({ reason, resolve }));
    },
    [currentUser]
  );

  const finishAuthRequest = useCallback(
    (result) => {
      authRequest?.resolve(result);
      setAuthRequest(null);
    },
    [authRequest]
  );

  // Cierre de sesión por inactividad
  useEffect(() => {
    if (!currentUser || locked) return undefined;

    const reset = () => {
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setLocked(true);
        logAudit({ usuario: currentUser, accion: 'bloqueo_inactividad', entidad: 'usuario', entidadId: currentUser.id });
      }, INACTIVITY_MS);
    };

    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(timerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, [currentUser, locked]);

  const value = useMemo(
    () => ({
      usuarios,
      negocio,
      modulos: negocio.modulos,
      moneda: negocio.moneda || '$',
      currentUser,
      isAdmin,
      canSeeCosts: isAdmin,
      locked,
      login,
      logout,
      lock,
      requestAdminAuth,
      isAuthPromptOpen: Boolean(authRequest)
    }),
    [usuarios, negocio, currentUser, isAdmin, locked, login, logout, lock, requestAdminAuth, authRequest]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {authRequest && (
        <AdminPinPrompt
          reason={authRequest.reason}
          usuarios={usuarios || []}
          onResult={finishAuthRequest}
        />
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
