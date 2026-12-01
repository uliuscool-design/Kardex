import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertCircle, AlertTriangle, Boxes, CalendarClock, Plus, Search } from 'lucide-react';
import { db, calcularStockPorSku, toLocalDateKey } from '../db/database';
import { useAuth } from '../context/AuthContext';
import NuevoProductoModal from './NuevoProductoModal';
import SkuKardexModal from './SkuKardexModal';

export default function InventarioView() {
  const { currentUser, canSeeCosts, moneda, modulos } = useAuth();
  const [busqueda, setBusqueda] = useState('');
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [selectedSku, setSelectedSku] = useState(null); // { sku, producto }

  const canCreateProduct = currentUser?.rol === 'admin' || currentUser?.rol === 'almacen';

  const data = useLiveQuery(async () => {
    const [productos, skus, movimientos, lotes] = await Promise.all([
      db.productos.toArray(),
      db.skus.toArray(),
      db.movimientos.toArray(),
      modulos.lotes ? db.lotes.toArray() : Promise.resolve([])
    ]);

    const stockMap = calcularStockPorSku(movimientos);
    const todayKey = toLocalDateKey(new Date());
    const soonDate = new Date();
    soonDate.setDate(soonDate.getDate() + 15);
    const soonKey = toLocalDateKey(soonDate);

    let bajoStockCount = 0;
    let alertaLotesCount = 0;

    const prods = productos.map((prod) => {
      const variantes = skus
        .filter((s) => s.producto_id === prod.id)
        .map((s) => {
          const stock = stockMap.get(s.id) || { vendible: 0, cuarentena: 0 };
          const min = s.stock_minimo ?? 2;
          const bajoStock = stock.vendible <= min;
          if (bajoStock) bajoStockCount += 1;

          const skuLotes = lotes
            .filter((l) => l.sku_id === s.id && l.activo && l.cantidad_disponible > 0)
            .sort((a, b) =>
              (a.fecha_vencimiento || '9999').localeCompare(b.fecha_vencimiento || '9999')
            );
          const proximoLote = skuLotes[0] || null;
          const loteCritico =
            proximoLote?.fecha_vencimiento && proximoLote.fecha_vencimiento <= soonKey;
          if (loteCritico) alertaLotesCount += 1;

          return {
            ...s,
            ...stock,
            bajoStock,
            proximoLote,
            loteVencido:
              proximoLote?.fecha_vencimiento && proximoLote.fecha_vencimiento < todayKey,
            loteCritico
          };
        });

      const totalVendible = variantes.reduce((acc, v) => acc + v.vendible, 0);
      return { ...prod, variantes, totalVendible };
    });

    return { prods, bajoStockCount, alertaLotesCount };
  }, [modulos.lotes]);

  const term = busqueda.trim().toLowerCase();
  const productosFiltrados = (data?.prods || [])
    .map((prod) => {
      let vars = prod.variantes;
      if (soloAlertas) {
        vars = vars.filter((v) => v.bajoStock || v.loteCritico || v.cuarentena > 0);
      }
      if (term) {
        const matchProd =
          prod.nombre.toLowerCase().includes(term) ||
          prod.codigo_base.toLowerCase().includes(term) ||
          prod.marca.toLowerCase().includes(term);
        if (!matchProd) {
          vars = vars.filter(
            (v) =>
              v.sku_codigo.toLowerCase().includes(term) ||
              v.codigo_barras.toLowerCase().includes(term) ||
              v.talla.toLowerCase().includes(term) ||
              v.color.toLowerCase().includes(term)
          );
        }
      }
      if (vars.length === 0) return null;
      return { ...prod, variantes: vars };
    })
    .filter(Boolean);

  return (
    <div className="space-y-3.5 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Inventario y Kardex</h2>
          <p className="text-xs text-slate-500">
            Toca un SKU para ver Kardex, ajustes o precios
          </p>
        </div>
        {canCreateProduct && (
          <button
            type="button"
            onClick={() => setIsNewModalOpen(true)}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white shadow-sm active:bg-slate-800"
          >
            <Plus className="h-4 w-4 text-emerald-400" />
            Nuevo Modelo
          </button>
        )}
      </div>

      {/* Resumen de alertas de stock mínimo y lotes FIFO */}
      {data && (data.bajoStockCount > 0 || data.alertaLotesCount > 0) && (
        <button
          type="button"
          onClick={() => setSoloAlertas((v) => !v)}
          className={`flex w-full items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left text-xs transition-colors ${
            soloAlertas
              ? 'border-amber-500 bg-amber-100 text-amber-950'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
        >
          <span className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            {data.bajoStockCount} SKU(s) en stock mínimo
            {modulos.lotes && data.alertaLotesCount > 0
              ? ` · ${data.alertaLotesCount} lote(s) por vencer`
              : ''}
          </span>
          <span className="font-bold underline">{soloAlertas ? 'Ver todos' : 'Filtrar'}</span>
        </button>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar modelo, SKU, talla, color o código..."
          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
        />
      </div>

      {!data ? (
        <div className="p-4 text-center text-sm text-slate-500">Cargando inventario...</div>
      ) : productosFiltrados.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <Boxes className="mx-auto mb-2 h-10 w-10 text-slate-400" />
          <p className="text-sm font-medium text-slate-700">Sin resultados</p>
        </div>
      ) : (
        <div className="space-y-3">
          {productosFiltrados.map((prod) => (
            <div
              key={prod.id}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
            >
              <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2.5">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Modelo {prod.codigo_base} · {prod.marca}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">{prod.nombre}</h3>
                </div>
                <span className="rounded-full bg-slate-900 px-2.5 py-1 text-xs font-bold text-white">
                  {prod.totalVendible} disp.
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {prod.variantes.map((sku) => {
                  const margen =
                    canSeeCosts && sku.precio > 0
                      ? Math.round(((sku.precio - (sku.costo || 0)) / sku.precio) * 100)
                      : null;

                  return (
                    <button
                      key={sku.id}
                      type="button"
                      onClick={() => setSelectedSku({ sku, producto: prod })}
                      className="flex w-full items-center justify-between px-4 py-2.5 text-left hover:bg-slate-50 active:bg-slate-100"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-slate-800">
                            {sku.sku_codigo}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                            Talla {sku.talla}
                          </span>
                          <span className="text-xs text-slate-500">{sku.color}</span>
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                          {sku.codigo_barras} · {moneda}
                          {sku.precio.toFixed(2)}
                          {canSeeCosts && (
                            <span className="text-emerald-700">
                              {' '}
                              · Costo {moneda}
                              {(sku.costo || 0).toFixed(2)} ({margen}%)
                            </span>
                          )}
                        </p>
                        {modulos.lotes && sku.proximoLote && (
                          <p
                            className={`mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold ${
                              sku.loteVencido
                                ? 'text-rose-600'
                                : sku.loteCritico
                                ? 'text-amber-700'
                                : 'text-slate-500'
                            }`}
                          >
                            <CalendarClock className="h-3 w-3" />
                            FIFO {sku.proximoLote.codigo_lote} · vence{' '}
                            {sku.proximoLote.fecha_vencimiento}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {sku.cuarentena > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            <AlertCircle className="h-3 w-3" />
                            {sku.cuarentena}
                          </span>
                        )}
                        <span
                          className={`min-w-[2.25rem] rounded-lg px-2 py-1 text-center text-sm font-bold ${
                            sku.vendible <= 0
                              ? 'bg-slate-100 text-slate-400'
                              : sku.bajoStock
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {sku.vendible}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <NuevoProductoModal
        isOpen={isNewModalOpen}
        onClose={() => setIsNewModalOpen(false)}
      />

      {selectedSku && (
        <SkuKardexModal
          sku={selectedSku.sku}
          producto={selectedSku.producto}
          onClose={() => setSelectedSku(null)}
        />
      )}
    </div>
  );
}
