import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, Banknote, CreditCard, Layers, X } from 'lucide-react';
import { round2 } from '../../db/database';

const METODOS = [
  { id: 'efectivo', label: 'Efectivo', icon: Banknote },
  { id: 'tarjeta', label: 'Tarjeta', icon: CreditCard },
  { id: 'transferencia', label: 'Transferencia', icon: ArrowRightLeft },
  { id: 'mixto', label: 'Mixto', icon: Layers }
];

export default function PagoModal({ total, saldoFavor, moneda, isSaving, error, onCancel, onConfirm }) {
  const credito = saldoFavor?.monto || 0;
  const creditoAplicado = Math.min(credito, total);
  const excedente = round2(credito - creditoAplicado);
  const aPagar = round2(total - creditoAplicado);

  const [metodo, setMetodo] = useState('efectivo');
  const [recibido, setRecibido] = useState(aPagar.toFixed(2));
  const [mixto, setMixto] = useState({ efectivo: '', tarjeta: '', transferencia: '' });

  const recibidoNum = Number(recibido) || 0;
  const cambio = round2(recibidoNum - aPagar);
  const sumaMixto = round2(
    (Number(mixto.efectivo) || 0) + (Number(mixto.tarjeta) || 0) + (Number(mixto.transferencia) || 0)
  );

  const quickCash = useMemo(() => {
    const values = [aPagar, Math.ceil(aPagar / 10) * 10, Math.ceil(aPagar / 50) * 50, Math.ceil(aPagar / 100) * 100];
    return Array.from(new Set(values.map((v) => round2(v)))).filter((v) => v > 0);
  }, [aPagar]);

  let validationMsg = '';
  if (aPagar > 0) {
    if (metodo === 'efectivo' && recibidoNum < aPagar) validationMsg = 'El monto recibido es menor al total.';
    if (metodo === 'mixto' && Math.abs(sumaMixto - aPagar) > 0.009) {
      validationMsg = `La suma de pagos (${moneda}${sumaMixto.toFixed(2)}) debe ser ${moneda}${aPagar.toFixed(2)}.`;
    }
  }

  const handleConfirm = () => {
    if (validationMsg || isSaving) return;
    const pagos = { efectivo: 0, tarjeta: 0, transferencia: 0, credito: credito > 0 ? round2(credito) : 0 };

    if (aPagar === 0) {
      pagos.efectivo = -excedente; // diferencia devuelta en efectivo al cliente
      onConfirm({ metodo: credito > 0 ? 'credito' : 'efectivo', pagos, recibido: null, cambio: excedente });
      return;
    }

    if (metodo === 'mixto') {
      pagos.efectivo = round2(Number(mixto.efectivo) || 0);
      pagos.tarjeta = round2(Number(mixto.tarjeta) || 0);
      pagos.transferencia = round2(Number(mixto.transferencia) || 0);
    } else {
      pagos[metodo] = aPagar;
    }

    onConfirm({
      metodo,
      pagos,
      recibido: metodo === 'efectivo' ? recibidoNum : null,
      cambio: metodo === 'efectivo' ? cambio : 0
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-sm sm:items-center">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h3 className="text-sm font-bold text-slate-900">Cobrar venta</h3>
          <button type="button" onClick={onCancel} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100" aria-label="Cerrar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <div className="rounded-2xl bg-slate-900 p-4 text-center text-white">
            <p className="text-xs text-slate-400">Total a cobrar</p>
            <p className="text-3xl font-black tracking-tight">
              {moneda}
              {aPagar.toFixed(2)}
            </p>
            {credito > 0 && (
              <p className="mt-1 text-[11px] text-emerald-300">
                Total {moneda}
                {total.toFixed(2)} − saldo a favor {moneda}
                {creditoAplicado.toFixed(2)} ({saldoFavor.folio})
              </p>
            )}
          </div>

          {aPagar === 0 ? (
            <p className="rounded-xl bg-emerald-50 p-3 text-center text-xs font-semibold text-emerald-800">
              Cubierto con saldo a favor.
              {excedente > 0 && ` Devuelve ${moneda}${excedente.toFixed(2)} en efectivo al cliente.`}
            </p>
          ) : (
            <>
              <div className="grid grid-cols-4 gap-2">
                {METODOS.map((m) => {
                  const Icon = m.icon;
                  const active = metodo === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMetodo(m.id)}
                      className={`flex flex-col items-center gap-1 rounded-2xl border py-3 text-[11px] font-bold transition-colors ${
                        active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {metodo === 'efectivo' && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">Efectivo recibido</label>
                  <input
                    type="number"
                    step="0.01"
                    inputMode="decimal"
                    value={recibido}
                    onChange={(e) => setRecibido(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-lg font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {quickCash.map((v, i) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setRecibido(v.toFixed(2))}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 active:bg-slate-200"
                      >
                        {i === 0 ? 'Exacto' : `${moneda}${v}`}
                      </button>
                    ))}
                  </div>
                  <p className={`text-sm font-bold ${cambio >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                    Cambio: {moneda}
                    {Math.max(0, cambio).toFixed(2)}
                  </p>
                </div>
              )}

              {metodo === 'mixto' && (
                <div className="space-y-2">
                  {['efectivo', 'tarjeta', 'transferencia'].map((k) => (
                    <div key={k} className="flex items-center gap-2">
                      <span className="w-28 text-xs font-semibold capitalize text-slate-700">{k}</span>
                      <input
                        type="number"
                        step="0.01"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={mixto[k]}
                        onChange={(e) => setMixto((prev) => ({ ...prev, [k]: e.target.value }))}
                        className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold focus:border-slate-900 focus:bg-white focus:outline-none"
                      />
                    </div>
                  ))}
                  <p className="text-xs text-slate-500">
                    Suma: {moneda}
                    {sumaMixto.toFixed(2)} / {moneda}
                    {aPagar.toFixed(2)}
                  </p>
                </div>
              )}
            </>
          )}

          {(validationMsg || error) && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error || validationMsg}</p>
          )}

          <button
            type="button"
            onClick={handleConfirm}
            disabled={Boolean(validationMsg) || isSaving}
            className="w-full rounded-2xl bg-emerald-600 py-4 text-base font-black text-white shadow-sm disabled:opacity-40 active:bg-emerald-700"
          >
            {isSaving ? 'Registrando...' : 'Confirmar venta'}
          </button>
        </div>
      </div>
    </div>
  );
}
