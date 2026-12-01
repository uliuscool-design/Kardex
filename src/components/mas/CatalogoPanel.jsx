import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Copy, MessageCircle } from 'lucide-react';
import { db, calcularStockPorSku, round3, unidadesVencidasPorSku } from '../../db/database';
import { useAuth } from '../../context/AuthContext';
import { openWhatsApp } from '../../utils/ventas';

export default function CatalogoPanel() {
  const { negocio, moneda, modulos } = useAuth();
  const [copied, setCopied] = useState(false);
  const [telefono, setTelefono] = useState('');

  const disponibles = useLiveQuery(async () => {
    const [productos, skus, movimientos, lotes] = await Promise.all([
      db.productos.toArray(),
      db.skus.toArray(),
      db.movimientos.toArray(),
      modulos.lotes ? db.lotes.toArray() : Promise.resolve([])
    ]);

    const stockMap = calcularStockPorSku(movimientos);
    const vencidos = modulos.lotes ? unidadesVencidasPorSku(lotes) : new Map();

    return productos
      .map((p) => {
        const vars = skus
          .filter((s) => s.producto_id === p.id && s.activo !== false)
          .map((s) => {
            const st = stockMap.get(s.id)?.vendible || 0;
            const disp = round3(st - (vencidos.get(s.id) || 0));
            return { ...s, disp };
          })
          .filter((s) => s.disp > 0);
        return { ...p, variantes: vars };
      })
      .filter((p) => p.variantes.length > 0);
  }, [modulos.lotes]);

  const catalogText = useMemo(() => {
    if (!disponibles || disponibles.length === 0) return '';
    const lines = [
      `🛍️ *Catálogo Disponible — ${negocio.nombre}*`,
      `_Stock real actualizado (${new Date().toLocaleDateString('es-ES')})_`,
      ''
    ];

    for (const p of disponibles) {
      lines.push(`*${p.nombre}* (${p.marca})`);
      for (const v of p.variantes) {
        lines.push(
          `  • Talla ${v.talla} · ${v.color} — *${moneda}${v.precio.toFixed(2)}* (${v.disp} disp.)`
        );
      }
      lines.push('');
    }
    lines.push('📲 Responde este mensaje con el modelo y talla para apartarlo.');
    return lines.join('\n');
  }, [disponibles, negocio.nombre, moneda]);

  const handleCopy = async () => {
    if (!catalogText) return;
    await navigator.clipboard?.writeText(catalogText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (!disponibles) {
    return <div className="p-4 text-center text-sm text-slate-500">Generando catálogo...</div>;
  }

  return (
    <div className="space-y-3.5">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h4 className="text-sm font-bold text-slate-900">Catálogo Virtual con Stock Real</h4>
        <p className="mt-0.5 text-xs text-slate-500">
          Solo incluye SKUs con stock vendible disponible (&gt; 0). Excluye agotados y cuarentena.
        </p>

        <div className="mt-3">
          <input
            type="tel"
            value={telefono}
            onChange={(e) => setTelefono(e.target.value)}
            placeholder="WhatsApp destino opcional (ej. 5215512345678)"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-slate-900 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="mt-2.5 flex gap-2">
          <button
            type="button"
            disabled={!catalogText}
            onClick={() => openWhatsApp(catalogText, telefono)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#25D366] py-2.5 text-xs font-bold text-white disabled:opacity-40"
          >
            <MessageCircle className="h-4 w-4" />
            Compartir por WhatsApp
          </button>
          <button
            type="button"
            disabled={!catalogText}
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-bold text-slate-700"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Copiado' : 'Copiar'}
          </button>
        </div>
      </div>

      {disponibles.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
          No hay SKUs con stock disponible mayor a 0 en este momento.
        </div>
      ) : (
        <div className="space-y-2.5">
          {disponibles.map((p) => (
            <div key={p.id} className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
              <div className="flex items-center justify-between">
                <h5 className="text-sm font-bold text-slate-900">{p.nombre}</h5>
                <span className="text-[11px] font-semibold text-slate-400">{p.marca}</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {p.variantes.map((v) => (
                  <span
                    key={v.id}
                    className="rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900"
                  >
                    T{v.talla} · {v.color} · <strong>{moneda}{v.precio.toFixed(2)}</strong> ({v.disp})
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
