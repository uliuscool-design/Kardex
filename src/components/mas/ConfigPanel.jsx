import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, KeyRound, ShieldCheck, Sliders, Upload } from 'lucide-react';
import { db } from '../../db/database';
import { useAuth } from '../../context/AuthContext';
import { hashPin, isValidPin, ROLES } from '../../utils/security';
import { ACCIONES_AUDITORIA, logAudit } from '../../utils/audit';
import {
  downloadDatabaseBackupJson,
  restoreDatabaseFromJsonFile
} from '../../utils/exportReports';

const RUBROS = [
  { id: 'zapateria', label: 'Zapatería / Tienda de Ropa' },
  { id: 'abarrotes', label: 'Abarrotes / Alimentos' },
  { id: 'farmacia', label: 'Farmacia / Perfumería' },
  { id: 'ferreteria', label: 'Ferretería / Repuestos' },
  { id: 'electronica', label: 'Electrónica / Celulares' }
];

export default function ConfigPanel() {
  const { currentUser, negocio, usuarios } = useAuth();

  const [nombre, setNombre] = useState(negocio.nombre || '');
  const [rubro, setRubro] = useState(negocio.rubro || 'zapateria');
  const [moneda, setMoneda] = useState(negocio.moneda || '$');
  const [diasSinMov, setDiasSinMov] = useState(String(negocio.dias_sin_movimiento || 30));
  const [modulos, setModulos] = useState(negocio.modulos || {});

  const [editingUserId, setEditingUserId] = useState(null);
  const [editNombre, setEditNombre] = useState('');
  const [editPin, setEditPin] = useState('');

  const [statusMsg, setStatusMsg] = useState(null);

  const auditoria = useLiveQuery(
    () => db.auditoria.orderBy('fecha').reverse().limit(60).toArray(),
    []
  );

  const handleSaveNegocio = async (e) => {
    e.preventDefault();
    const updated = {
      clave: 'negocio',
      nombre: nombre.trim() || 'Mi Negocio',
      rubro,
      moneda: moneda.trim() || '$',
      dias_sin_movimiento: Math.max(1, Number(diasSinMov) || 30),
      modulos
    };
    await db.configuracion.put(updated);
    await logAudit({
      usuario: currentUser,
      accion: 'config_negocio',
      entidad: 'configuracion',
      antes: negocio,
      despues: updated,
      detalle: `Rubro: ${rubro} · Módulos actualizados`
    });
    setStatusMsg({ type: 'ok', text: 'Configuración del negocio guardada.' });
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    if (!editingUserId) return;
    if (editPin && !isValidPin(editPin)) {
      setStatusMsg({ type: 'error', text: 'El PIN debe tener exactamente 4 dígitos numéricos.' });
      return;
    }

    const patch = { nombre: editNombre.trim() || 'Usuario' };
    if (editPin) {
      patch.pin_hash = hashPin(editPin);
      patch.pin_por_defecto = false;
    }
    await db.usuarios.update(editingUserId, patch);
    await logAudit({
      usuario: currentUser,
      accion: 'cambio_pin',
      entidad: 'usuario',
      entidadId: editingUserId,
      despues: { nombre: patch.nombre, pin_actualizado: Boolean(editPin) },
      detalle: `Usuario actualizado: ${patch.nombre}`
    });
    setEditingUserId(null);
    setEditPin('');
    setStatusMsg({ type: 'ok', text: 'Usuario / PIN actualizado correctamente.' });
  };

  const handleBackupDownload = async () => {
    await logAudit({
      usuario: currentUser,
      accion: 'respaldo_descarga',
      entidad: 'base_datos',
      detalle: 'Descarga de copia de seguridad JSON'
    });
    await downloadDatabaseBackupJson(negocio.nombre);
    setStatusMsg({ type: 'ok', text: 'Copia de seguridad JSON descargada.' });
  };

  const handleBackupRestore = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await restoreDatabaseFromJsonFile(file);
      await logAudit({
        usuario: currentUser,
        accion: 'respaldo_restauracion',
        entidad: 'base_datos',
        detalle: `Restaurado desde ${file.name}`
      });
      setStatusMsg({ type: 'ok', text: 'Base de datos restaurada con éxito.' });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.message || 'Error al restaurar respaldo.' });
    }
  };

  return (
    <div className="space-y-4">
      {statusMsg && (
        <p
          className={`rounded-xl px-3 py-2 text-xs font-semibold ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800'
              : 'bg-rose-50 text-rose-700'
          }`}
        >
          {statusMsg.text}
        </p>
      )}

      {/* Negocio y Módulos por Rubro */}
      <form
        onSubmit={handleSaveNegocio}
        className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-slate-700" />
          <h4 className="text-sm font-bold text-slate-900">Negocio y Módulos por Rubro</h4>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">Nombre</label>
            <input
              type="text"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Moneda</label>
            <input
              type="text"
              value={moneda}
              onChange={(e) => setMoneda(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">Rubro</label>
            <select
              value={rubro}
              onChange={(e) => setRubro(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
            >
              {RUBROS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Días s/mov.
            </label>
            <input
              type="number"
              min="1"
              value={diasSinMov}
              onChange={(e) => setDiasSinMov(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold"
            />
          </div>
        </div>

        <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
          <p className="font-bold text-slate-700">Módulos opcionales configurables:</p>
          {[
            {
              key: 'lotes',
              title: 'Lotes y vencimientos con alerta FIFO',
              desc: 'Alimentos / Farmacia: bloquea lotes vencidos y descuenta el más próximo a vencer.'
            },
            {
              key: 'series',
              title: 'Números de serie / IMEI por unidad',
              desc: 'Electrónica / Ferretería: registra serie única en el ticket de venta.'
            },
            {
              key: 'peso',
              title: 'Venta por peso y códigos de balanza (prefijo 2x)',
              desc: 'Abarrotes / Granel: soporta fracciones en kg y etiquetas EAN-13 de balanza.'
            }
          ].map((m) => (
            <label key={m.key} className="flex cursor-pointer items-start gap-2.5 pt-1">
              <input
                type="checkbox"
                checked={Boolean(modulos[m.key])}
                onChange={(e) =>
                  setModulos((prev) => ({ ...prev, [m.key]: e.target.checked }))
                }
                className="mt-0.5 h-4 w-4 rounded"
              />
              <div>
                <p className="font-semibold text-slate-900">{m.title}</p>
                <p className="text-[11px] text-slate-500">{m.desc}</p>
              </div>
            </label>
          ))}
        </div>

        <button
          type="submit"
          className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white"
        >
          Guardar configuración
        </button>
      </form>

      {/* Gestión de Usuarios y PINs */}
      <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-slate-700" />
          <h4 className="text-sm font-bold text-slate-900">Usuarios y PIN Rápido (4 dígitos)</h4>
        </div>

        <div className="divide-y divide-slate-100">
          {(usuarios || []).map((u) => (
            <div key={u.id} className="py-2">
              <div className="flex items-center justify-between text-xs">
                <div>
                  <p className="font-bold text-slate-900">{u.nombre}</p>
                  <p className="text-[11px] text-slate-500">{ROLES[u.rol]?.label}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingUserId(editingUserId === u.id ? null : u.id);
                    setEditNombre(u.nombre);
                    setEditPin('');
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700"
                >
                  Cambiar PIN
                </button>
              </div>

              {editingUserId === u.id && (
                <form onSubmit={handleSaveUser} className="mt-2 flex gap-1.5">
                  <input
                    type="text"
                    value={editNombre}
                    onChange={(e) => setEditNombre(e.target.value)}
                    placeholder="Nombre"
                    className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={editPin}
                    onChange={(e) => setEditPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="Nuevo PIN"
                    className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    OK
                  </button>
                </form>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Copia de seguridad JSON */}
      <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h4 className="text-sm font-bold text-slate-900">Copia de Seguridad Offline (JSON)</h4>
        <p className="text-xs text-slate-500">
          Descarga o restaura toda la base local (productos, SKUs, Kardex, recepciones, ventas y auditoría).
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleBackupDownload}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white"
          >
            <Download className="h-4 w-4 text-emerald-400" />
            Descargar JSON
          </button>
          <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-bold text-slate-700">
            <Upload className="h-4 w-4" />
            Restaurar JSON
            <input
              type="file"
              accept="application/json,.json"
              onChange={handleBackupRestore}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Bitácora de Auditoría */}
      <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <h4 className="text-sm font-bold text-slate-900">
            Bitácora de Auditoría ({auditoria?.length || 0})
          </h4>
        </div>
        <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
          {(auditoria || []).length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-400">Sin eventos auditados aún.</p>
          ) : (
            (auditoria || []).map((a) => (
              <div key={a.id} className="py-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">
                    {ACCIONES_AUDITORIA[a.accion] || a.accion}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {new Date(a.fecha).toLocaleString('es-ES', {
                      dateStyle: 'short',
                      timeStyle: 'short'
                    })}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600">
                  Usuario: <strong>{a.usuario_nombre}</strong>
                  {a.autorizado_por ? ` · Autorizó: ${a.autorizado_por}` : ''}
                </p>
                {a.detalle && <p className="text-[11px] text-slate-500">{a.detalle}</p>}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
