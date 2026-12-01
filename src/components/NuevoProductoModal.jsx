import React, { useMemo, useState } from 'react';
import { Plus, Sparkles, X } from 'lucide-react';
import { db } from '../db/database';
import { useAuth } from '../context/AuthContext';
import { buildSkuCode, generateInternalBarcode } from '../utils/skuHelpers';
import { logAudit } from '../utils/audit';

const TALLAS_COMUNES = ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44'];
const COLORES_COMUNES = ['Negro', 'Blanco', 'Café', 'Rojo', 'Azul', 'Beige'];

export default function NuevoProductoModal({ isOpen, onClose }) {
  const { currentUser, canSeeCosts, moneda, modulos } = useAuth();
  const [codigoBase, setCodigoBase] = useState('');
  const [nombre, setNombre] = useState('');
  const [marca, setMarca] = useState('');
  const [precio, setPrecio] = useState('59.00');
  const [costo, setCosto] = useState('34.00');
  const [tipoVenta, setTipoVenta] = useState('unidad');
  const [requiereSerie, setRequiereSerie] = useState(false);

  const [tallas, setTallas] = useState(['38', '39', '40']);
  const [customTalla, setCustomTalla] = useState('');
  const [colores, setColores] = useState(['Negro']);
  const [customColor, setCustomColor] = useState('');
  const [customBarcodes, setCustomBarcodes] = useState({});

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const variantes = useMemo(() => {
    const base = codigoBase.trim() || 'MOD';
    const list = [];
    for (const color of colores) {
      for (const talla of tallas) {
        const skuCodigo = buildSkuCode(base, color, talla);
        list.push({
          skuCodigo,
          color,
          talla,
          barcode: customBarcodes[skuCodigo] || ''
        });
      }
    }
    return list;
  }, [codigoBase, tallas, colores, customBarcodes]);

  if (!isOpen) return null;

  const toggleItem = (list, setList, value) => {
    setList((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
    );
  };

  const addCustomTalla = () => {
    const clean = customTalla.trim();
    if (clean && !tallas.includes(clean)) {
      setTallas((prev) => [...prev, clean]);
    }
    setCustomTalla('');
  };

  const addCustomColor = () => {
    const clean = customColor.trim();
    if (clean && !colores.includes(clean)) {
      setColores((prev) => [...prev, clean]);
    }
    setCustomColor('');
  };

  const resetAndClose = () => {
    setCodigoBase('');
    setNombre('');
    setMarca('');
    setPrecio('59.00');
    setCosto('34.00');
    setTipoVenta('unidad');
    setRequiereSerie(false);
    setTallas(['38', '39', '40']);
    setColores(['Negro']);
    setCustomBarcodes({});
    setError('');
    onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!codigoBase.trim() || !nombre.trim()) {
      setError('Ingresa el código base y el nombre del modelo.');
      return;
    }
    if (tallas.length === 0 || colores.length === 0) {
      setError('Selecciona al menos una talla y un color.');
      return;
    }

    setIsSaving(true);
    try {
      let createdProdId = null;
      await db.transaction('rw', [db.productos, db.skus], async () => {
        const producto = await db.productos
          .where('codigo_base')
          .equals(codigoBase.trim())
          .first();

        let productoId = producto?.id;
        if (!productoId) {
          productoId = await db.productos.add({
            empresa_id: 1,
            codigo_base: codigoBase.trim(),
            nombre: nombre.trim(),
            marca: marca.trim() || 'Genérica',
            tipo_venta: modulos.peso ? tipoVenta : 'unidad',
            requiere_serie: modulos.series ? requiereSerie : false,
            activo: true
          });
        }
        createdProdId = productoId;

        const existingSkus = await db.skus.toArray();
        const usedCodes = new Set(existingSkus.map((s) => s.sku_codigo.toLowerCase()));
        const usedBarcodes = new Set(existingSkus.map((s) => s.codigo_barras));

        for (const v of variantes) {
          if (usedCodes.has(v.skuCodigo.toLowerCase())) {
            throw new Error(`El SKU ${v.skuCodigo} ya existe en el inventario.`);
          }

          let barcode = v.barcode.trim();
          if (!barcode) {
            do {
              barcode = generateInternalBarcode(v.skuCodigo);
            } while (usedBarcodes.has(barcode));
          } else if (usedBarcodes.has(barcode)) {
            throw new Error(`El código de barras ${barcode} ya está asignado a otro SKU.`);
          }

          usedCodes.add(v.skuCodigo.toLowerCase());
          usedBarcodes.add(barcode);

          await db.skus.add({
            producto_id: productoId,
            sku_codigo: v.skuCodigo,
            codigo_barras: barcode,
            talla: v.talla,
            color: v.color,
            precio: Number(precio) || 0,
            costo: canSeeCosts ? Number(costo) || 0 : 0,
            stock_minimo: 2,
            activo: true
          });
        }
      });

      await logAudit({
        usuario: currentUser,
        accion: 'alta_producto',
        entidad: 'producto',
        entidadId: createdProdId,
        despues: { codigo_base: codigoBase.trim(), nombre: nombre.trim(), variantes: variantes.length },
        detalle: `Modelo ${codigoBase.trim()} con ${variantes.length} variante(s)`
      });

      resetAndClose();
    } catch (err) {
      setError(err?.message || 'No se pudo guardar el producto.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-sm sm:items-center">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-4 py-3">
          <h3 className="text-sm font-bold text-slate-900">Nuevo Modelo / Variantes SKU</h3>
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-4">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Cód. Base *
              </label>
              <input
                type="text"
                value={codigoBase}
                onChange={(e) => setCodigoBase(e.target.value)}
                placeholder="1520"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>
            <div className="col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nombre del modelo *
              </label>
              <input
                type="text"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Tenis Casual 1520"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className={`grid gap-2 ${canSeeCosts ? 'grid-cols-3' : 'grid-cols-2'}`}>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Marca</label>
              <input
                type="text"
                value={marca}
                onChange={(e) => setMarca(e.target.value)}
                placeholder="StepPro"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Precio ({moneda})
              </label>
              <input
                type="number"
                step="0.01"
                value={precio}
                onChange={(e) => setPrecio(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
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
                  value={costo}
                  onChange={(e) => setCosto(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>
            )}
          </div>

          {(modulos.peso || modulos.series) && (
            <div className="flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs">
              {modulos.peso && (
                <label className="flex items-center gap-1.5 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={tipoVenta === 'peso'}
                    onChange={(e) => setTipoVenta(e.target.checked ? 'peso' : 'unidad')}
                  />
                  Venta por peso (kg)
                </label>
              )}
              {modulos.series && (
                <label className="flex items-center gap-1.5 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={requiereSerie}
                    onChange={(e) => setRequiereSerie(e.target.checked)}
                  />
                  Requiere N° de serie
                </label>
              )}
            </div>
          )}

          {/* Tallas */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Tallas / Medidas ({tallas.length} seleccionadas)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {Array.from(new Set([...TALLAS_COMUNES, ...tallas])).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => toggleItem(tallas, setTallas, t)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    tallas.includes(t)
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="mt-2 flex gap-1.5">
              <input
                type="text"
                value={customTalla}
                onChange={(e) => setCustomTalla(e.target.value)}
                placeholder="Otra talla / medida (ej. 37.5, U)"
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={addCustomTalla}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Agregar
              </button>
            </div>
          </div>

          {/* Colores */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Colores / Presentación ({colores.length} seleccionados)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {Array.from(new Set([...COLORES_COMUNES, ...colores])).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleItem(colores, setColores, c)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    colores.includes(c)
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            <div className="mt-2 flex gap-1.5">
              <input
                type="text"
                value={customColor}
                onChange={(e) => setCustomColor(e.target.value)}
                placeholder="Otro color (ej. Vino)"
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={addCustomColor}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Agregar
              </button>
            </div>
          </div>

          {/* Vista previa de SKUs */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-800">
                <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                {variantes.length} SKU(s) a generar
              </span>
              <span className="text-[11px] text-slate-500">
                Sin código = interno automático
              </span>
            </div>
            <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
              {variantes.map((v) => (
                <div key={v.skuCodigo} className="flex items-center gap-2">
                  <span className="w-32 shrink-0 truncate font-mono text-[11px] font-semibold text-slate-800">
                    {v.skuCodigo}
                  </span>
                  <input
                    type="text"
                    value={v.barcode}
                    onChange={(e) =>
                      setCustomBarcodes((prev) => ({
                        ...prev,
                        [v.skuCodigo]: e.target.value
                      }))
                    }
                    placeholder="Cód. barras (opcional)"
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={resetAndClose}
              className="flex-1 rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving || variantes.length === 0}
              className="flex-1 rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white shadow-sm disabled:opacity-50"
            >
              {isSaving ? 'Guardando...' : `Crear ${variantes.length} SKU(s)`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
