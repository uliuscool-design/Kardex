import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import * as XLSX from 'xlsx';
import {
  Copy,
  Download,
  FileSpreadsheet,
  ListPlus,
  Search,
  Upload,
  X
} from 'lucide-react';
import { db } from '../db/database';
import { buildSkuCode, generateInternalBarcode } from '../utils/skuHelpers';

const TABS = [
  { id: 'manual', label: 'Manual', icon: ListPlus },
  { id: 'import', label: 'Excel / CSV', icon: FileSpreadsheet },
  { id: 'duplicate', label: 'Duplicar', icon: Copy }
];

const SAMPLE_CSV = [
  'codigo_barras,sku,modelo,color,talla,cantidad_esperada,costo',
  '750140900401,1409-Negro-40,1409,Negro,40,8,39.00',
  ',1880-Negro-39,1880,Negro,39,6,42.50',
  ',1880-Blanco-38,1880,Blanco,38,5,42.50'
].join('\n');

export default function NuevoPedidoModal({ isOpen, onClose, onCreated }) {
  const [mode, setMode] = useState('manual');
  const [proveedor, setProveedor] = useState('Calzados del Norte S.A.');
  const [folio, setFolio] = useState('');
  const [skuSearch, setSkuSearch] = useState('');
  const [manualQtys, setManualQtys] = useState({});

  const [importRows, setImportRows] = useState([]);
  const [importFileName, setImportFileName] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const catalog = useLiveQuery(async () => {
    const [skus, productos, pedidos, detalles] = await Promise.all([
      db.skus.toArray(),
      db.productos.toArray(),
      db.pedidos_compra.toArray(),
      db.pedido_detalles.toArray()
    ]);
    const prodMap = new Map(productos.map((p) => [p.id, p]));
    return {
      skus: skus.map((s) => ({ ...s, producto: prodMap.get(s.producto_id) })),
      pedidos: pedidos
        .map((p) => ({
          ...p,
          detalles: detalles.filter((d) => d.pedido_id === p.id)
        }))
        .sort((a, b) => b.id - a.id)
    };
  }, []);

  const nextDefaultFolio = useMemo(() => {
    const count = (catalog?.pedidos?.length || 0) + 1;
    return `OC-2026-${String(count).padStart(3, '0')}`;
  }, [catalog]);

  const filteredSkus = useMemo(() => {
    const list = catalog?.skus || [];
    const q = skuSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (s) =>
        s.sku_codigo.toLowerCase().includes(q) ||
        s.codigo_barras.toLowerCase().includes(q) ||
        s.talla.toLowerCase().includes(q) ||
        s.color.toLowerCase().includes(q) ||
        s.producto?.nombre?.toLowerCase().includes(q)
    );
  }, [catalog, skuSearch]);

  if (!isOpen) return null;

  const activeFolio = folio.trim() || nextDefaultFolio;

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla_pedido_zapateria.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setImportFileName(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

      const normalized = rawRows
        .map((row) => {
          const lower = {};
          for (const [k, v] of Object.entries(row)) {
            lower[String(k).trim().toLowerCase()] = v;
          }
          const cantidad = Number(lower.cantidad_esperada || lower.cantidad || 0);
          return {
            codigo_barras: String(lower.codigo_barras || lower.barcode || '').trim(),
            sku: String(lower.sku || lower.sku_codigo || '').trim(),
            modelo: String(lower.modelo || lower.codigo_base || '').trim(),
            color: String(lower.color || 'Único').trim(),
            talla: String(lower.talla || 'U').trim(),
            cantidad_esperada: cantidad,
            costo: Number(lower.costo || 0)
          };
        })
        .filter((r) => r.cantidad_esperada > 0 && (r.codigo_barras || r.sku || r.modelo));

      if (normalized.length === 0) {
        setError(
          'No se encontraron filas válidas. Revisa las columnas: codigo_barras/sku, modelo, color, talla, cantidad_esperada, costo.'
        );
      }
      setImportRows(normalized);
    } catch (err) {
      setError(err?.message || 'No se pudo leer el archivo Excel/CSV.');
      setImportRows([]);
    }
  };

  const handleSaveManual = async (e) => {
    e.preventDefault();
    setError('');
    const selectedEntries = Object.entries(manualQtys).filter(
      ([, qty]) => Number(qty) > 0
    );
    if (!proveedor.trim()) {
      setError('Ingresa el nombre del proveedor.');
      return;
    }
    if (selectedEntries.length === 0) {
      setError('Agrega al menos 1 SKU con cantidad esperada mayor a 0.');
      return;
    }

    setIsSaving(true);
    try {
      const now = new Date().toISOString();
      const skuMap = new Map((catalog?.skus || []).map((s) => [s.id, s]));

      await db.transaction('rw', [db.pedidos_compra, db.pedido_detalles], async () => {
        const pedidoId = await db.pedidos_compra.add({
          empresa_id: 1,
          proveedor_nombre: proveedor.trim(),
          folio: activeFolio,
          fecha: now,
          estado: 'pendiente'
        });

        for (const [skuIdStr, qty] of selectedEntries) {
          const skuId = Number(skuIdStr);
          const sku = skuMap.get(skuId);
          await db.pedido_detalles.add({
            pedido_id: pedidoId,
            sku_id: skuId,
            cantidad_esperada: Number(qty),
            costo_unitario: sku?.costo || 0
          });
        }
      });

      onCreated?.(`Pedido ${activeFolio} creado y listo para recibir.`);
      onClose();
    } catch (err) {
      setError(err?.message || 'Error al crear el pedido.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveImport = async (e) => {
    e.preventDefault();
    setError('');
    if (!proveedor.trim()) {
      setError('Ingresa el nombre del proveedor.');
      return;
    }
    if (importRows.length === 0) {
      setError('Sube un archivo .xlsx o .csv válido.');
      return;
    }

    setIsSaving(true);
    try {
      const now = new Date().toISOString();
      let createdSkusCount = 0;

      await db.transaction(
        'rw',
        [db.productos, db.skus, db.pedidos_compra, db.pedido_detalles],
        async () => {
          const existingProds = await db.productos.toArray();
          const existingSkus = await db.skus.toArray();

          const prodByBase = new Map(
            existingProds.map((p) => [p.codigo_base.toLowerCase(), p])
          );
          const skuByBarcode = new Map(
            existingSkus.map((s) => [s.codigo_barras.toLowerCase(), s])
          );
          const skuByCode = new Map(
            existingSkus.map((s) => [s.sku_codigo.toLowerCase(), s])
          );

          const pedidoId = await db.pedidos_compra.add({
            empresa_id: 1,
            proveedor_nombre: proveedor.trim(),
            folio: activeFolio,
            fecha: now,
            estado: 'pendiente'
          });

          for (const row of importRows) {
            let sku =
              (row.codigo_barras && skuByBarcode.get(row.codigo_barras.toLowerCase())) ||
              (row.sku && skuByCode.get(row.sku.toLowerCase()));

            if (!sku) {
              const modeloBase =
                row.modelo || (row.sku ? row.sku.split('-')[0] : 'IMP');
              let prod = prodByBase.get(modeloBase.toLowerCase());
              if (!prod) {
                const prodId = await db.productos.add({
                  empresa_id: 1,
                  codigo_base: modeloBase,
                  nombre: `Modelo ${modeloBase}`,
                  marca: 'Importado',
                  activo: true
                });
                prod = { id: prodId, codigo_base: modeloBase };
                prodByBase.set(modeloBase.toLowerCase(), prod);
              }

              const skuCodigo =
                row.sku || buildSkuCode(modeloBase, row.color, row.talla);
              let barcode = row.codigo_barras;
              if (!barcode) {
                do {
                  barcode = generateInternalBarcode(skuCodigo);
                } while (skuByBarcode.has(barcode.toLowerCase()));
              }

              const costo = row.costo > 0 ? row.costo : 35;
              const skuId = await db.skus.add({
                producto_id: prod.id,
                sku_codigo: skuCodigo,
                codigo_barras: barcode,
                talla: row.talla,
                color: row.color,
                precio: Number((costo * 1.6).toFixed(2)),
                costo,
                activo: true
              });

              sku = { id: skuId, sku_codigo: skuCodigo, codigo_barras: barcode, costo };
              skuByBarcode.set(barcode.toLowerCase(), sku);
              skuByCode.set(skuCodigo.toLowerCase(), sku);
              createdSkusCount += 1;
            }

            await db.pedido_detalles.add({
              pedido_id: pedidoId,
              sku_id: sku.id,
              cantidad_esperada: row.cantidad_esperada,
              costo_unitario: row.costo > 0 ? row.costo : sku.costo || 0
            });
          }
        }
      );

      onCreated?.(
        `Pedido ${activeFolio} importado (${importRows.length} líneas${
          createdSkusCount > 0 ? `, ${createdSkusCount} SKU(s) nuevos creados` : ''
        }).`
      );
      onClose();
    } catch (err) {
      setError(err?.message || 'Error al importar el pedido.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDuplicateOrder = async (sourceOrder) => {
    setError('');
    setIsSaving(true);
    try {
      const now = new Date().toISOString();
      const newFolio = folio.trim() || nextDefaultFolio;

      await db.transaction('rw', [db.pedidos_compra, db.pedido_detalles], async () => {
        const pedidoId = await db.pedidos_compra.add({
          empresa_id: sourceOrder.empresa_id || 1,
          proveedor_nombre: sourceOrder.proveedor_nombre,
          folio: newFolio,
          fecha: now,
          estado: 'pendiente'
        });

        for (const det of sourceOrder.detalles) {
          await db.pedido_detalles.add({
            pedido_id: pedidoId,
            sku_id: det.sku_id,
            cantidad_esperada: det.cantidad_esperada,
            costo_unitario: det.costo_unitario
          });
        }
      });

      onCreated?.(`Pedido ${newFolio} duplicado desde ${sourceOrder.folio}.`);
      onClose();
    } catch (err) {
      setError(err?.message || 'No se pudo duplicar el pedido.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-sm sm:items-center">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-4 py-3">
          <h3 className="text-sm font-bold text-slate-900">Nuevo Pedido Esperado</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Selector de modo */}
        <div className="grid grid-cols-3 gap-1.5 border-b border-slate-100 bg-slate-50 p-2.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = mode === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setMode(t.id);
                  setError('');
                }}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition-colors ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-white text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="space-y-3.5 p-4">
          {mode !== 'duplicate' && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Proveedor
                </label>
                <input
                  type="text"
                  value={proveedor}
                  onChange={(e) => setProveedor(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  N° Orden / Factura
                </label>
                <input
                  type="text"
                  value={folio}
                  onChange={(e) => setFolio(e.target.value)}
                  placeholder={nextDefaultFolio}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* MODO MANUAL */}
          {mode === 'manual' && (
            <form onSubmit={handleSaveManual} className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={skuSearch}
                  onChange={(e) => setSkuSearch(e.target.value)}
                  placeholder="Filtrar SKUs por modelo, talla o color..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                {filteredSkus.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs font-bold text-slate-900">
                        {s.sku_codigo}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {s.producto?.nombre} · T{s.talla} · {s.color}
                      </p>
                    </div>
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={manualQtys[s.id] ?? ''}
                      onChange={(e) =>
                        setManualQtys((prev) => ({ ...prev, [s.id]: e.target.value }))
                      }
                      className="w-16 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-center text-xs font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              {error && (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={isSaving}
                className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white shadow-sm disabled:opacity-50"
              >
                {isSaving ? 'Creando...' : `Crear pedido ${activeFolio}`}
              </button>
            </form>
          )}

          {/* MODO EXCEL / CSV */}
          {mode === 'import' && (
            <form onSubmit={handleSaveImport} className="space-y-3">
              <button
                type="button"
                onClick={handleDownloadSampleCsv}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Download className="h-3.5 w-3.5" />
                Descargar plantilla CSV de ejemplo
              </button>

              <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-4 text-center hover:border-slate-400">
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <Upload className="h-6 w-6 text-slate-500" />
                <span className="text-xs font-bold text-slate-800">
                  {importFileName || 'Seleccionar archivo .xlsx o .csv'}
                </span>
                <span className="text-[11px] text-slate-500">
                  Crea automáticamente productos/SKUs que no existan
                </span>
              </label>

              {importRows.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 text-xs">
                  <p className="mb-1.5 font-bold text-emerald-800">
                    {importRows.length} línea(s) listas para importar:
                  </p>
                  <div className="space-y-1">
                    {importRows.map((r, idx) => (
                      <div key={idx} className="flex justify-between text-[11px] text-slate-700">
                        <span className="font-mono">
                          {r.sku || `${r.modelo}-${r.color}-${r.talla}`}
                        </span>
                        <span className="font-bold">{r.cantidad_esperada} u.</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {error && (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={isSaving || importRows.length === 0}
                className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white shadow-sm disabled:opacity-50"
              >
                {isSaving ? 'Importando...' : `Importar y crear ${activeFolio}`}
              </button>
            </form>
          )}

          {/* MODO DUPLICAR */}
          {mode === 'duplicate' && (
            <div className="space-y-2.5">
              <p className="text-xs text-slate-500">
                Toca cualquier pedido anterior para clonarlo como pendiente en un toque:
              </p>

              {(catalog?.pedidos || []).length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  No hay pedidos anteriores para duplicar.
                </p>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto">
                  {(catalog?.pedidos || []).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleDuplicateOrder(p)}
                      className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left hover:border-slate-900 active:bg-slate-50"
                    >
                      <div>
                        <p className="text-xs font-bold text-slate-900">{p.folio}</p>
                        <p className="text-[11px] text-slate-500">
                          {p.proveedor_nombre} · {p.detalles.length} SKU(s)
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white">
                        <Copy className="h-3 w-3" />
                        Clonar
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {error && (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  {error}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
