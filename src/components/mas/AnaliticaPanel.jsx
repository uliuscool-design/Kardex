import React, { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import { db, calcularStockPorSku, round2 } from '../../db/database';
import { useAuth } from '../../context/AuthContext';
import { exportSheetsToExcel, exportTablesToPdf } from '../../utils/exportReports';

export default function AnaliticaPanel() {
  const { negocio, moneda, canSeeCosts } = useAuth();

  const raw = useLiveQuery(async () => {
    const [
      productos,
      skus,
      movimientos,
      ventas,
      ventaDetalles,
      pedidos,
      pedidoDetalles,
      incidencias
    ] = await Promise.all([
      db.productos.toArray(),
      db.skus.toArray(),
      db.movimientos.toArray(),
      db.ventas.toArray(),
      db.venta_detalles.toArray(),
      db.pedidos_compra.toArray(),
      db.pedido_detalles.toArray(),
      db.recepcion_incidencias.toArray()
    ]);

    return {
      productos,
      skus,
      movimientos,
      ventas,
      ventaDetalles,
      pedidos,
      pedidoDetalles,
      incidencias
    };
  }, []);

  const stats = useMemo(() => {
    if (!raw) return null;
    const ventasValidasIds = new Set(
      raw.ventas.filter((v) => v.estado !== 'anulada').map((v) => v.id)
    );
    const prodMap = new Map(raw.productos.map((p) => [p.id, p]));
    const skuMap = new Map(raw.skus.map((s) => [s.id, s]));

    const porModelo = new Map();
    const porTalla = new Map();
    const porColor = new Map();
    const ultimaVentaSku = new Map();
    let ingresosNetos = 0;
    let costoVentas = 0;

    const ventaFechaMap = new Map(raw.ventas.map((v) => [v.id, v.fecha]));

    for (const d of raw.ventaDetalles) {
      if (!ventasValidasIds.has(d.venta_id)) continue;
      const netQty = Math.max(0, (d.cantidad || 0) - (d.cantidad_devuelta || 0));
      if (netQty <= 0) continue;

      const sku = skuMap.get(d.sku_id);
      const prod = sku ? prodMap.get(sku.producto_id) : null;
      const modeloLabel = prod ? `${prod.codigo_base} - ${prod.nombre}` : d.descripcion;
      const talla = d.talla || sku?.talla || 'U';
      const color = d.color || sku?.color || 'Único';
      const unitNet =
        d.cantidad > 0
          ? ((d.precio_unitario || 0) * d.cantidad - (d.descuento || 0)) / d.cantidad
          : 0;
      const ingreso = round2(unitNet * netQty);
      const costo = round2((d.costo_unitario || sku?.costo || 0) * netQty);

      ingresosNetos += ingreso;
      costoVentas += costo;

      const curMod = porModelo.get(modeloLabel) || { modelo: modeloLabel, unidades: 0, ingresos: 0, utilidad: 0 };
      curMod.unidades += netQty;
      curMod.ingresos = round2(curMod.ingresos + ingreso);
      curMod.utilidad = round2(curMod.utilidad + (ingreso - costo));
      porModelo.set(modeloLabel, curMod);

      porTalla.set(talla, (porTalla.get(talla) || 0) + netQty);
      porColor.set(color, (porColor.get(color) || 0) + netQty);

      const fechaV = ventaFechaMap.get(d.venta_id) || '';
      if (fechaV > (ultimaVentaSku.get(d.sku_id) || '')) {
        ultimaVentaSku.set(d.sku_id, fechaV);
      }
    }

    const topModelos = Array.from(porModelo.values()).sort((a, b) => b.unidades - a.unidades);
    const curvaTallas = Array.from(porTalla.entries())
      .map(([talla, unidades]) => ({ talla, unidades }))
      .sort((a, b) => b.unidades - a.unidades);
    const topColores = Array.from(porColor.entries())
      .map(([color, unidades]) => ({ color, unidades }))
      .sort((a, b) => b.unidades - a.unidades);

    // Productos con stock vendible > 0 sin ventas recientes
    const stockMap = calcularStockPorSku(raw.movimientos);
    const diasLimite = Number(negocio?.dias_sin_movimiento) || 30;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - diasLimite);
    const cutoffIso = cutoff.toISOString();

    const sinMovimiento = raw.skus
      .map((s) => {
        const st = stockMap.get(s.id)?.vendible || 0;
        const uv = ultimaVentaSku.get(s.id) || null;
        return {
          sku: s.sku_codigo,
          modelo: prodMap.get(s.producto_id)?.nombre || '',
          talla: s.talla,
          color: s.color,
          stock: st,
          ultimaVenta: uv
        };
      })
      .filter((item) => item.stock > 0 && (!item.ultimaVenta || item.ultimaVenta < cutoffIso));

    // % de incidencias por proveedor
    const provMap = new Map();
    const pedidoMap = new Map(raw.pedidos.map((p) => [p.id, p]));
    for (const det of raw.pedidoDetalles) {
      const ped = pedidoMap.get(det.pedido_id);
      if (!ped) continue;
      const prov = ped.proveedor_nombre || 'Proveedor';
      const cur = provMap.get(prov) || { proveedor: prov, esperadas: 0, defectuosas: 0 };
      cur.esperadas += Number(det.cantidad_esperada) || 0;
      provMap.set(prov, cur);
    }
    for (const inc of raw.incidencias) {
      if (inc.proveedor_nombre === 'Cliente (devolución)') continue;
      const prov =
        inc.proveedor_nombre || pedidoMap.get(inc.pedido_id)?.proveedor_nombre || 'Proveedor';
      const cur = provMap.get(prov) || { proveedor: prov, esperadas: 0, defectuosas: 0 };
      cur.defectuosas += Number(inc.cantidad_afectada) || 0;
      provMap.set(prov, cur);
    }

    const proveedores = Array.from(provMap.values()).map((p) => ({
      ...p,
      tasaPct: p.esperadas > 0 ? round2((p.defectuosas / p.esperadas) * 100) : 0
    }));

    return {
      ingresosNetos: round2(ingresosNetos),
      utilidadBruta: round2(ingresosNetos - costoVentas),
      topModelos,
      curvaTallas,
      topColores,
      sinMovimiento,
      proveedores
    };
  }, [raw, negocio]);

  if (!stats) {
    return <div className="p-4 text-center text-sm text-slate-500">Calculando métricas...</div>;
  }

  const maxTalla = Math.max(1, ...stats.curvaTallas.map((t) => t.unidades));

  const handleExportExcel = () => {
    exportSheetsToExcel('Reportes_Zapateria.xlsx', [
      {
        name: 'Top Modelos',
        rows: stats.topModelos.map((m) =>
          canSeeCosts
            ? { Modelo: m.modelo, Unidades: m.unidades, Ingresos: m.ingresos, Utilidad: m.utilidad }
            : { Modelo: m.modelo, Unidades: m.unidades, Ingresos: m.ingresos }
        )
      },
      { name: 'Curva de Tallas', rows: stats.curvaTallas },
      { name: 'Colores', rows: stats.topColores },
      { name: 'Sin Movimiento', rows: stats.sinMovimiento },
      { name: 'Proveedores Incidencias', rows: stats.proveedores }
    ]);
  };

  const handleExportPdf = () => {
    exportTablesToPdf({
      title: `Reporte Analítico — ${negocio.nombre}`,
      subtitle: `Generado: ${new Date().toLocaleString('es-ES')}`,
      filename: 'Reporte_Analitico_Zapateria.pdf',
      tables: [
        {
          heading: 'Top más vendidos por modelo',
          columns: canSeeCosts
            ? ['Modelo', 'Unidades', 'Ingresos', 'Utilidad']
            : ['Modelo', 'Unidades', 'Ingresos'],
          rows: stats.topModelos.map((m) =>
            canSeeCosts
              ? [m.modelo, String(m.unidades), `${moneda}${m.ingresos.toFixed(2)}`, `${moneda}${m.utilidad.toFixed(2)}`]
              : [m.modelo, String(m.unidades), `${moneda}${m.ingresos.toFixed(2)}`]
          )
        },
        {
          heading: 'Curva de tallas y colores más vendidos',
          columns: ['Talla / Color', 'Unidades vendidas'],
          rows: [
            ...stats.curvaTallas.map((t) => [`Talla ${t.talla}`, String(t.unidades)]),
            ...stats.topColores.map((c) => [`Color ${c.color}`, String(c.unidades)])
          ]
        },
        {
          heading: 'Calidad de proveedores (% incidencias)',
          columns: ['Proveedor', 'Esperadas', 'Con incidencia', '% Defectuoso'],
          rows: stats.proveedores.map((p) => [
            p.proveedor,
            String(p.esperadas),
            String(p.defectuosas),
            `${p.tasaPct}%`
          ])
        },
        {
          heading: 'SKUs con stock sin rotación reciente',
          columns: ['SKU', 'Modelo', 'Stock actual'],
          rows: stats.sinMovimiento.map((s) => [s.sku, s.modelo, String(s.stock)])
        }
      ]
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-bold text-slate-700">Exportar analítica completa</p>
          <p className="text-[11px] text-slate-500">Modelos, curva de tallas y proveedores</p>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-emerald-700"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-700"
          >
            <FileDown className="h-3.5 w-3.5" />
            PDF
          </button>
        </div>
      </div>

      {/* KPIs principales (utilidad solo Admin) */}
      <div className={`grid gap-2 ${canSeeCosts ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <div className="rounded-2xl bg-slate-900 p-3.5 text-white">
          <p className="text-[11px] text-slate-400">Ventas acumuladas netas</p>
          <p className="text-xl font-black text-emerald-400">
            {moneda}
            {stats.ingresosNetos.toFixed(2)}
          </p>
        </div>
        {canSeeCosts && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-950">
            <p className="text-[11px] text-emerald-700">Utilidad bruta (solo Admin)</p>
            <p className="text-xl font-black">
              {moneda}
              {stats.utilidadBruta.toFixed(2)}
            </p>
          </div>
        )}
      </div>

      {/* Top modelos */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
          Top vendidos por modelo
        </h4>
        {stats.topModelos.length === 0 ? (
          <p className="text-xs text-slate-400">Aún no hay ventas registradas.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {stats.topModelos.slice(0, 6).map((m) => (
              <div key={m.modelo} className="flex items-center justify-between py-2 text-xs">
                <div className="min-w-0 pr-2">
                  <p className="truncate font-bold text-slate-900">{m.modelo}</p>
                  <p className="text-[11px] text-slate-500">
                    {moneda}
                    {m.ingresos.toFixed(2)}
                    {canSeeCosts ? ` · Utilidad ${moneda}${m.utilidad.toFixed(2)}` : ''}
                  </p>
                </div>
                <span className="rounded-lg bg-slate-100 px-2 py-1 font-bold text-slate-800">
                  {m.unidades} u.
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Curva de tallas y colores */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
          Curva de Tallas y Colores
        </h4>
        {stats.curvaTallas.length === 0 ? (
          <p className="text-xs text-slate-400">Realiza ventas en Caja para ver la curva de tallas.</p>
        ) : (
          <div className="space-y-2">
            {stats.curvaTallas.map((t) => (
              <div key={t.talla} className="flex items-center gap-2 text-xs">
                <span className="w-14 font-bold text-slate-700">Talla {t.talla}</span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-slate-900"
                    style={{ width: `${Math.round((t.unidades / maxTalla) * 100)}%` }}
                  />
                </div>
                <span className="w-8 text-right font-mono font-bold">{t.unidades}</span>
              </div>
            ))}
            <div className="flex flex-wrap gap-1.5 pt-2">
              {stats.topColores.map((c) => (
                <span
                  key={c.color}
                  className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                >
                  {c.color}: {c.unidades}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Calidad de proveedores */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
          Incidencias por Proveedor
        </h4>
        {stats.proveedores.length === 0 ? (
          <p className="text-xs text-slate-400">Sin pedidos de proveedor registrados.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {stats.proveedores.map((p) => (
              <div key={p.proveedor} className="flex items-center justify-between py-2 text-xs">
                <div>
                  <p className="font-bold text-slate-900">{p.proveedor}</p>
                  <p className="text-[11px] text-slate-500">
                    {p.defectuosas} con falla / {p.esperadas} esperadas
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-bold ${
                    p.tasaPct > 5
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {p.tasaPct}% inc.
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Productos sin movimiento */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
          Inventario sin movimiento ({stats.sinMovimiento.length})
        </h4>
        {stats.sinMovimiento.length === 0 ? (
          <p className="text-xs text-slate-400">Todo el stock activo registra rotación reciente.</p>
        ) : (
          <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto">
            {stats.sinMovimiento.map((s) => (
              <div key={s.sku} className="flex items-center justify-between py-1.5 text-xs">
                <div>
                  <p className="font-mono font-bold text-slate-800">{s.sku}</p>
                  <p className="text-[11px] text-slate-500">
                    {s.modelo} · T{s.talla} · {s.color}
                  </p>
                </div>
                <span className="rounded-lg bg-amber-50 px-2 py-0.5 font-bold text-amber-800">
                  {s.stock} estancados
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
