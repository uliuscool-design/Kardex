import React, { useCallback, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowLeft,
  Barcode,
  Camera,
  CheckCircle2,
  Clock,
  FileDown,
  Keyboard,
  PackageCheck,
  Plus,
  Search,
  Share2,
  Truck,
  XCircle
} from 'lucide-react';
import { db } from '../db/database';
import { useAuth } from '../context/AuthContext';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { playScanFeedback } from '../utils/feedback';
import { shareOrDownloadPdf } from '../utils/pdfReport';
import { logAudit } from '../utils/audit';
import CameraScannerModal from './CameraScannerModal';
import IncidenciaModal from './IncidenciaModal';
import NuevoPedidoModal from './NuevoPedidoModal';

export default function RecepcionView() {
  const { currentUser } = useAuth();
  const [activeOrderId, setActiveOrderId] = useState(null);
  const [scannedCounts, setScannedCounts] = useState({});
  const [lastScannedSkuId, setLastScannedSkuId] = useState(null);
  const [scanBanner, setScanBanner] = useState(null);
  const [isIncidenciaOpen, setIsIncidenciaOpen] = useState(false);
  const [isNewPedidoOpen, setIsNewPedidoOpen] = useState(false);
  const [createdNotice, setCreatedNotice] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [lastCompletedReport, setLastCompletedReport] = useState(null);

  const data = useLiveQuery(async () => {
    const [pedidos, detalles, skus, productos, incidencias, recepciones, recDetalles] =
      await Promise.all([
        db.pedidos_compra.toArray(),
        db.pedido_detalles.toArray(),
        db.skus.toArray(),
        db.productos.toArray(),
        db.recepcion_incidencias.toArray(),
        db.recepciones.toArray(),
        db.recepcion_detalles.toArray()
      ]);

    const skuMap = new Map(skus.map((s) => [s.id, s]));
    const prodMap = new Map(productos.map((p) => [p.id, p]));

    const enrichedPedidos = pedidos.map((pedido) => {
      const lineas = detalles
        .filter((d) => d.pedido_id === pedido.id)
        .map((d) => {
          const sku = skuMap.get(d.sku_id);
          const producto = sku ? prodMap.get(sku.producto_id) : null;
          return { ...d, sku, producto };
        });
      const totalUnidades = lineas.reduce((acc, l) => acc + l.cantidad_esperada, 0);
      const pedidoIncidencias = incidencias
        .filter((i) => i.pedido_id === pedido.id)
        .map((i) => ({ ...i, sku: skuMap.get(i.sku_esperado_id) }));
      const recepcion = recepciones.find((r) => r.pedido_id === pedido.id) || null;
      const recepcionDetalles = recepcion
        ? recDetalles.filter((rd) => rd.recepcion_id === recepcion.id)
        : [];

      return {
        ...pedido,
        lineas,
        totalUnidades,
        incidencias: pedidoIncidencias,
        recepcion,
        recepcionDetalles
      };
    });

    return {
      pendientes: enrichedPedidos.filter((p) => p.estado === 'pendiente'),
      completados: enrichedPedidos.filter((p) => p.estado === 'completado')
    };
  }, []);

  const activeOrder = useMemo(() => {
    if (!data || !activeOrderId) return null;
    return data.pendientes.find((p) => p.id === activeOrderId) || null;
  }, [data, activeOrderId]);

  const handleOpenOrder = (pedidoId) => {
    setActiveOrderId(pedidoId);
    setScannedCounts({});
    setLastScannedSkuId(null);
    setScanBanner(null);
    setLastCompletedReport(null);
  };

  const handleCloseOrder = () => {
    setActiveOrderId(null);
    setScannedCounts({});
    setLastScannedSkuId(null);
    setScanBanner(null);
  };

  const processScannedCode = useCallback(
    (rawCode, source = 'manual') => {
      if (!activeOrder) return;
      const code = (rawCode || '').trim();
      if (!code) return;

      const normalized = code.toLowerCase();
      const matchedLine = activeOrder.lineas.find(
        (l) =>
          l.sku?.codigo_barras?.toLowerCase() === normalized ||
          l.sku?.sku_codigo?.toLowerCase() === normalized
      );

      if (!matchedLine) {
        playScanFeedback('error');
        setScanBanner({
          type: 'error',
          title: 'Código no pertenece al pedido',
          detail: `El código "${code}" no está en ${activeOrder.folio}.`,
          source
        });
        return;
      }

      setLastScannedSkuId(matchedLine.sku_id);

      const currentCount = scannedCounts[matchedLine.sku_id] || 0;
      if (currentCount >= matchedLine.cantidad_esperada) {
        playScanFeedback('error');
        setScanBanner({
          type: 'surplus',
          title: 'Sobrante detectado',
          detail: `${matchedLine.sku.sku_codigo} (Talla ${matchedLine.sku.talla} · ${matchedLine.sku.color}) ya completó ${currentCount}/${matchedLine.cantidad_esperada} pares.`,
          source
        });
        return;
      }

      const nextCount = currentCount + 1;
      setScannedCounts((prev) => ({
        ...prev,
        [matchedLine.sku_id]: nextCount
      }));

      playScanFeedback('success');
      setScanBanner({
        type: 'success',
        title: matchedLine.producto?.nombre || matchedLine.sku.sku_codigo,
        skuCodigo: matchedLine.sku.sku_codigo,
        talla: matchedLine.sku.talla,
        color: matchedLine.sku.color,
        progress: `${nextCount} / ${matchedLine.cantidad_esperada}`,
        source
      });
    },
    [activeOrder, scannedCounts]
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
    enabled: Boolean(activeOrder) && !isIncidenciaOpen,
    onScan: processScannedCode
  });

  const manualResults = useMemo(() => {
    if (!activeOrder) return [];
    const q = manualQuery.trim().toLowerCase();
    if (!q) return [];

    return activeOrder.lineas.filter((l) => {
      const s = l.sku;
      const p = l.producto;
      return (
        s?.codigo_barras?.toLowerCase().includes(q) ||
        s?.sku_codigo?.toLowerCase().includes(q) ||
        s?.talla?.toLowerCase().includes(q) ||
        s?.color?.toLowerCase().includes(q) ||
        p?.nombre?.toLowerCase().includes(q) ||
        p?.codigo_base?.toLowerCase().includes(q)
      );
    });
  }, [activeOrder, manualQuery]);

  const totalEscaneados = useMemo(() => {
    if (!activeOrder) return 0;
    return activeOrder.lineas.reduce(
      (sum, l) => sum + (scannedCounts[l.sku_id] || 0),
      0
    );
  }, [activeOrder, scannedCounts]);

  const handleSaveIncidencia = async ({
    skuId,
    tipo,
    cantidad,
    descripcion,
    accion,
    fotoBase64
  }) => {
    if (!activeOrder) return;
    const now = new Date().toISOString();
    const linea = activeOrder.lineas.find((l) => l.sku_id === skuId);
    const sendsToQuarantine = accion === 'cuarentena' || accion === 'rechazar';

    await db.transaction(
      'rw',
      [db.recepcion_incidencias, db.movimientos],
      async () => {
        const incidenciaId = await db.recepcion_incidencias.add({
          recepcion_id: null,
          pedido_id: activeOrder.id,
          sku_esperado_id: skuId,
          sku_encontrado_id: skuId,
          tipo_incidencia: tipo,
          cantidad_afectada: cantidad,
          foto_url: fotoBase64,
          accion_tomada: accion,
          notas: descripcion,
          proveedor_nombre: activeOrder.proveedor_nombre,
          folio: activeOrder.folio,
          estado: sendsToQuarantine ? 'abierta' : 'resuelta',
          resolucion: sendsToQuarantine ? null : 'aceptado_con_nota',
          fecha: now
        });

        // Regla crítica: Cuarentena o Rechazo NUNCA suman al stock vendible
        if (sendsToQuarantine) {
          await db.movimientos.add({
            empresa_id: activeOrder.empresa_id || 1,
            sucursal_id: 1,
            sku_id: skuId,
            tipo: 'entrada_cuarentena',
            cantidad,
            costo_unitario: linea?.costo_unitario || 0,
            referencia_tipo: 'incidencia',
            referencia_id: incidenciaId,
            fecha: now,
            notas: `Incidencia (${tipo}) en ${activeOrder.folio}: ${descripcion}`
          });
        }
      }
    );

    playScanFeedback('error');
    setScanBanner({
      type: 'surplus',
      title: `Incidencia registrada (${tipo})`,
      detail: `${linea?.sku?.sku_codigo || 'SKU'} · ${cantidad} u. ${
        sendsToQuarantine ? 'enviadas a Cuarentena (no vendible).' : 'aceptadas con nota.'
      }`
    });
  };

  const handleConfirmReception = async () => {
    if (!activeOrder || isSaving) return;
    if (totalEscaneados === 0 && activeOrder.incidencias.length === 0) return;
    setIsSaving(true);

    try {
      const now = new Date().toISOString();
      let createdRecepcion = null;

      await db.transaction(
        'rw',
        [
          db.recepciones,
          db.recepcion_detalles,
          db.movimientos,
          db.pedidos_compra,
          db.recepcion_incidencias
        ],
        async () => {
          const recepcionId = await db.recepciones.add({
            pedido_id: activeOrder.id,
            fecha: now,
            notas: `Recepción rápida ${activeOrder.folio}`
          });
          createdRecepcion = { id: recepcionId, pedido_id: activeOrder.id, fecha: now };

          for (const linea of activeOrder.lineas) {
            const qtyOk = scannedCounts[linea.sku_id] || 0;
            await db.recepcion_detalles.add({
              recepcion_id: recepcionId,
              sku_id: linea.sku_id,
              cantidad_recibida: qtyOk,
              cantidad_ok: qtyOk
            });

            if (qtyOk > 0) {
              await db.movimientos.add({
                empresa_id: activeOrder.empresa_id || 1,
                sucursal_id: 1,
                sku_id: linea.sku_id,
                tipo: 'entrada_compra',
                cantidad: qtyOk,
                costo_unitario: linea.costo_unitario,
                referencia_tipo: 'recepcion',
                referencia_id: recepcionId,
                fecha: now,
                notas: `Recepción ${activeOrder.folio} (${activeOrder.proveedor_nombre})`
              });
            }
          }

          await db.recepcion_incidencias
            .where('pedido_id')
            .equals(activeOrder.id)
            .modify({ recepcion_id: recepcionId });

          await db.pedidos_compra.update(activeOrder.id, { estado: 'completado' });
        }
      );

      const reportLineas = activeOrder.lineas.map((l) => ({
        ...l,
        cantidad_ok: scannedCounts[l.sku_id] || 0
      }));

      setLastCompletedReport({
        pedido: activeOrder,
        recepcion: createdRecepcion,
        lineas: reportLineas,
        incidencias: activeOrder.incidencias,
        totalEscaneados
      });

      await logAudit({
        usuario: currentUser,
        accion: 'recepcion',
        entidad: 'pedido_compra',
        entidadId: activeOrder.id,
        despues: {
          folio: activeOrder.folio,
          recibidos_ok: totalEscaneados,
          incidencias: activeOrder.incidencias.length
        },
        detalle: `Recepción confirmada ${activeOrder.folio} (+${totalEscaneados} pares)`
      });

      playScanFeedback('success');
      handleCloseOrder();
    } catch (err) {
      console.error('Error al confirmar recepción:', err);
      setScanBanner({
        type: 'error',
        title: 'Error al guardar recepción',
        detail: err?.message || 'Intenta nuevamente.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSharePedidoPdf = async (pedido) => {
    const detMap = new Map(
      (pedido.recepcionDetalles || []).map((d) => [d.sku_id, d.cantidad_ok])
    );
    const reportLineas = pedido.lineas.map((l) => ({
      ...l,
      cantidad_ok: detMap.get(l.sku_id) ?? 0
    }));

    await shareOrDownloadPdf({
      pedido,
      recepcion: pedido.recepcion,
      lineas: reportLineas,
      incidencias: pedido.incidencias || []
    });
  };

  if (!data) {
    return (
      <div className="p-4 text-center text-sm text-slate-500">
        Cargando pedidos pendientes...
      </div>
    );
  }

  // Vista activa de escaneo para un pedido
  if (activeOrder) {
    const pctTotal =
      activeOrder.totalUnidades > 0
        ? Math.round((totalEscaneados / activeOrder.totalUnidades) * 100)
        : 0;

    return (
      <div className="space-y-3 p-4 pb-24">
        {/* Cabecera de recepción activa */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleCloseOrder}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 active:bg-slate-100"
          >
            <ArrowLeft className="h-4 w-4" />
            Pedidos
          </button>
          <div className="text-right">
            <p className="text-sm font-bold text-slate-900">{activeOrder.folio}</p>
            <p className="text-[11px] text-slate-500">{activeOrder.proveedor_nombre}</p>
          </div>
        </div>

        {/* Progreso general */}
        <div className="rounded-2xl bg-slate-900 p-3.5 text-white shadow-sm">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Progreso del pedido</span>
            <div className="flex items-center gap-2">
              {activeOrder.incidencias.length > 0 && (
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-300">
                  {activeOrder.incidencias.length} inc.
                </span>
              )}
              <span className="font-bold text-emerald-400">
                {totalEscaneados} / {activeOrder.totalUnidades} pares ({pctTotal}%)
              </span>
            </div>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-400 transition-all duration-200"
              style={{ width: `${Math.min(pctTotal, 100)}%` }}
            />
          </div>
        </div>

        {/* Controles de escaneo simultáneo: Láser + Cámara + Búsqueda manual */}
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
              <Keyboard className="h-3.5 w-3.5" />
              Pistola láser activa
            </span>
            <button
              type="button"
              onClick={openCamera}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white active:bg-slate-800"
            >
              <Camera className="h-4 w-4 text-emerald-400" />
              Escanear con cámara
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
              placeholder="Buscar modelo, talla, color o código..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </form>

          {manualResults.length > 0 && (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50">
              {manualResults.map((linea) => (
                <button
                  key={linea.id}
                  type="button"
                  onClick={() => {
                    processScannedCode(linea.sku.codigo_barras, 'manual');
                    setManualQuery('');
                  }}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-100"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{linea.sku.sku_codigo}</p>
                    <p className="text-[11px] text-slate-500">
                      Talla {linea.sku.talla} · {linea.sku.color} · {linea.sku.codigo_barras}
                    </p>
                  </div>
                  <span className="rounded-lg bg-slate-900 px-2 py-1 font-semibold text-white">
                    +1
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Tarjeta de confirmación o alerta inmediata */}
        {scanBanner && (
          <div
            className={`rounded-2xl border p-3.5 shadow-sm transition-all ${
              scanBanner.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                : scanBanner.type === 'surplus'
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-rose-300 bg-rose-50 text-rose-950'
            }`}
          >
            {scanBanner.type === 'success' ? (
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                      Escaneo OK · +1 Par
                    </p>
                    <p className="text-sm font-bold">{scanBanner.title}</p>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                      <span className="rounded bg-white px-2 py-0.5 font-mono font-semibold text-slate-800">
                        {scanBanner.skuCodigo}
                      </span>
                      <span className="rounded bg-emerald-200/70 px-2 py-0.5 font-semibold">
                        Talla {scanBanner.talla}
                      </span>
                      <span className="rounded bg-emerald-200/70 px-2 py-0.5 font-semibold">
                        {scanBanner.color}
                      </span>
                    </div>
                  </div>
                </div>
                <span className="rounded-xl bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white">
                  {scanBanner.progress}
                </span>
              </div>
            ) : (
              <div className="flex items-start gap-2.5">
                {scanBanner.type === 'surplus' ? (
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                ) : (
                  <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                )}
                <div>
                  <p className="text-sm font-bold">{scanBanner.title}</p>
                  <p className="mt-0.5 text-xs">{scanBanner.detail}</p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Lista de SKUs esperados con barra de progreso */}
        <div className="space-y-2.5">
          {activeOrder.lineas.map((linea) => {
            const ok = scannedCounts[linea.sku_id] || 0;
            const expected = linea.cantidad_esperada;
            const pct = expected > 0 ? Math.min(100, Math.round((ok / expected) * 100)) : 0;
            const isComplete = ok >= expected;

            return (
              <div
                key={linea.id}
                className={`rounded-2xl border bg-white p-3.5 shadow-sm ${
                  isComplete ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-slate-900">
                      {linea.producto?.nombre || 'Producto'}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-800">
                        {linea.sku?.sku_codigo}
                      </span>
                      <span className="font-medium">Talla {linea.sku?.talla}</span>
                      <span>•</span>
                      <span>{linea.sku?.color}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-400">
                      <Barcode className="h-3 w-3" />
                      <span className="font-mono">{linea.sku?.codigo_barras}</span>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1.5">
                    <span
                      className={`rounded-lg px-2 py-0.5 text-xs font-bold ${
                        isComplete
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-800'
                      }`}
                    >
                      {ok} / {expected}
                    </span>
                    <button
                      type="button"
                      onClick={() => processScannedCode(linea.sku.codigo_barras, 'touch')}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 active:bg-slate-200"
                    >
                      +1 manual
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      isComplete ? 'bg-emerald-500' : 'bg-slate-900'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Barra fija de acciones durante el escaneo */}
        <div className="fixed bottom-16 left-0 right-0 z-20 mx-auto max-w-md border-t border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsIncidenciaOpen(true)}
              className="flex-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-900 active:bg-amber-100"
            >
              ⚠️ Reportar incidencia
            </button>
            <button
              type="button"
              disabled={
                (totalEscaneados === 0 && activeOrder.incidencias.length === 0) || isSaving
              }
              onClick={handleConfirmReception}
              className="flex-1 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-bold text-white shadow-sm transition-opacity disabled:opacity-40 active:bg-emerald-700"
            >
              {isSaving ? 'Guardando...' : `Confirmar recepción (${totalEscaneados})`}
            </button>
          </div>
        </div>

        <CameraScannerModal
          isOpen={isCameraOpen}
          onClose={closeCamera}
          onDecode={handleCameraDecode}
        />

        <IncidenciaModal
          isOpen={isIncidenciaOpen}
          onClose={() => setIsIncidenciaOpen(false)}
          lineas={activeOrder.lineas}
          defaultSkuId={lastScannedSkuId}
          onSubmit={handleSaveIncidencia}
        />
      </div>
    );
  }

  // Lista de pedidos pendientes
  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Recepción de Mercancía</h2>
          <p className="text-xs text-slate-500">Pedidos de proveedor listos para auditar</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreatedNotice('');
            setIsNewPedidoOpen(true);
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white shadow-sm active:bg-slate-800"
        >
          <Plus className="h-4 w-4 text-emerald-400" />
          Nuevo Pedido
        </button>
      </div>

      {createdNotice && (
        <div className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{createdNotice}</span>
        </div>
      )}

      {lastCompletedReport && (
        <div className="space-y-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 shadow-sm">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <p className="text-sm font-bold">
                Recepción de {lastCompletedReport.pedido.folio} confirmada
              </p>
              <p className="text-xs text-emerald-800">
                +{lastCompletedReport.totalEscaneados} pares ingresados al inventario vendible
                {lastCompletedReport.incidencias.length > 0
                  ? ` · ${lastCompletedReport.incidencias.length} incidencia(s) registrada(s)`
                  : ''}
                .
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => shareOrDownloadPdf(lastCompletedReport)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm active:bg-emerald-700"
          >
            <Share2 className="h-4 w-4" />
            Compartir PDF por WhatsApp
          </button>
        </div>
      )}

      {data.pendientes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <PackageCheck className="mx-auto mb-2 h-10 w-10 text-emerald-500" />
          <p className="text-sm font-medium text-slate-700">Sin pedidos pendientes</p>
          <p className="mt-1 text-xs text-slate-500">
            Todos los pedidos esperados han sido recibidos e ingresados al inventario.
          </p>
        </div>
      ) : (
        data.pendientes.map((pedido) => (
          <div
            key={pedido.id}
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
          >
            <div className="border-b border-slate-100 bg-slate-900 px-4 py-3 text-white">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Truck className="h-4 w-4 text-emerald-400" />
                  <span className="text-sm font-bold">{pedido.folio}</span>
                </div>
                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                  {pedido.totalUnidades} pares esperados
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-300">{pedido.proveedor_nombre}</p>
            </div>

            <div className="divide-y divide-slate-100">
              {pedido.lineas.map((linea) => (
                <div key={linea.id} className="flex items-center justify-between px-4 py-2.5">
                  <div className="min-w-0 flex-1 pr-3">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {linea.producto?.nombre || 'Producto'}
                    </p>
                    <p className="text-xs text-slate-500">
                      <span className="font-mono font-medium text-slate-700">
                        {linea.sku?.sku_codigo}
                      </span>{' '}
                      · Talla {linea.sku?.talla} · {linea.sku?.color}
                    </p>
                  </div>
                  <span className="text-sm font-bold text-slate-900">
                    {linea.cantidad_esperada} u.
                  </span>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-100 bg-slate-50 p-3">
              <button
                type="button"
                onClick={() => handleOpenOrder(pedido.id)}
                className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white shadow-sm active:bg-slate-800"
              >
                Iniciar recepción por escaneo
              </button>
            </div>
          </div>
        ))
      )}

      {data.completados.length > 0 && (
        <div className="space-y-2 pt-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Recibidos recientemente
          </h3>
          {data.completados.map((pedido) => (
            <div
              key={pedido.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-800">{pedido.folio}</p>
                <p className="truncate text-xs text-slate-500">{pedido.proveedor_nombre}</p>
              </div>
              <button
                type="button"
                onClick={() => handleSharePedidoPdf(pedido)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 active:bg-slate-200"
              >
                <FileDown className="h-3.5 w-3.5" />
                PDF / WhatsApp
              </button>
            </div>
          ))}
        </div>
      )}

      <NuevoPedidoModal
        isOpen={isNewPedidoOpen}
        onClose={() => setIsNewPedidoOpen(false)}
        onCreated={(msg) => setCreatedNotice(msg)}
      />
    </div>
  );
}
