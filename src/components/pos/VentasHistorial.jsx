import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Ban, ChevronDown, ChevronUp, Receipt, Undo2 } from 'lucide-react';
import { db, toLocalDateKey } from '../../db/database';
import { useAuth } from '../../context/AuthContext';
import { anularVenta, ESTADOS_VENTA, METODOS_PAGO } from '../../utils/ventas';
import { logAudit } from '../../utils/audit';
import DevolucionModal from './DevolucionModal';

export default function VentasHistorial({ onCambio, onVerTicket }) {
  const { currentUser, requestAdminAuth, moneda, canSeeCosts } = useAuth();
  const [filtro, setFiltro] = useState('hoy');
  const [expanded, setExpanded] = useState(null);
  const [anulando, setAnulando] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [devolucionVenta, setDevolucionVenta] = useState(null);
  const [msg, setMsg] = useState(null);

  const ventas = useLiveQuery(async () => {
    const list = await db.ventas.orderBy('fecha').reverse().limit(300).toArray();
    const ids = list.map((v) => v.id);
    const detalles = ids.length ? await db.venta_detalles.where('venta_id').anyOf(ids).toArray() : [];
    return list.map((v) => ({ ...v, detalles: detalles.filter((d) => d.venta_id === v.id) }));
  }, []);

  const hoy = toLocalDateKey(new Date());
  const visibles = useMemo(
    () => (ventas || []).filter((v) => filtro === 'todas' || toLocalDateKey(v.fecha) === hoy),
    [ventas, filtro, hoy]
  );

  const totalVisible = visibles.filter((v) => v.estado !== 'anulada').reduce((s, v) => s + v.total, 0);

  const handleAnular = async (venta) => {
    if (!motivo.trim()) {
      setMsg({ type: 'error', text: 'Escribe el motivo de la anulación.' });
      return;
    }
    const auth = await requestAdminAuth(`Autorizar anulación de ${venta.folio} por ${moneda}${venta.total.toFixed(2)}`);
    if (!auth.ok) {
      setMsg({ type: 'error', text: 'Anulación no autorizada.' });
      return;
    }
    try {
      await anularVenta({ ventaId: venta.id, motivo: motivo.trim(), usuario: currentUser, autorizadoPor: auth.admin });
      await logAudit({
        usuario: currentUser,
        accion: 'anulacion_venta',
        entidad: 'venta',
        entidadId: venta.id,
        antes: { estado: venta.estado, total: venta.total },
        despues: { estado: 'anulada' },
        autorizadoPor: auth.admin,
        detalle: `${venta.folio}: ${motivo.trim()}`
      });
      setMsg({ type: 'ok', text: `${venta.folio} anulada. El stock regresó al inventario (registro conservado).` });
      setAnulando(null);
      setMotivo('');
    } catch (err) {
      setMsg({ type: 'error', text: err?.message || 'No se pudo anular.' });
    }
  };

  if (!ventas) return <div className="p-4 text-center text-sm text-slate-500">Cargando ventas...</div>;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {[
            { id: 'hoy', label: 'Hoy' },
            { id: 'todas', label: 'Recientes' }
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFiltro(f.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                filtro === f.id ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <span className="text-xs font-bold text-slate-700">
          {visibles.length} ventas · {moneda}
          {totalVisible.toFixed(2)}
        </span>
      </div>

      {msg && (
        <p
          className={`rounded-xl px-3 py-2 text-xs font-medium ${
            msg.type === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'
          }`}
        >
          {msg.text}
        </p>
      )}

      {visibles.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          Sin ventas registradas en este periodo.
        </div>
      ) : (
        visibles.map((v) => {
          const estado = ESTADOS_VENTA[v.estado] || ESTADOS_VENTA.completada;
          const isOpen = expanded === v.id;
          const utilidad = v.detalles.reduce(
            (s, d) => s + (d.importe ?? d.precio_unitario * d.cantidad) - d.costo_unitario * d.cantidad,
            0
          );
          return (
            <div key={v.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <button
                type="button"
                onClick={() => setExpanded(isOpen ? null : v.id)}
                className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">
                    {v.folio}{' '}
                    <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${estado.className}`}>
                      {estado.label}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {new Date(v.fecha).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })} ·{' '}
                    {METODOS_PAGO[v.metodo_pago] || v.metodo_pago} · {v.usuario_nombre}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className={`text-sm font-black ${v.estado === 'anulada' ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                    {moneda}
                    {v.total.toFixed(2)}
                  </span>
                  {isOpen ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
                </div>
              </button>

              {isOpen && (
                <div className="space-y-2.5 border-t border-slate-100 bg-slate-50 p-3">
                  {v.detalles.map((d) => (
                    <div key={d.id} className="flex justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate">
                        {d.cantidad} × {d.sku_codigo}
                        {d.cantidad_devuelta > 0 && (
                          <span className="ml-1 text-amber-700">(devuelto {d.cantidad_devuelta})</span>
                        )}
                        {d.serie && <span className="ml-1 text-slate-500">S/N {d.serie}</span>}
                      </span>
                      <span className="font-semibold">
                        {moneda}
                        {(d.importe ?? d.precio_unitario * d.cantidad).toFixed(2)}
                      </span>
                    </div>
                  ))}
                  {v.descuento > 0 && (
                    <p className="text-[11px] text-amber-700">
                      Descuento {moneda}
                      {v.descuento.toFixed(2)} autorizado por {v.descuento_autorizado_por || '-'}
                    </p>
                  )}
                  {canSeeCosts && (
                    <p className="text-[11px] font-semibold text-emerald-700">
                      Utilidad bruta: {moneda}
                      {utilidad.toFixed(2)}
                    </p>
                  )}
                  {v.estado === 'anulada' && (
                    <p className="text-[11px] text-rose-700">
                      Anulada por {v.anulada_por} (autorizó {v.anulacion_autorizada_por || '-'}): {v.motivo_anulacion}
                    </p>
                  )}

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onVerTicket(v, v.detalles)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white py-2 text-[11px] font-bold text-slate-700"
                    >
                      <Receipt className="h-3.5 w-3.5" />
                      Ticket
                    </button>
                    <button
                      type="button"
                      disabled={v.estado === 'anulada' || v.estado === 'devuelta'}
                      onClick={() => setDevolucionVenta(v)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-amber-200 bg-amber-50 py-2 text-[11px] font-bold text-amber-800 disabled:opacity-40"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      Devol./Cambio
                    </button>
                    <button
                      type="button"
                      disabled={v.estado === 'anulada'}
                      onClick={() => {
                        setAnulando(anulando === v.id ? null : v.id);
                        setMotivo('');
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 py-2 text-[11px] font-bold text-rose-700 disabled:opacity-40"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Anular
                    </button>
                  </div>

                  {anulando === v.id && (
                    <div className="space-y-2 rounded-xl border border-rose-200 bg-white p-2.5">
                      <input
                        type="text"
                        value={motivo}
                        onChange={(e) => setMotivo(e.target.value)}
                        placeholder="Motivo de la anulación"
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs focus:border-slate-900 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleAnular(v)}
                        className="w-full rounded-lg bg-rose-600 py-2 text-xs font-bold text-white"
                      >
                        Confirmar anulación (requiere PIN Admin)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}

      {devolucionVenta && (
        <DevolucionModal
          venta={devolucionVenta}
          onClose={() => setDevolucionVenta(null)}
          onDone={(result) => {
            setDevolucionVenta(null);
            if (result.tipo === 'cambio') {
              onCambio({ monto: result.monto, folio: result.folio });
            } else {
              setMsg({
                type: 'ok',
                text: `Devolución registrada en ${result.folio}: reembolsar ${moneda}${result.monto.toFixed(2)}.`
              });
            }
          }}
        />
      )}
    </div>
  );
}
