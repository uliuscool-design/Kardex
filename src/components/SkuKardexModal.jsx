import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarClock, DollarSign, FileSpreadsheet, SlidersHorizontal, X } from 'lucide-react';
import {
  db,
  calcularStockPorSku,
  movimientoSigno,
  round3,
  TIPOS_MOVIMIENTO,
  toLocalDateKey
} from '../db/database';
import { useAuth } from '../context/AuthContext';
import { logAudit } from '../utils/audit';

export default function SkuKardexModal({ sku, producto, onClose }) {
  const { currentUser, canSeeCosts, moneda, modulos, requestAdminAuth } = useAuth();
  const [tab, setTab] = useState('kardex'); // 'kardex' | 'ajuste' | 'precio' | 'lotes'

  const [ajusteTipo, setAjusteTipo] = useState('entrada_ajuste');
  const [ajusteCant, setAjusteCant] = useState('1');
  const [ajusteMotivo, setAjusteMotivo] = useState('');

  const [nuevoPrecio, setNuevoPrecio] = useState(String(sku.precio || 0));
  const [nuevoCosto, setNuevoCosto] = useState(String(sku.costo || 0));
  const [stockMinimo, setStockMinimo] = useState(String(sku.stock_minimo ?? 2));

  const [codigoLote, setCodigoLote] = useState('');
  const [vencimiento, setVencimiento] = useState('');
  const [loteCant, setLoteCant] = useState('1');

  const [msg, setMsg] = useState(null);
  const [saving, setSaving] = useState(false);

  const live = useLiveQuery(async () => {
    const [movs, lotes, freshSku] = await Promise.all([
      db.movimientos.where('sku_id').equals(sku.id).toArray(),
      modulos.lotes ? db.lotes.where('sku_id').equals(sku.id).toArray() : Promise.resolve([]),
      db.skus.get(sku.id)
    ]);
    const stock = calcularStockPorSku(movs).get(sku.id) || { vendible: 0, cuarentena: 0 };
    const sortedMovs = [...movs].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
    const sortedLotes = [...lotes].sort((a, b) =>
      (a.fecha_vencimiento || '9999').localeCompare(b.fecha_vencimiento || '9999')
    );
    return { movs: sortedMovs, lotes: sortedLotes, stock, sku: freshSku || sku };
  }, [sku.id, modulos.lotes]);

  const currentSku = live?.sku || sku;
  const stock = live?.stock || { vendible: 0, cuarentena: 0 };
  const todayKey = toLocalDateKey(new Date());

  const handleAjuste = async (e) => {
    e.preventDefault();
    setMsg(null);
    const qty = round3(Number(ajusteCant));
    if (!(qty > 0)) {
      setMsg({ type: 'error', text: 'La cantidad debe ser mayor a 0.' });
      return;
    }
    if (!ajusteMotivo.trim()) {
      setMsg({ type: 'error', text: 'El motivo del ajuste es obligatorio.' });
      return;
    }
    if (ajusteTipo === 'salida_ajuste' && qty > stock.vendible) {
      setMsg({
        type: 'error',
        text: `No se permite stock negativo. Disponible actual: ${stock.vendible}.`
      });
      return;
    }

    const auth = await requestAdminAuth(
      `Autorizar ${TIPOS_MOVIMIENTO[ajusteTipo]} de ${qty} u. en ${currentSku.sku_codigo}`
    );
    if (!auth.ok) {
      setMsg({ type: 'error', text: 'Ajuste no autorizado.' });
      return;
    }

    setSaving(true);
    try {
      const antesStock = stock.vendible;
      await db.movimientos.add({
        empresa_id: 1,
        sucursal_id: 1,
        sku_id: sku.id,
        tipo: ajusteTipo,
        cantidad: qty,
        costo_unitario: currentSku.costo || 0,
        referencia_tipo: 'ajuste_manual',
        referencia_id: 0,
        usuario_id: currentUser?.id ?? null,
        fecha: new Date().toISOString(),
        notas: `${ajusteMotivo.trim()} (autorizó ${auth.admin.nombre})`
      });

      const despuesStock = round3(
        ajusteTipo === 'entrada_ajuste' ? antesStock + qty : antesStock - qty
      );
      await logAudit({
        usuario: currentUser,
        accion: 'ajuste_stock',
        entidad: 'sku',
        entidadId: sku.id,
        antes: { sku_codigo: currentSku.sku_codigo, stock: antesStock },
        despues: { sku_codigo: currentSku.sku_codigo, stock: despuesStock, tipo: ajusteTipo, cantidad: qty },
        autorizadoPor: auth.admin,
        detalle: `${currentSku.sku_codigo}: ${ajusteMotivo.trim()}`
      });

      setAjusteMotivo('');
      setAjusteCant('1');
      setMsg({ type: 'ok', text: 'Ajuste registrado en Kardex y auditoría.' });
    } catch (err) {
      setMsg({ type: 'error', text: err?.message || 'Error al registrar ajuste.' });
    } finally {
      setSaving(false);
    }
  };

  const handleGuardarPrecio = async (e) => {
    e.preventDefault();
    setMsg(null);
    const precioNum = Number(nuevoPrecio);
    const costoNum = canSeeCosts ? Number(nuevoCosto) : currentSku.costo || 0;
    const minNum = Math.max(0, Number(stockMinimo) || 0);

    if (!(precioNum >= 0)) {
      setMsg({ type: 'error', text: 'Ingresa un precio válido.' });
      return;
    }

    const auth = await requestAdminAuth(
      `Autorizar cambio de precio en ${currentSku.sku_codigo} a ${moneda}${precioNum.toFixed(2)}`
    );
    if (!auth.ok) {
      setMsg({ type: 'error', text: 'Cambio no autorizado.' });
      return;
    }

    setSaving(true);
    try {
      const antes = {
        precio: currentSku.precio,
        costo: currentSku.costo,
        stock_minimo: currentSku.stock_minimo ?? 2
      };
      const despues = { precio: precioNum, costo: costoNum, stock_minimo: minNum };
      await db.skus.update(sku.id, despues);

      await logAudit({
        usuario: currentUser,
        accion: 'cambio_precio',
        entidad: 'sku',
        entidadId: sku.id,
        antes,
        despues,
        autorizadoPor: auth.admin,
        detalle: `${currentSku.sku_codigo}: precio ${moneda}${antes.precio} → ${moneda}${precioNum}`
      });
      setMsg({ type: 'ok', text: 'Precio y parámetros actualizados.' });
    } catch (err) {
      setMsg({ type: 'error', text: err?.message || 'Error al actualizar SKU.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCrearLote = async (e) => {
    e.preventDefault();
    setMsg(null);
    const qty = round3(Number(loteCant));
    if (!codigoLote.trim() || !vencimiento || !(qty > 0)) {
      setMsg({ type: 'error', text: 'Completa código de lote, vencimiento y cantidad.' });
      return;
    }

    const auth = await requestAdminAuth(
      `Autorizar ingreso de lote ${codigoLote.trim()} (${qty} u.) en ${currentSku.sku_codigo}`
    );
    if (!auth.ok) return;

    setSaving(true);
    try {
      const now = new Date().toISOString();
      await db.transaction('rw', [db.lotes, db.movimientos], async () => {
        const loteId = await db.lotes.add({
          sku_id: sku.id,
          codigo_lote: codigoLote.trim(),
          fecha_vencimiento: vencimiento,
          cantidad_inicial: qty,
          cantidad_disponible: qty,
          activo: true,
          fecha: now
        });
        await db.movimientos.add({
          empresa_id: 1,
          sucursal_id: 1,
          sku_id: sku.id,
          lote_id: loteId,
          tipo: 'entrada_compra',
          cantidad: qty,
          costo_unitario: currentSku.costo || 0,
          referencia_tipo: 'lote',
          referencia_id: loteId,
          usuario_id: currentUser?.id ?? null,
          fecha: now,
          notas: `Ingreso lote ${codigoLote.trim()} (vence ${vencimiento})`
        });
      });

      await logAudit({
        usuario: currentUser,
        accion: 'alta_lote',
        entidad: 'lote',
        entidadId: sku.id,
        despues: { sku_codigo: currentSku.sku_codigo, lote: codigoLote.trim(), vencimiento, cantidad: qty },
        autorizadoPor: auth.admin,
        detalle: `Lote ${codigoLote.trim()} en ${currentSku.sku_codigo}`
      });

      setCodigoLote('');
      setVencimiento('');
      setLoteCant('1');
      setMsg({ type: 'ok', text: 'Lote FIFO ingresado correctamente.' });
    } catch (err) {
      setMsg({ type: 'error', text: err?.message || 'Error al registrar lote.' });
    } finally {
      setSaving(false);
    }
  };

  const tabs = [
    { id: 'kardex', label: 'Kardex', icon: FileSpreadsheet },
    { id: 'ajuste', label: 'Ajuste', icon: SlidersHorizontal },
    { id: 'precio', label: 'Precio', icon: DollarSign },
    ...(modulos.lotes ? [{ id: 'lotes', label: 'Lotes FIFO', icon: CalendarClock }] : [])
  ];

  const margenPct =
    canSeeCosts && currentSku.precio > 0
      ? (((currentSku.precio - (currentSku.costo || 0)) / currentSku.precio) * 100).toFixed(1)
      : null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-sm sm:items-center">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-4 py-3">
          <div className="min-w-0">
            <h3 className="truncate font-mono text-sm font-bold text-slate-900">
              {currentSku.sku_codigo}
            </h3>
            <p className="truncate text-[11px] text-slate-500">
              {producto?.nombre} · Talla {currentSku.talla} · {currentSku.color}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Resumen rápido */}
        <div className="grid grid-cols-3 gap-2 bg-slate-900 px-4 py-3 text-center text-white">
          <div>
            <p className="text-[10px] text-slate-400">Vendible</p>
            <p className="text-base font-black text-emerald-400">{stock.vendible}</p>
          </div>
          <div>
            <p className="text-[10px] text-slate-400">Cuarentena</p>
            <p className="text-base font-black text-rose-400">{stock.cuarentena}</p>
          </div>
          <div>
            <p className="text-[10px] text-slate-400">Precio</p>
            <p className="text-base font-black">
              {moneda}
              {(currentSku.precio || 0).toFixed(2)}
            </p>
            {margenPct !== null && (
              <p className="text-[10px] text-emerald-300">Margen {margenPct}%</p>
            )}
          </div>
        </div>

        {/* Sub-tabs */}
        <div
          className="grid gap-1 border-b border-slate-100 bg-slate-50 p-2"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setMsg(null);
                }}
                className={`flex items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-bold ${
                  tab === t.id ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="space-y-3 p-4">
          {msg && (
            <p
              className={`rounded-xl px-3 py-2 text-xs font-medium ${
                msg.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'bg-rose-50 text-rose-700'
              }`}
            >
              {msg.text}
            </p>
          )}

          {tab === 'kardex' && (
            <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200">
              {(live?.movs || []).length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-400">
                  Sin movimientos registrados para este SKU.
                </p>
              ) : (
                (live?.movs || []).map((m) => {
                  const signo = movimientoSigno(m);
                  const isCuarentena = m.tipo.includes('cuarentena');
                  return (
                    <div key={m.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800">
                          {TIPOS_MOVIMIENTO[m.tipo] || m.tipo}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">{m.notas || '-'}</p>
                        <p className="text-[10px] text-slate-400">
                          {new Date(m.fecha).toLocaleString('es-ES')}
                          {canSeeCosts && m.costo_unitario > 0
                            ? ` · Costo ${moneda}${Number(m.costo_unitario).toFixed(2)}`
                            : ''}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-lg px-2 py-0.5 font-mono font-bold ${
                          isCuarentena
                            ? 'bg-amber-50 text-amber-700'
                            : signo >= 0
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {isCuarentena
                          ? `${m.tipo === 'entrada_cuarentena' ? '+' : '-'}${m.cantidad} Q`
                          : `${signo >= 0 ? '+' : ''}${signo}`}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === 'ajuste' && (
            <form onSubmit={handleAjuste} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAjusteTipo('entrada_ajuste')}
                  className={`rounded-xl border py-2 text-xs font-bold ${
                    ajusteTipo === 'entrada_ajuste'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  + Entrada ajuste
                </button>
                <button
                  type="button"
                  onClick={() => setAjusteTipo('salida_ajuste')}
                  className={`rounded-xl border py-2 text-xs font-bold ${
                    ajusteTipo === 'salida_ajuste'
                      ? 'border-rose-600 bg-rose-50 text-rose-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  − Salida ajuste
                </button>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Cantidad</label>
                <input
                  type="number"
                  step="any"
                  min="0.001"
                  value={ajusteCant}
                  onChange={(e) => setAjusteCant(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Motivo obligatorio (queda en auditoría)
                </label>
                <input
                  type="text"
                  value={ajusteMotivo}
                  onChange={(e) => setAjusteMotivo(e.target.value)}
                  placeholder="Ej. Conteo físico mensual"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white disabled:opacity-50"
              >
                {saving ? 'Guardando...' : 'Aplicar ajuste (PIN Admin)'}
              </button>
            </form>
          )}

          {tab === 'precio' && (
            <form onSubmit={handleGuardarPrecio} className="space-y-3">
              <div className={`grid gap-2 ${canSeeCosts ? 'grid-cols-3' : 'grid-cols-2'}`}>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Precio ({moneda})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={nuevoPrecio}
                    onChange={(e) => setNuevoPrecio(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold"
                  />
                </div>
                {canSeeCosts && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Costo ({moneda})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={nuevoCosto}
                      onChange={(e) => setNuevoCosto(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold"
                    />
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Stock mín.
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={stockMinimo}
                    onChange={(e) => setStockMinimo(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white disabled:opacity-50"
              >
                {saving ? 'Guardando...' : 'Guardar cambios (PIN Admin)'}
              </button>
            </form>
          )}

          {tab === 'lotes' && modulos.lotes && (
            <div className="space-y-3">
              <form onSubmit={handleCrearLote} className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-bold text-slate-800">Ingresar nuevo lote (FIFO)</p>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={codigoLote}
                    onChange={(e) => setCodigoLote(e.target.value)}
                    placeholder="Lote #"
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-mono"
                  />
                  <input
                    type="date"
                    value={vencimiento}
                    onChange={(e) => setVencimiento(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs"
                  />
                  <input
                    type="number"
                    min="0.001"
                    step="any"
                    value={loteCant}
                    onChange={(e) => setLoteCant(e.target.value)}
                    placeholder="Cant."
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full rounded-xl bg-slate-900 py-2 text-xs font-bold text-white"
                >
                  Registrar lote
                </button>
              </form>

              <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200">
                {(live?.lotes || []).length === 0 ? (
                  <p className="p-4 text-center text-xs text-slate-400">Sin lotes registrados.</p>
                ) : (
                  (live?.lotes || []).map((l) => {
                    const vencido = l.fecha_vencimiento && l.fecha_vencimiento < todayKey;
                    return (
                      <div key={l.id} className="flex items-center justify-between px-3 py-2 text-xs">
                        <div>
                          <p className="font-mono font-bold text-slate-800">{l.codigo_lote}</p>
                          <p className={`text-[11px] ${vencido ? 'font-bold text-rose-600' : 'text-slate-500'}`}>
                            Vence: {l.fecha_vencimiento} {vencido ? '(VENCIDO - bloqueado)' : ''}
                          </p>
                        </div>
                        <span className="font-bold text-slate-900">
                          {l.cantidad_disponible} / {l.cantidad_inicial}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
