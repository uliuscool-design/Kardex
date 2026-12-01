import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Boxes,
  Lock,
  LogOut,
  PackageCheck,
  ShieldAlert,
  ShoppingCart,
  WifiOff
} from 'lucide-react';
import { seedDatabaseIfEmpty, seedSystemDefaults } from './db/seed';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ROLES } from './utils/security';
import LoginScreen from './components/auth/LoginScreen';

const RecepcionView = lazy(() => import('./components/RecepcionView'));
const InventarioView = lazy(() => import('./components/InventarioView'));
const PosView = lazy(() => import('./components/pos/PosView'));
const CuarentenaView = lazy(() => import('./components/CuarentenaView'));
const MasView = lazy(() => import('./components/mas/MasView'));

const ALL_TABS = [
  { id: 'recepcion', label: 'Recepción', icon: PackageCheck, roles: ['admin', 'almacen'], Component: RecepcionView },
  { id: 'inventario', label: 'Inventario', icon: Boxes, roles: ['admin', 'almacen', 'cajero'], Component: InventarioView },
  { id: 'caja', label: 'Caja', icon: ShoppingCart, roles: ['admin', 'cajero'], Component: PosView },
  { id: 'cuarentena', label: 'Cuarentena', icon: ShieldAlert, roles: ['admin', 'almacen'], Component: CuarentenaView },
  { id: 'mas', label: 'Reportes', icon: BarChart3, roles: ['admin', 'almacen', 'cajero'], Component: MasView }
];

export default function App() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    seedDatabaseIfEmpty()
      .then(() => seedSystemDefaults())
      .catch((err) => {
        const msg = err?.message || (typeof err === 'string' ? err : JSON.stringify(err));
        console.error('Error al inicializar la base local:', msg);
      })
      .finally(() => setReady(true));
  }, []);

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Inicializando base local IndexedDB...
      </div>
    );
  }

  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}

function Shell() {
  const { usuarios, currentUser, locked, logout, lock, negocio } = useAuth();
  const [activeTab, setActiveTab] = useState(null);

  const tabs = useMemo(
    () => (currentUser ? ALL_TABS.filter((t) => t.roles.includes(currentUser.rol)) : []),
    [currentUser]
  );

  useEffect(() => {
    if (tabs.length > 0 && !tabs.some((t) => t.id === activeTab)) {
      setActiveTab(currentUser?.rol === 'cajero' ? 'caja' : tabs[0].id);
    }
  }, [tabs, activeTab, currentUser]);

  if (!usuarios) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Cargando usuarios...
      </div>
    );
  }

  if (!currentUser || locked) return <LoginScreen />;

  const current = tabs.find((t) => t.id === activeTab);
  const ActiveComponent = current?.Component;
  const role = ROLES[currentUser.rol];

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-slate-50">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-900 px-4 py-2.5 text-white">
        <div className="min-w-0">
          <h1 className="truncate text-sm font-bold tracking-tight">{negocio.nombre}</h1>
          <p className="flex items-center gap-1 text-[10px] text-slate-400">
            <WifiOff className="h-3 w-3 text-emerald-400" />
            Offline-first · {negocio.rubro}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="text-right">
            <p className="text-xs font-semibold leading-tight">{currentUser.nombre}</p>
            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${role?.color}`}>
              {role?.short}
            </span>
          </div>
          <button
            type="button"
            onClick={lock}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Bloquear"
            title="Bloquear"
          >
            <Lock className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={logout}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Cambiar usuario"
            title="Cambiar usuario"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main className="flex-1 pb-24">
        <Suspense fallback={<div className="p-8 text-center text-sm text-slate-500">Cargando módulo...</div>}>
          {ActiveComponent && <ActiveComponent key={current.id} />}
        </Suspense>
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-30 mx-auto max-w-md border-t border-slate-200 bg-white/95 backdrop-blur">
        <div className="grid" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-semibold transition-colors ${
                  isActive ? 'text-slate-900' : 'text-slate-400 hover:text-slate-600'
                }`}
              >
                <Icon className={`h-5 w-5 ${isActive ? 'stroke-[2.5]' : 'stroke-2'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
