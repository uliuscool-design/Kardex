import React, { useState } from 'react';
import { BarChart3, Calculator, Settings, Share2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import CierreCajaPanel from './CierreCajaPanel';
import AnaliticaPanel from './AnaliticaPanel';
import CatalogoPanel from './CatalogoPanel';
import ConfigPanel from './ConfigPanel';

export default function MasView() {
  const { isAdmin } = useAuth();
  const [section, setSection] = useState('cierre');

  const sections = [
    { id: 'cierre', label: 'Cierre Caja', icon: Calculator },
    { id: 'analitica', label: 'Reportes', icon: BarChart3 },
    { id: 'catalogo', label: 'Catálogo WA', icon: Share2 },
    ...(isAdmin ? [{ id: 'config', label: 'Config', icon: Settings }] : [])
  ];

  return (
    <div className="space-y-4 p-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Reportes, Cierre y Más</h2>
        <p className="text-xs text-slate-500">
          Arqueo diario, analítica, catálogo WhatsApp
          {isAdmin ? ', rubros y auditoría' : ''}
        </p>
      </div>

      <div
        className="grid gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm"
        style={{ gridTemplateColumns: `repeat(${sections.length}, minmax(0, 1fr))` }}
      >
        {sections.map((s) => {
          const Icon = s.icon;
          const active = section === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              className={`flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-bold transition-colors ${
                active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{s.label}</span>
            </button>
          );
        })}
      </div>

      {section === 'cierre' && <CierreCajaPanel />}
      {section === 'analitica' && <AnaliticaPanel />}
      {section === 'catalogo' && <CatalogoPanel />}
      {section === 'config' && isAdmin && <ConfigPanel />}
    </div>
  );
}
