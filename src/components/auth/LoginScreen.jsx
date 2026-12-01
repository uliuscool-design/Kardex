import React, { useState } from 'react';
import { ArrowLeft, Lock, UserCircle2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ROLES } from '../../utils/security';
import PinPad from './PinPad';

const DEFAULT_PINS = { admin: '1234', almacen: '2222', cajero: '3333' };

export default function LoginScreen() {
  const { usuarios, login, negocio, locked, currentUser } = useAuth();
  const [selectedId, setSelectedId] = useState(locked && currentUser ? currentUser.id : null);
  const [error, setError] = useState('');

  const activos = (usuarios || []).filter((u) => u.activo);
  const selected = activos.find((u) => u.id === selectedId) || null;
  const showDefaultHint = activos.some((u) => u.pin_por_defecto);

  const handleComplete = async (pin) => {
    const ok = await login(selectedId, pin);
    if (!ok) {
      setError('PIN incorrecto');
      if (navigator.vibrate) navigator.vibrate([80, 50, 80]);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-slate-900 text-white">
      <div className="px-6 pb-6 pt-12 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/20">
          <Lock className="h-7 w-7 text-emerald-400" />
        </div>
        <h1 className="text-xl font-bold">{negocio?.nombre || 'Kardex'}</h1>
        <p className="mt-1 text-xs text-slate-400">
          {locked ? 'Sesión bloqueada por inactividad' : 'Selecciona tu usuario e ingresa tu PIN'}
        </p>
      </div>

      <div className="flex-1 rounded-t-3xl bg-white px-5 pb-8 pt-6 text-slate-900">
        {!selected ? (
          <div className="space-y-2.5">
            {activos.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => {
                  setSelectedId(u.id);
                  setError('');
                }}
                className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-left active:bg-slate-100"
              >
                <UserCircle2 className="h-9 w-9 text-slate-400" />
                <div className="flex-1">
                  <p className="text-sm font-bold">{u.nombre}</p>
                  <p className="text-xs text-slate-500">{ROLES[u.rol]?.label || u.rol}</p>
                </div>
                {u.pin_por_defecto && (
                  <span className="rounded-lg bg-slate-200 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                    PIN {DEFAULT_PINS[u.rol]}
                  </span>
                )}
              </button>
            ))}
            {showDefaultHint && (
              <p className="pt-2 text-center text-[11px] text-slate-400">
                PIN por defecto visibles hasta que el Admin los cambie en Más → Configuración.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex items-center gap-2">
              {!locked && (
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="rounded-xl border border-slate-200 p-2 text-slate-600"
                  aria-label="Volver"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <div>
                <p className="text-sm font-bold">{selected.nombre}</p>
                <p className="text-xs text-slate-500">{ROLES[selected.rol]?.label}</p>
              </div>
              {locked && (
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="ml-auto text-xs font-semibold text-slate-500 underline"
                >
                  Otro usuario
                </button>
              )}
            </div>
            <PinPad key={selected.id} onComplete={handleComplete} error={error} />
          </div>
        )}
      </div>
    </div>
  );
}
