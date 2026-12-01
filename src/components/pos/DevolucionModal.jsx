import React, { useState } from 'react';
import { Undo2, X } from 'lucide-react';
import { round2, round3 } from '../../db/database';
import { useAuth } from '../../context/AuthContext';
import { registrarDevolucion } from '../../utils/ventas';
import { logAudit } from '../../utils/audit';

export default function DevolucionModal({ venta, onClose, onDone }) {
  const { currentUser, requestAdminAuth, moneda } = useAuth();
  const [cantidades, setCantidades] = useState({});
  const [destino, setDestino] = useState('stock');
  const [tipo, setTipo] = useState('reembolso');
  const [metodo, setMetodo] = useState(
    ['tarjeta', 'transferencia'].includes(venta.metodo_pago) ? venta.metodo_pago : 'efectivo'
  );
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const lineas = venta.detalles.map((d) => {
    const max = round3(d.cantidad - (d.cantidad_devuelta || 0));
    const unit = d.cantidad > 0 ? (d.precio_unitario * d.cantidad - (d.descuento || 0)) / d.cantidad : 0;
    return { ...d, max, unit };
  });

  const monto = round2(lineas.reduce((s, l) => s + l.unit * (Number(cantidades[l.id]) || 0), 0));

  const handleSubmit = async () => {
    setError('');
    if (!motivo.trim()) {
      setError('Indica el motivo de la devolución o cambio.');
      return;
    }
    if (monto <= 0 && !lineas.some((l) => Number(cantidades[l.id]) > 0)) {
      setError('Selecciona al menos una unidad a devolver.');
      return;
    }

    const auth = await requestAdminAuth(
      `Autorizar ${tipo === 'cambio' ? 'cambio' : 'devolución'} de ${moneda}${monto.toFixed(2)} en ${venta.folio}`
    );
    if (!auth.ok) {
      setError('Operación no autorizada.');
      return;
    }

    setIsSaving(true);
    try {
      const result = await registrarDevolucion({
        ventaId: venta.id,
        lineas: lineas.map((l) => ({ detalleId: l.id, cantidad: Number(cantidades[l.id]) || 0 })),
        destino,
        tipo,
        metodoReembolso: metodo,
        motivo: motivo.trim(),
        usuario: currentUser,
        autorizadoPor: auth.admin
      });
      await logAudit({
        usuario: currentUser,
        accion: 'devolucion_venta',
        entidad: 'venta',
        entidadId: venta.id,
        antes: { estado: venta.estado },
        despues: { estado: result.estado, monto: result.monto, destino, tipo },
        autorizadoPor: auth.admin,
        detalle: `${venta.folio}: ${motivo.trim()}`
      });
      onDone({ ...result, tipo });
    } catch (err) {
      setError(err?.message || 'No se pudo registrar la devolución.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-sm sm:items-center">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white shadow-2xl">
        <div className="sticky top-0 flex items-center justify-between border-b border-slate-100 bg-white px-4 py-3">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Undo2 className="h-4 w-4 text-amber-600" />
            Devolución / Cambio · {venta.folio}
          </h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100" aria-label="Cerrar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <div className="space-y-2">
            {lineas.map((l) => (
              <div key={l.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-slate-900">{l.sku_codigo}</p>
                  <p className="text-[11px] text-slate-500">
                    T{l.talla} · {l.color} · {moneda}
                    {l.unit.toFixed(2)} c/u · quedan {l.max}
                  </p>
                </div>
                <input
                  type="number"
                  min="0"
                  max={l.max}
                  step="1"
                  disabled={l.max <= 0}
                  value={cantidades[l.id] ?? ''}
                  placeholder="0"
                  onChange={(e) => {
                    const v = Math.min(l.max, Math.max(0, Number(e.target.value) || 0));
                    setCantidades((prev) => ({ ...prev, [l.id]: v }));
                  }}
                  className="w-16 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-center text-sm font-bold disabled:opacity-40"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {[
              { id: 'reembolso', label: 'Devolver dinero' },
              { id: 'cambio', label: 'Cambio de producto' }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTipo(t.id)}
                className={`rounded-xl border py-2 text-xs font-bold ${
                  tipo === t.id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 text-slate-700'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tipo === 'reembolso' ? (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Reembolsar por</label>
              <select
                value={metodo}
                onChange={(e) => setMetodo(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
              >
                <option value="efectivo">Efectivo</option>
                <option value="tarjeta">Tarjeta</option>
                <option value="transferencia">Transferencia</option>
              </select>
            </div>
          ) : (
            <p className="rounded-xl bg-sky-50 p-2.5 text-[11px] text-sky-800">
              El monto quedará como <strong>saldo a favor</strong> y se aplicará automáticamente a la nueva venta en Caja.
            </p>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Destino del producto devuelto</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDestino('stock')}
                className={`rounded-xl border px-2 py-2 text-[11px] font-bold ${
                  destino === 'stock' ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-200 text-slate-600'
                }`}
              >
                Buen estado → stock vendible
              </button>
              <button
                type="button"
                onClick={() => setDestino('cuarentena')}
                className={`rounded-xl border px-2 py-2 text-[11px] font-bold ${
                  destino === 'cuarentena' ? 'border-rose-600 bg-rose-50 text-rose-800' : 'border-slate-200 text-slate-600'
                }`}
              >
                Defectuoso → cuarentena
              </button>
            </div>
          </div>

          <textarea
            rows={2}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Motivo (ej. no le quedó la talla, costura abierta)"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-slate-900 focus:bg-white focus:outline-none"
          />

          {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>}

          <button
            type="button"
            disabled={isSaving}
            onClick={handleSubmit}
            className="w-full rounded-2xl bg-amber-500 py-3 text-sm font-black text-slate-950 disabled:opacity-50"
          >
            {isSaving
              ? 'Registrando...'
              : `${tipo === 'cambio' ? 'Generar saldo a favor' : 'Reembolsar'} ${moneda}${monto.toFixed(2)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
