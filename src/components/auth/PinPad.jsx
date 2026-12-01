import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Delete } from 'lucide-react';

/**
 * Teclado numérico táctil para PIN de 4 dígitos.
 * También acepta el teclado físico (dígitos, Backspace, Escape).
 */
export default function PinPad({ onComplete, error, disabled = false, onCancel }) {
  const [pin, setPin] = useState('');
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (pin.length !== 4) return undefined;
    const t = setTimeout(() => {
      onCompleteRef.current?.(pin);
      setPin('');
    }, 120);
    return () => clearTimeout(t);
  }, [pin]);

  const push = useCallback(
    (digit) => {
      if (disabled) return;
      setPin((prev) => (prev.length >= 4 ? prev : prev + digit));
    },
    [disabled]
  );

  const pop = useCallback(() => setPin((prev) => prev.slice(0, -1)), []);

  useEffect(() => {
    const handler = (e) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        push(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        pop();
      } else if (e.key === 'Escape' && onCancel) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [push, pop, onCancel]);

  return (
    <div className="space-y-4">
      <div className="flex justify-center gap-3">
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={`h-3.5 w-3.5 rounded-full border-2 transition-colors ${
              i < pin.length ? 'border-emerald-500 bg-emerald-500' : 'border-slate-300 bg-transparent'
            }`}
          />
        ))}
      </div>

      {error && <p className="text-center text-xs font-semibold text-rose-600">{error}</p>}

      <div className="mx-auto grid max-w-[260px] grid-cols-3 gap-2.5">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => push(d)}
            className="h-14 rounded-2xl bg-slate-100 text-xl font-bold text-slate-900 active:bg-slate-300"
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          onClick={onCancel}
          className="h-14 rounded-2xl text-xs font-semibold text-slate-500 active:bg-slate-100"
        >
          {onCancel ? 'Cancelar' : ''}
        </button>
        <button
          type="button"
          onClick={() => push('0')}
          className="h-14 rounded-2xl bg-slate-100 text-xl font-bold text-slate-900 active:bg-slate-300"
        >
          0
        </button>
        <button
          type="button"
          onClick={pop}
          aria-label="Borrar"
          className="flex h-14 items-center justify-center rounded-2xl text-slate-600 active:bg-slate-100"
        >
          <Delete className="h-6 w-6" />
        </button>
      </div>
    </div>
  );
}
