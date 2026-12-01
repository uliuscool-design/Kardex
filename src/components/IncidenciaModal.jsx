import React, { useEffect, useState } from 'react';
import { AlertTriangle, Camera, Check, X } from 'lucide-react';
import { compressImageToBase64 } from '../utils/imageCompress';

const TIPOS_INCIDENCIA = [
  'Faltante',
  'Sobrante',
  'Talla incorrecta',
  'Color incorrecto',
  'Par disparejo',
  'Producto dañado',
  'Caja dañada',
  'Modelo incorrecto'
];

const ACCIONES_INCIDENCIA = [
  { id: 'cuarentena', label: 'Enviar a Cuarentena (retenido)' },
  { id: 'rechazar', label: 'Rechazar (devolver)' },
  { id: 'aceptar_nota', label: 'Aceptar con nota' }
];

export default function IncidenciaModal({
  isOpen,
  onClose,
  lineas,
  defaultSkuId,
  onSubmit
}) {
  const [skuId, setSkuId] = useState('');
  const [tipo, setTipo] = useState('Producto dañado');
  const [cantidad, setCantidad] = useState(1);
  const [descripcion, setDescripcion] = useState('');
  const [accion, setAccion] = useState('cuarentena');
  const [fotoBase64, setFotoBase64] = useState('');
  const [isCompressing, setIsCompressing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const initialSku = defaultSkuId || lineas[0]?.sku_id || '';
    setSkuId(String(initialSku));
    setTipo('Producto dañado');
    setCantidad(1);
    setDescripcion('');
    setAccion('cuarentena');
    setFotoBase64('');
    setError('');
  }, [isOpen, defaultSkuId, lineas]);

  if (!isOpen) return null;

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsCompressing(true);
    setError('');
    try {
      const compressed = await compressImageToBase64(file, 800, 0.7);
      setFotoBase64(compressed);
    } catch (err) {
      setError(err?.message || 'Error al procesar la foto.');
    } finally {
      setIsCompressing(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!skuId) {
      setError('Selecciona el SKU afectado.');
      return;
    }
    if (!descripcion.trim()) {
      setError('Describe lo encontrado realmente (campo obligatorio).');
      return;
    }
    if (!fotoBase64) {
      setError('La foto de evidencia es obligatoria para registrar la incidencia.');
      return;
    }
    const qty = Number(cantidad);
    if (!Number.isFinite(qty) || qty < 1) {
      setError('La cantidad afectada debe ser al menos 1.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit({
        skuId: Number(skuId),
        tipo,
        cantidad: qty,
        descripcion: descripcion.trim(),
        accion,
        fotoBase64
      });
      onClose();
    } catch (err) {
      setError(err?.message || 'No se pudo guardar la incidencia.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-sm sm:items-center">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-4 py-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-500" />
            <h3 className="text-sm font-bold text-slate-900">Reportar Incidencia</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 p-4">
          {/* SKU afectado */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              SKU afectado
            </label>
            <select
              value={skuId}
              onChange={(e) => setSkuId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            >
              {lineas.map((l) => (
                <option key={l.sku_id} value={l.sku_id}>
                  {l.sku?.sku_codigo} — Talla {l.sku?.talla} ({l.sku?.color})
                </option>
              ))}
            </select>
          </div>

          {/* Tipo y cantidad */}
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Motivo / Tipo
              </label>
              <select
                value={tipo}
                onChange={(e) => setTipo(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              >
                {TIPOS_INCIDENCIA.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Cant.
              </label>
              <input
                type="number"
                min="1"
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Descripción obligatoria */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Descripción real encontrada *
            </label>
            <textarea
              rows={2}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder='Ej. "Caja dice 40, zapato es 42" o "Suela despegada"'
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>

          {/* Foto obligatoria */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Foto de evidencia * (obligatoria)
            </label>
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-3 text-center transition-colors hover:border-slate-400">
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoChange}
                className="hidden"
              />
              {isCompressing ? (
                <span className="text-xs font-medium text-slate-600">
                  Comprimiendo imagen...
                </span>
              ) : fotoBase64 ? (
                <div className="w-full space-y-1.5">
                  <img
                    src={fotoBase64}
                    alt="Evidencia"
                    className="mx-auto max-h-36 rounded-lg object-contain"
                  />
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                    <Check className="h-3.5 w-3.5" />
                    Foto lista (toca para reemplazar)
                  </span>
                </div>
              ) : (
                <>
                  <Camera className="h-6 w-6 text-slate-500" />
                  <span className="text-xs font-medium text-slate-700">
                    Tomar foto o adjuntar evidencia
                  </span>
                </>
              )}
            </label>
          </div>

          {/* Selector de acción */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Acción a tomar
            </label>
            <div className="space-y-1.5">
              {ACCIONES_INCIDENCIA.map((item) => (
                <label
                  key={item.id}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                    accion === item.id
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="accion_incidencia"
                    value={item.id}
                    checked={accion === item.id}
                    onChange={() => setAccion(item.id)}
                    className="hidden"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
            {(accion === 'cuarentena' || accion === 'rechazar') && (
              <p className="mt-1.5 text-[11px] text-rose-600">
                No ingresará al stock vendible: se registrará en <strong>entrada_cuarentena</strong>.
              </p>
            )}
          </div>

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isCompressing}
              className="flex-1 rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-slate-950 shadow-sm disabled:opacity-50 active:bg-amber-600"
            >
              {isSubmitting ? 'Guardando...' : 'Guardar incidencia'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
