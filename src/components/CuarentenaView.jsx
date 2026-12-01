import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CheckCircle2,
  PackageCheck,
  ShieldAlert,
  Trash2,
  Undo2
} from 'lucide-react';
import { db } from '../db/database';
import { useAuth } from '../context/AuthContext';
import { logAudit } from '../utils/audit';

const RESOLUCION_LABELS = {
  aprobado_stock: 'Aprobado a stock vendible',
  devuelto_proveedor: 'Devuelto a proveedor',
  merma: 'Dado de baja (merma)'
};

export default function CuarentenaView() {
  const { currentUser, requestAdminAuth } = useAuth();
  const [processingId, setProcessingId] = useState(null);

  const data = useLiveQuery(async () => {
    const [items, skus, productos, pedidos] = await Promise.all([
      db.recepcion_incidencias.toArray(),
      db.skus.toArray(),
      db.productos.toArray(),
      db.pedidos_compra.toArray()
    ]);

    const skuMap = new Map(skus.map((s) => [s.id, s]));
    const prodMap = new Map(productos.map((p) => [p.id, p]));
    const pedidoMap = new Map(pedidos.map((p) => [p.id, p]));

    const enriched = items
      .map((inc) => {
        const sku = skuMap.get(inc.sku_esperado_id);
        const producto = sku ? prodMap.get(sku.producto_id) : null;
        const pedido = pedidoMap.get(inc.pedido_id);
        return {
          ...inc,
          sku,
          producto,
          proveedor: inc.proveedor_nombre || pedido?.proveedor_nombre || 'Proveedor',
          folio: inc.folio || pedido?.folio || `OC #${inc.pedido_id}`
        };
      })
      .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));

    return {
      activas: enriched.filter((i) => i.estado !== 'resuelta'),
      resueltas: enriched.filter((i) => i.estado === 'resuelta')
    };
  }, []);

  const handleResolve = async (inc, resolucion) => {
    if (processingId) return;
    const auth = await requestAdminAuth(
      `Autorizar resolución de cuarentena (${RESOLUCION_LABELS[resolucion]}) en ${inc.sku?.sku_codigo || 'SKU'}`
    );
    if (!auth.ok) return;

    setProcessingId(inc.id);

    try {
      const now = new Date().toISOString();
      const qty = Number(inc.cantidad_afectada) || 1;
      const inQuarantine =
        inc.accion_tomada === 'cuarentena' || inc.accion_tomada === 'rechazar';

      await db.transaction(
        'rw',
        [db.movimientos, db.recepcion_incidencias],
        async () => {
          if (inQuarantine) {
            await db.movimientos.add({
              empresa_id: 1,
              sucursal_id: 1,
              sku_id: inc.sku_esperado_id,
              tipo: 'salida_cuarentena',
              cantidad: qty,
              costo_unitario: inc.sku?.costo || 0,
              referencia_tipo: 'resolucion_incidencia',
              referencia_id: inc.id,
              usuario_id: currentUser?.id ?? null,
              fecha: now,
              notas: `Resolución cuarentena (${RESOLUCION_LABELS[resolucion]}): ${inc.tipo_incidencia}`
            });
          }

          if (resolucion === 'aprobado_stock') {
            await db.movimientos.add({
              empresa_id: 1,
              sucursal_id: 1,
              sku_id: inc.sku_esperado_id,
              tipo: 'entrada_compra',
              cantidad: qty,
              costo_unitario: inc.sku?.costo || 0,
              referencia_tipo: 'resolucion_incidencia',
              referencia_id: inc.id,
              usuario_id: currentUser?.id ?? null,
              fecha: now,
              notas: `Aprobado desde cuarentena (${inc.folio})`
            });
          } else if (resolucion === 'merma') {
            await db.movimientos.add({
              empresa_id: 1,
              sucursal_id: 1,
              sku_id: inc.sku_esperado_id,
              tipo: 'salida_merma',
              cantidad: qty,
              costo_unitario: inc.sku?.costo || 0,
              referencia_tipo: 'resolucion_incidencia',
              referencia_id: inc.id,
              usuario_id: currentUser?.id ?? null,
              fecha: now,
              notas: `Baja por merma (${inc.tipo_incidencia}): ${inc.notas || ''}`
            });
          }

          await db.recepcion_incidencias.update(inc.id, {
            estado: 'resuelta',
            resolucion,
            resolucion_fecha: now,
            resuelta_por: auth.admin.nombre
          });
        }
      );

      await logAudit({
        usuario: currentUser,
        accion: 'resolucion_cuarentena',
        entidad: 'recepcion_incidencia',
        entidadId: inc.id,
        antes: { estado: inc.estado, cantidad: qty },
        despues: { estado: 'resuelta', resolucion, cantidad: qty },
        autorizadoPor: auth.admin,
        detalle: `${inc.sku?.sku_codigo || 'SKU'} (${qty} u.): ${RESOLUCION_LABELS[resolucion]}`
      });
    } catch (err) {
      console.error('Error al resolver incidencia:', err);
    } finally {
      setProcessingId(null);
    }
  };

  if (!data) {
    return (
      <div className="p-4 text-center text-sm text-slate-500">Cargando cuarentena...</div>
    );
  }

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Cuarentena e Incidencias</h2>
          <p className="text-xs text-slate-500">
            Mercancía retenida fuera del stock vendible
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700">
          <ShieldAlert className="h-3.5 w-3.5" />
          {data.activas.length} activa{data.activas.length === 1 ? '' : 's'}
        </span>
      </div>

      {data.activas.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <CheckCircle2 className="mx-auto mb-2 h-10 w-10 text-emerald-500" />
          <p className="text-sm font-medium text-slate-800">Sin incidencias activas</p>
          <p className="mt-1 text-xs text-slate-500">
            Los artículos dañados o con talla/color erróneo reportados durante la recepción
            aparecerán aquí para su resolución.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {data.activas.map((inc) => (
            <div
              key={inc.id}
              className="overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-sm"
            >
              <div className="flex gap-3 p-3.5">
                {inc.foto_url && (
                  <img
                    src={inc.foto_url}
                    alt={inc.tipo_incidencia}
                    className="h-20 w-20 shrink-0 rounded-xl border border-slate-200 object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-bold text-slate-900">
                      {inc.sku?.sku_codigo || `SKU #${inc.sku_esperado_id}`}
                    </span>
                    <span className="shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                      {inc.cantidad_afectada} u.
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs font-bold text-rose-800">
                    {inc.tipo_incidencia}
                  </p>
                  {inc.notas && (
                    <p className="mt-0.5 text-xs text-slate-600">{inc.notas}</p>
                  )}
                  <p className="mt-1 text-[11px] text-slate-400">
                    {inc.proveedor} · {inc.folio} ·{' '}
                    {new Date(inc.fecha).toLocaleDateString('es-ES')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5 border-t border-slate-100 bg-slate-50 p-2.5">
                <button
                  type="button"
                  disabled={processingId === inc.id}
                  onClick={() => handleResolve(inc, 'aprobado_stock')}
                  className="flex flex-col items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2 py-2 text-[11px] font-bold text-emerald-800 active:bg-emerald-100 disabled:opacity-50"
                >
                  <PackageCheck className="h-4 w-4 text-emerald-600" />
                  <span className="text-center leading-tight">Aprobar a stock</span>
                </button>
                <button
                  type="button"
                  disabled={processingId === inc.id}
                  onClick={() => handleResolve(inc, 'devuelto_proveedor')}
                  className="flex flex-col items-center justify-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2 py-2 text-[11px] font-bold text-amber-800 active:bg-amber-100 disabled:opacity-50"
                >
                  <Undo2 className="h-4 w-4 text-amber-600" />
                  <span className="text-center leading-tight">Devolver prov.</span>
                </button>
                <button
                  type="button"
                  disabled={processingId === inc.id}
                  onClick={() => handleResolve(inc, 'merma')}
                  className="flex flex-col items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2 py-2 text-[11px] font-bold text-rose-800 active:bg-rose-100 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4 text-rose-600" />
                  <span className="text-center leading-tight">Baja (merma)</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {data.resueltas.length > 0 && (
        <div className="space-y-2 pt-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Resueltas ({data.resueltas.length})
          </h3>
          {data.resueltas.map((inc) => (
            <div
              key={inc.id}
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
            >
              <div>
                <p className="font-mono font-bold text-slate-800">
                  {inc.sku?.sku_codigo} ({inc.cantidad_afectada} u.)
                </p>
                <p className="text-slate-500">
                  {inc.tipo_incidencia} · {RESOLUCION_LABELS[inc.resolucion] || inc.resolucion}
                </p>
              </div>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                Resuelta
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
