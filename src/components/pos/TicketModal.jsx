import React, { useState } from 'react';
import { CheckCircle2, MessageCircle, Share2 } from 'lucide-react';
import { buildTicketText, METODOS_PAGO, openWhatsApp } from '../../utils/ventas';

export default function TicketModal({ venta, detalles, negocio, onClose, closeLabel = 'Nueva venta' }) {
  const [telefono, setTelefono] = useState('');
  const m = negocio?.moneda || '$';
  const text = buildTicketText({ venta, detalles, negocio });

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: `Ticket ${venta.folio}`, text });
        return;
      } catch {
        // cancelado
      }
    }
    openWhatsApp(text, telefono);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-sm sm:items-center">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white shadow-2xl">
        <div className="space-y-4 p-5">
          <div className="text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
            <h3 className="mt-2 text-lg font-black text-slate-900">
              {venta.estado === 'anulada' ? 'Venta anulada' : 'Venta registrada'}
            </h3>
            <p className="text-xs text-slate-500">
              {venta.folio} · {METODOS_PAGO[venta.metodo_pago] || venta.metodo_pago}
            </p>
          </div>

          <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs">
            {detalles.map((d) => (
              <div key={d.id ?? d.sku_id} className="flex justify-between gap-2">
                <span className="min-w-0 truncate">
                  {d.cantidad} × {d.descripcion} <span className="text-slate-500">T{d.talla} · {d.color}</span>
                </span>
                <span className="shrink-0 font-semibold">
                  {m}
                  {(d.precio_unitario * d.cantidad).toFixed(2)}
                </span>
              </div>
            ))}
            {venta.descuento > 0 && (
              <div className="flex justify-between text-amber-700">
                <span>Descuento</span>
                <span>
                  -{m}
                  {venta.descuento.toFixed(2)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-black">
              <span>Total</span>
              <span>
                {m}
                {venta.total.toFixed(2)}
              </span>
            </div>
            {venta.metodo_pago === 'efectivo' && venta.recibido > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Cambio</span>
                <span className="font-bold">
                  {m}
                  {(venta.cambio || 0).toFixed(2)}
                </span>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">WhatsApp del cliente (opcional)</label>
            <input
              type="tel"
              inputMode="tel"
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              placeholder="Ej. 5215512345678"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-5 gap-2">
            <button
              type="button"
              onClick={() => openWhatsApp(text, telefono)}
              className="col-span-4 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#25D366] py-3 text-sm font-bold text-white active:opacity-90"
            >
              <MessageCircle className="h-4 w-4" />
              Enviar ticket por WhatsApp
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center justify-center rounded-2xl border border-slate-200 text-slate-700"
              aria-label="Compartir"
            >
              <Share2 className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-2xl bg-slate-900 py-3 text-sm font-bold text-white"
          >
            {closeLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
