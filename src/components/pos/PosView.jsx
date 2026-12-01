import React, { useCallback, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  Barcode,
  Camera,
  History,
  Keyboard,
  Minus,
  Percent,
  Plus,
  Scale,
  Search,
  ShoppingCart,
  Trash2,
  X
} from 'lucide-react';
import {
  db,
  calcularStockPorSku,
  round2,
  round3,
  unidadesVencidasPorSku
} from '../../db/database';
import { useAuth } from '../../context/AuthContext';
import { useBarcodeScanner } from '../../hooks/useBarcodeScanner';
import { playScanFeedback } from '../../utils/feedback';
import { calcularTotales, registrarVenta } from '../../utils/ventas';
import { logAudit } from '../../utils/audit';
import CameraScannerModal from '../CameraScannerModal';
import PagoModal from './PagoModal';
import TicketModal from './TicketModal';
import VentasHistorial from './VentasHistorial';

export default function PosView() {
  const {
    currentUser,
    negocio,
    modulos,
    moneda,
    canSeeCosts,
    requestAdminAuth,
    isAuthPromptOpen
  } = useAuth();

  const [subTab, setSubTab] = useState('cobrar'); // 'cobrar' | 'historial'
  const [cart, setCart] = useState([]);
  const [descuento, setDescuento] = useState(null); // { tipo: 'porcentaje'|'monto', valor, autorizadoPor }
  const [showDiscountForm, setShowDiscountForm] = useState(false);
  const [discTipo, setDiscTipo] = useState('porcentaje');
  const [discValor, setDiscValor] = useState('');

  const [banner, setBanner] = useState(null);
  const [isPagoOpen, setIsPagoOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [pagoError, setPagoError] = useState('');
  const [ticketData, setTicketData] = useState(null);
  const [saldoFavor, setSaldoFavor] = useState(null); // { monto, folio }

  // Modal auxiliar cuando un rubro requiere peso o serie al agregar
  const [extraPrompt, setExtraPrompt] = useState(null); // { sku, producto, disponible, peso, serie }

  const catalog = useLiveQuery(async () => {
    const [productos, skus, movimientos, lotes] = await Promise.all([
      db.productos.toArray(),
      db.skus.toArray(),
      db.movimientos.toArray(),
      modulos.lotes ? db.lotes.toArray() : Promise.resolve([])
    ]);

    const stockMap = calcularStockPorSku(movimientos);
    const vencidosMap = modulos.lotes ? unidadesVencidasPorSku(lotes) : new Map();
    const prodMap = new Map(productos.map((p) => [p.id, p]));

    const enrichedSkus = skus
      .filter((s) => s.activo !== false)
      .map((s) => {
        const producto = prodMap.get(s.producto_id);
        const st = stockMap.get(s.id) || { vendible: 0, cuarentena: 0 };
        const vencido = vencidosMap.get(s.id) || 0;
        const disponible = round3(Math.max(0, st.vendible - vencido));
        return {
          ...s,
          producto,
          vendible: st.vendible,
          cuarentena: st.cuarentena,
          vencido,
          disponible
        };
      });

    return { skus: enrichedSkus };
  }, [modulos.lotes]);

  const skuList = catalog?.skus || [];

  const qtyEnCarrito = useCallback(
    (skuId) =>
      round3(cart.filter((c) => c.sku.id === skuId).reduce((s, c) => s + c.cantidad, 0)),
    [cart]
  );

  const commitAddToCart = useCallback(
    (skuObj, addQty = 1, serie = '') => {
      const yaEnCarrito = qtyEnCarrito(skuObj.id);
      const restante = round3(skuObj.disponible - yaEnCarrito);

      // Bloqueo estricto de venta sin stock (cuarentena y lotes vencidos excluidos)
      if (skuObj.disponible <= 0 || restante < addQty) {
        playScanFeedback('error');
        setBanner({
          type: 'error',
          title: 'Stock insuficiente (venta bloqueada)',
          detail:
            skuObj.disponible <= 0
              ? `${skuObj.sku_codigo} tiene 0 disponibles${
                  skuObj.cuarentena > 0
                    ? ` (${skuObj.cuarentena} en cuarentena no vendible)`
                    : ''
                }.`
              : `Solo quedan ${skuObj.disponible} disponible(s) de ${skuObj.sku_codigo} (${yaEnCarrito} ya en carrito).`
        });
        return false;
      }

      setCart((prev) => {
        // Si lleva número de serie individual, agregar como línea separada
        if (serie) {
          return [
            ...prev,
            {
              key: `${skuObj.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              sku: skuObj,
              producto: skuObj.producto,
              cantidad: addQty,
              precio_unitario: skuObj.precio,
              serie
            }
          ];
        }

        const existingIdx = prev.findIndex((i) => i.sku.id === skuObj.id && !i.serie);
        if (existingIdx >= 0) {
          const updated = [...prev];
          updated[existingIdx] = {
            ...updated[existingIdx],
            sku: skuObj,
            cantidad: round3(updated[existingIdx].cantidad + addQty)
          };
          return updated;
        }
        return [
          ...prev,
          {
            key: String(skuObj.id),
            sku: skuObj,
            producto: skuObj.producto,
            cantidad: addQty,
            precio_unitario: skuObj.precio,
            serie: ''
          }
        ];
      });

      playScanFeedback('success');
      setBanner({
        type: 'ok',
        title: `${skuObj.producto?.nombre || skuObj.sku_codigo}`,
        detail: `+${addQty} · Talla ${skuObj.talla} · ${skuObj.color} · ${moneda}${skuObj.precio.toFixed(2)}`
      });
      return true;
    },
    [qtyEnCarrito, moneda]
  );

  const handleSelectSku = useCallback(
    (skuObj) => {
      if (skuObj.disponible <= 0) {
        commitAddToCart(skuObj, 1);
        return;
      }

      const needsPeso = modulos.peso && skuObj.producto?.tipo_venta === 'peso';
      const needsSerie = modulos.series && skuObj.producto?.requiere_serie;

      if (needsPeso || needsSerie) {
        setExtraPrompt({
          sku: skuObj,
          needsPeso,
          needsSerie,
          peso: '1',
          serie: ''
        });
        return;
      }

      commitAddToCart(skuObj, 1);
    },
    [modulos.peso, modulos.series, commitAddToCart]
  );

  const handleScanCode = useCallback(
    (rawCode) => {
      const code = (rawCode || '').trim();
      if (!code) return;
      const lower = code.toLowerCase();

      // Soporte opcional de códigos de balanza EAN-13 con prefijo "20"-"29" si venta por peso está activa
      if (modulos.peso && /^2\d{12}$/.test(code)) {
        const plu = code.slice(2, 7);
        const weightKg = round3(Number(code.slice(7, 12)) / 1000);
        const byPlu = skuList.find(
          (s) => s.codigo_barras.slice(0, 7).endsWith(plu) || s.sku_codigo.includes(plu)
        );
        if (byPlu && weightKg > 0) {
          commitAddToCart(byPlu, weightKg);
          return;
        }
      }

      const match = skuList.find(
        (s) =>
          s.codigo_barras.toLowerCase() === lower || s.sku_codigo.toLowerCase() === lower
      );

      if (!match) {
        playScanFeedback('error');
        setBanner({
          type: 'error',
          title: 'SKU no encontrado',
          detail: `No existe ningún SKU activo con el código "${code}".`
        });
        return;
      }

      handleSelectSku(match);
    },
    [skuList, modulos.peso, commitAddToCart, handleSelectSku]
  );

  const {
    isCameraOpen,
    openCamera,
    closeCamera,
    handleCameraDecode,
    manualQuery,
    setManualQuery,
    triggerManualScan
  } = useBarcodeScanner({
    enabled:
      subTab === 'cobrar' &&
      !isPagoOpen &&
      !ticketData &&
      !extraPrompt &&
      !isAuthPromptOpen,
    onScan: handleScanCode
  });

  const searchResults = useMemo(() => {
    const q = manualQuery.trim().toLowerCase();
    if (!q) return [];

    const scoreMatch = (s) => {
      const sku = s.sku_codigo.toLowerCase();
      const barcode = s.codigo_barras.toLowerCase();
      const base = (s.producto?.codigo_base || '').toLowerCase();
      const nombre = (s.producto?.nombre || '').toLowerCase();
      const talla = s.talla.toLowerCase();
      const color = s.color.toLowerCase();

      if (base === q || sku === q || barcode === q) return 0;
      if (base.startsWith(q) || sku.startsWith(q) || barcode.startsWith(q)) return 1;
      if (nombre.includes(q) || talla === q || color.includes(q)) return 2;
      if (sku.includes(q) || base.includes(q)) return 3;
      if (barcode.includes(q)) return 4;
      return -1;
    };

    return skuList
      .map((s) => ({ s, score: scoreMatch(s) }))
      .filter((item) => item.score >= 0)
      .sort((a, b) => a.score - b.score)
      .slice(0, 8)
      .map((item) => item.s);
  }, [skuList, manualQuery]);

  const updateLineQty = (lineKey, delta) => {
    const line = cart.find((c) => c.key === lineKey);
    if (!line) return;
    const freshSku = skuList.find((s) => s.id === line.sku.id) || line.sku;
    const nextQty = round3(line.cantidad + delta);

    if (nextQty <= 0) {
      setCart((prev) => prev.filter((c) => c.key !== lineKey));
      return;
    }

    const otherQty = round3(
      cart
        .filter((c) => c.sku.id === line.sku.id && c.key !== lineKey)
        .reduce((s, c) => s + c.cantidad, 0)
    );
    if (nextQty + otherQty > freshSku.disponible) {
      playScanFeedback('error');
      setBanner({
        type: 'error',
        title: 'Límite de stock disponible',
        detail: `Solo hay ${freshSku.disponible} unidad(es) vendibles de ${freshSku.sku_codigo}.`
      });
      return;
    }

    setCart((prev) =>
      prev.map((c) => (c.key === lineKey ? { ...c, sku: freshSku, cantidad: nextQty } : c))
    );
  };

  const handleApplyDiscount = async (e) => {
    e.preventDefault();
    const val = Number(discValor);
    if (!Number.isFinite(val) || val <= 0) {
      setDescuento(null);
      setShowDiscountForm(false);
      return;
    }

    const label = discTipo === 'porcentaje' ? `${val}%` : `${moneda}${val.toFixed(2)}`;
    const auth = await requestAdminAuth(`Autorizar descuento de ${label} en venta actual`);
    if (!auth.ok) {
      setBanner({ type: 'error', title: 'Descuento cancelado', detail: 'Se requiere PIN de Admin.' });
      return;
    }

    setDescuento({ tipo: discTipo, valor: val, autorizadoPor: auth.admin });
    setShowDiscountForm(false);
    await logAudit({
      usuario: currentUser,
      accion: 'descuento_venta',
      entidad: 'venta_carrito',
      despues: { tipo: discTipo, valor: val },
      autorizadoPor: auth.admin,
      detalle: `Descuento aplicado en carrito: ${label}`
    });
  };

  const totales = useMemo(() => calcularTotales(cart, descuento), [cart, descuento]);

  const handleConfirmPago = async ({ metodo, pagos, recibido, cambio }) => {
    setIsSaving(true);
    setPagoError('');
    try {
      const result = await registrarVenta({
        items: cart,
        descuento,
        metodo,
        pagos,
        recibido,
        cambio,
        usuario: currentUser,
        modulos,
        saldoFavorOrigen: saldoFavor?.folio || null
      });

      await logAudit({
        usuario: currentUser,
        accion: 'venta',
        entidad: 'venta',
        entidadId: result.venta.id,
        despues: {
          folio: result.venta.folio,
          total: result.venta.total,
          metodo_pago: metodo,
          items: result.detalles.length
        },
        autorizadoPor: descuento?.autorizadoPor || null,
        detalle: `Venta ${result.venta.folio} por ${moneda}${result.venta.total.toFixed(2)}`
      });

      playScanFeedback('success');
      setIsPagoOpen(false);
      setCart([]);
      setDescuento(null);
      setSaldoFavor(null);
      setBanner(null);
      setTicketData(result);
    } catch (err) {
      playScanFeedback('error');
      setPagoError(err?.message || 'No se pudo completar el cobro.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-3 p-4 pb-36">
      {/* Encabezado y conmutador Cobrar / Historial */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Punto de Venta</h2>
          <p className="text-xs text-slate-500">Cobro en 3 toques · Sin saldos negativos</p>
        </div>
        <div className="flex rounded-xl border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setSubTab('cobrar')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold ${
              subTab === 'cobrar' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            <ShoppingCart className="h-3.5 w-3.5" />
            Caja
          </button>
          <button
            type="button"
            onClick={() => setSubTab('historial')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold ${
              subTab === 'historial' ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Ventas
          </button>
        </div>
      </div>

      {subTab === 'historial' ? (
        <VentasHistorial
          onCambio={(credito) => {
            setSaldoFavor(credito);
            setSubTab('cobrar');
          }}
          onVerTicket={(venta, detalles) => setTicketData({ venta, detalles })}
        />
      ) : (
        <>
          {/* Saldo a favor activo por cambio */}
          {saldoFavor && (
            <div className="flex items-center justify-between rounded-2xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
              <span>
                Saldo a favor por cambio ({saldoFavor.folio}):{' '}
                <strong>
                  {moneda}
                  {saldoFavor.monto.toFixed(2)}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setSaldoFavor(null)}
                className="rounded p-1 text-emerald-700 hover:bg-emerald-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Barra de escaneo continuo (Láser + Cámara + Búsqueda manual) */}
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                <Keyboard className="h-3.5 w-3.5" />
                Lector láser listo
              </span>
              <button
                type="button"
                onClick={openCamera}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white active:bg-slate-800"
              >
                <Camera className="h-4 w-4 text-emerald-400" />
                Cámara
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (manualQuery.trim()) {
                  triggerManualScan(manualQuery);
                  setManualQuery('');
                }
              }}
              className="relative"
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={manualQuery}
                onChange={(e) => setManualQuery(e.target.value)}
                placeholder="Escanear o buscar modelo, talla, color..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </form>

            {searchResults.length > 0 && (
              <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50">
                {searchResults.map((s) => {
                  const sinStock = s.disponible <= 0;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={sinStock}
                      onClick={() => {
                        handleSelectSku(s);
                        setManualQuery('');
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-slate-900">
                          {s.producto?.nombre || s.sku_codigo}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {s.sku_codigo} · T{s.talla} · {s.color}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-bold text-slate-900">
                          {moneda}
                          {s.precio.toFixed(2)}
                        </p>
                        <p
                          className={`text-[10px] font-bold ${
                            sinStock ? 'text-rose-600' : 'text-emerald-700'
                          }`}
                        >
                          {sinStock ? 'Agotado (0)' : `${s.disponible} disp.`}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Catálogo rápido de toque directo (1 toque = agregar) */}
          {!manualQuery && cart.length === 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Toque rápido (SKUs disponibles)
              </p>
              <div className="grid grid-cols-2 gap-2">
                {skuList.slice(0, 6).map((s) => {
                  const agotado = s.disponible <= 0;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={agotado}
                      onClick={() => handleSelectSku(s)}
                      className={`rounded-2xl border p-2.5 text-left transition-colors ${
                        agotado
                          ? 'border-slate-200 bg-slate-100 opacity-55'
                          : 'border-slate-200 bg-white shadow-sm active:border-slate-900'
                      }`}
                    >
                      <p className="truncate text-xs font-bold text-slate-900">
                        {s.producto?.nombre || s.sku_codigo}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        T{s.talla} · {s.color}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between">
                        <span className="text-xs font-black text-slate-900">
                          {moneda}
                          {s.precio.toFixed(2)}
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                            agotado
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {agotado ? 'Sin stock' : `${s.disponible} disp.`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Banner de confirmación o bloqueo */}
          {banner && (
            <div
              className={`flex items-start justify-between gap-2 rounded-2xl border p-3 text-xs ${
                banner.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-rose-300 bg-rose-50 text-rose-950'
              }`}
            >
              <div className="flex items-start gap-2">
                {banner.type === 'error' && (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                )}
                <div>
                  <p className="font-bold">{banner.title}</p>
                  <p className="text-[11px] opacity-90">{banner.detail}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Carrito de venta */}
          {cart.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-xs font-bold text-slate-700">
                  Artículos ({cart.reduce((s, c) => round3(s + c.cantidad), 0)})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCart([]);
                    setDescuento(null);
                  }}
                  className="text-[11px] font-semibold text-rose-600"
                >
                  Vaciar
                </button>
              </div>

              <div className="divide-y divide-slate-100">
                {cart.map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-slate-900">
                        {item.producto?.nombre || item.sku.sku_codigo}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        <span className="font-mono">{item.sku.sku_codigo}</span> · T
                        {item.sku.talla} · {item.sku.color}
                      </p>
                      {item.serie && (
                        <p className="font-mono text-[10px] text-sky-700">S/N: {item.serie}</p>
                      )}
                      <p className="text-[11px] font-semibold text-slate-700">
                        {moneda}
                        {item.precio_unitario.toFixed(2)} × {item.cantidad} ={' '}
                        <strong>
                          {moneda}
                          {(item.precio_unitario * item.cantidad).toFixed(2)}
                        </strong>
                        {canSeeCosts && (
                          <span className="ml-1.5 text-[10px] text-emerald-700">
                            (Costo {moneda}
                            {(item.sku.costo || 0).toFixed(2)})
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-1">
                      {!item.serie && (
                        <>
                          <button
                            type="button"
                            onClick={() => updateLineQty(item.key, -1)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 active:bg-slate-100"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-[1.75rem] text-center text-xs font-bold">
                            {item.cantidad}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateLineQty(item.key, 1)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 active:bg-slate-100"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setCart((prev) => prev.filter((c) => c.key !== item.key))}
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                        aria-label="Quitar"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Descuento protegido por PIN Admin */}
              <div className="border-t border-slate-100 pt-2">
                {descuento ? (
                  <div className="flex items-center justify-between text-xs text-amber-800">
                    <span>
                      Descuento ({descuento.autorizadoPor?.nombre || 'Admin'}): -
                      {moneda}
                      {totales.descuentoMonto.toFixed(2)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDescuento(null)}
                      className="font-bold underline"
                    >
                      Quitar
                    </button>
                  </div>
                ) : showDiscountForm ? (
                  <form onSubmit={handleApplyDiscount} className="flex items-center gap-1.5">
                    <select
                      value={discTipo}
                      onChange={(e) => setDiscTipo(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-bold"
                    >
                      <option value="porcentaje">%</option>
                      <option value="monto">{moneda}</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={discValor}
                      onChange={(e) => setDiscValor(e.target.value)}
                      placeholder="Valor"
                      className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-slate-950"
                    >
                      Autorizar
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowDiscountForm(false)}
                      className="p-1 text-slate-400"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowDiscountForm(true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
                  >
                    <Percent className="h-3.5 w-3.5" />
                    Aplicar descuento (PIN Admin)
                  </button>
                )}
              </div>

              {/* Botón flotante de cobro en 3 toques */}
              <div className="fixed bottom-20 left-0 right-0 z-20 mx-auto max-w-md px-4">
                <button
                  type="button"
                  onClick={() => {
                    setPagoError('');
                    setIsPagoOpen(true);
                  }}
                  className="flex w-full items-center justify-between rounded-2xl bg-emerald-600 px-4 py-3.5 text-white shadow-lg active:bg-emerald-700"
                >
                  <span className="text-sm font-bold">Cobrar ahora</span>
                  <span className="text-lg font-black">
                    {moneda}
                    {totales.total.toFixed(2)}
                  </span>
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Modal auxiliar para venta por peso o número de serie */}
      {extraPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const qty = extraPrompt.needsPeso ? Number(extraPrompt.peso) : 1;
              if (!(qty > 0)) return;
              if (extraPrompt.needsSerie && !extraPrompt.serie.trim()) return;
              const ok = commitAddToCart(
                extraPrompt.sku,
                qty,
                extraPrompt.serie.trim()
              );
              if (ok) setExtraPrompt(null);
            }}
            className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-4 shadow-2xl"
          >
            <h4 className="text-sm font-bold text-slate-900">
              {extraPrompt.sku.producto?.nombre || extraPrompt.sku.sku_codigo}
            </h4>
            {extraPrompt.needsPeso && (
              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
                  <Scale className="h-3.5 w-3.5" />
                  Peso / Cantidad (kg) — disp. {extraPrompt.sku.disponible}
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={extraPrompt.peso}
                  onChange={(e) =>
                    setExtraPrompt((prev) => ({ ...prev, peso: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                  required
                />
              </div>
            )}
            {extraPrompt.needsSerie && (
              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-700">
                  <Barcode className="h-3.5 w-3.5" />
                  Número de serie / IMEI *
                </label>
                <input
                  type="text"
                  value={extraPrompt.serie}
                  onChange={(e) =>
                    setExtraPrompt((prev) => ({ ...prev, serie: e.target.value }))
                  }
                  placeholder="Escanea o escribe el N° de serie"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm"
                  required
                />
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setExtraPrompt(null)}
                className="flex-1 rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-slate-900 py-2 text-xs font-bold text-white"
              >
                Agregar
              </button>
            </div>
          </form>
        </div>
      )}

      <CameraScannerModal
        isOpen={isCameraOpen}
        onClose={closeCamera}
        onDecode={handleCameraDecode}
      />

      {isPagoOpen && (
        <PagoModal
          total={totales.total}
          saldoFavor={saldoFavor}
          moneda={moneda}
          isSaving={isSaving}
          error={pagoError}
          onCancel={() => setIsPagoOpen(false)}
          onConfirm={handleConfirmPago}
        />
      )}

      {ticketData && (
        <TicketModal
          venta={ticketData.venta}
          detalles={ticketData.detalles}
          negocio={negocio}
          onClose={() => setTicketData(null)}
        />
      )}
    </div>
  );
}
