import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import PinPad from './PinPad';
import { verifyPin } from '../../utils/security';

/** Modal que solicita el PIN de cualquier Admin activo para autorizar una acción. */
export default function AdminPinPrompt({ reason, usuarios, onResult }) {
  const [error, setError] = useState('');

  const handleComplete = (pin) => {
    const admin = usuarios.find((u) => u.rol === 'admin' && u.activo && verifyPin(u, pin));
    if (admin) {
      onResult({ ok: true, admin });
    } else {
      setError('PIN de Admin incorrecto');
      if (navigator.vibrate) navigator.vibrate([80, 50, 80]);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/80 p-2 backdrop-blur-sm sm:items-center">
      <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl">
        <div className="mb-4 text-center">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100">
            <ShieldCheck className="h-6 w-6 text-amber-600" />
          </div>
          <h3 className="text-base font-bold text-slate-900">Autorización de Admin</h3>
          <p className="mt-1 text-xs text-slate-500">{reason || 'Esta acción requiere el PIN del Admin.'}</p>
        </div>
        <PinPad
          onComplete={handleComplete}
          error={error}
          onCancel={() => onResult({ ok: false, admin: null })}
        />
      </div>
    </div>
  );
}
