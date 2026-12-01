import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, FileDown, FileSpreadsheet } from 'lucide-react';
import { db, round2, toLocalDateKey } from '../../db/database';
import { useAuth } from '../../context/AuthContext';
import { exportSheetsToExcel, exportTablesToPdf } from '../../utils/exportReports';
import { logAudit } from '../../utils/audit';

export default function CierreCajaPanel() {
  const { currentUser, negocio, moneda } = useAuth();
  const [fecha, setFecha] = useState(() => toLocalDateKey(new Date()));
  const [fondoInicial, setFondoInicial] = useState('100.00');
  const [efectivoContado, setEfectivoContado] = useState('');
  const [notas, setNotas] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  const data = useLiveQuery(async () => {
    const [ventas, devoluciones, cierres] = await Promise.all([
      db.ventas.toArray(),
      db.devoluciones.toArray(),
      db.cierres_caja.orderBy('fecha').reverse().limit(15).toArray()
    ]);
    return { ventas, devoluciones, cierres };
  }, []);

  const arqueo = useMemo(() => {
    const ventasDia = (data?.ventas || []).filter(
      (v) => toLocalDateKey(v.fecha) === fecha && v.estado !== 'anulada'
    );
    const anuladasDia = (data?.ventas || []).filter(
      (v) => toLocalDateKey(v.fecha) === fecha && v.estado === 'anulada'
    );
    const devsDia = (data?.devoluciones || []).filter(
      (d) => toLocalDateKey(d.fecha) === fecha && d.tipo === 'reembolso'
    );

    let efectivo = 0;
    let tarjeta = 0;
    let transferencia = 0;
    let credito = 0;

    for (const v of ventasDia) {
      if (v.pagos) {
        efectivo += Number(v.pagos.efectivo) || 0;
        tarjeta += Number(v.pagos.tarjeta) || 0;
        transferencia += Number(v.pagos.transferencia) || 0;
        credito += Number(v.pagos.credito) || 0;
      } else if (v.metodo_pago === 'efectivo') {
        efectivo += v.total;
      } else if (v.metodo_pago === 'tarjeta') {
        tarjeta += v.total;
      } else if (v.metodo_pago === 'transferencia') {
        transferencia += v.total;
      }
    }

    let reembolsoEfectivo = 0;
    let reembolsoOtros = 0;
    for (const d of devsDia) {
      if (d.metodo_reembolso === 'efectivo') reembolsoEfectivo += d.monto;
      else reembolsoOtros += d.monto;
    }

    const ventasBrutas = round2(ventasDia.reduce((s, v) => s + v.total, 0));
    const totalReembolsos = round2(reembolsoEfectivo + reembolsoOtros);
    const ventasNetas = round2(ventasBrutas - totalReembolsos);
    const fondo = round2(Number(fondoInicial) || 0);
    const efectivoEsperado = round2(fondo + efectivo - reembolsoEfectivo);

    return {
      numVentas: ventasDia.length,
      numAnuladas: anuladasDia.length,
      efectivo: round2(efectivo),
      tarjeta: round2(tarjeta),
      transferencia: round2(transferencia),
      credito: round2(credito),
      reembolsoEfectivo: round2(reembolsoEfectivo),
      reembolsoOtros: round2(reembolsoOtros),
      ventasBrutas,
      ventasNetas,
      fondo,
      efectivoEsperado
    };
  }, [data, fecha, fondoInicial]);

  const contadoNum = efectivoContado === '' ? arqueo.efectivoEsperado : Number(efectivoContado) || 0;
  const diferencia = round2(contadoNum - arqueo.efectivoEsperado);

  const handleGuardarCierre = async (e) => {
    e.preventDefault();
    const now = new Date().toISOString();
    const record = {
      fecha: now,
      dia: fecha,
      usuario_id: currentUser?.id ?? null,
      usuario_nombre: currentUser?.nombre ?? '',
      ...arqueo,
      efectivo_contado: round2(contadoNum),
      diferencia,
      notas: notas.trim()
    };
    const id = await db.cierres_caja.add(record);
    await logAudit({
      usuario: currentUser,
      accion: 'cierre_caja',
      entidad: 'cierre_caja',
      entidadId: id,
      despues: {
        dia: fecha,
        ventasNetas: arqueo.ventasNetas,
        efectivoEsperado: arqueo.efectivoEsperado,
        efectivoContado: round2(contadoNum),
        diferencia
      },
      detalle: `Cierre ${fecha}: dif. ${moneda}${diferencia.toFixed(2)}`
    });
    setSavedMsg(`Cierre del ${fecha} guardado correctamente.`);
    setNotas('');
  };

  const buildRows = () => [
    { Concepto: 'Fecha', Monto: fecha },
    { Concepto: 'Ventas válidas (#)', Monto: arqueo.numVentas },
    { Concepto: 'Ventas anuladas (#)', Monto: arqueo.numAnuladas },
    { Concepto: 'Cobros Efectivo', Monto: arqueo.efectivo },
    { Concepto: 'Cobros Tarjeta', Monto: arqueo.tarjeta },
    { Concepto: 'Cobros Transferencia', Monto: arqueo.transferencia },
    { Concepto: 'Saldo a favor aplicado', Monto: arqueo.credito },
    { Concepto: 'Reembolsos en Efectivo (-)', Monto: -arqueo.reembolsoEfectivo },
    { Concepto: 'Ventas Netas', Monto: arqueo.ventasNetas },
    { Concepto: 'Fondo inicial de caja', Monto: arqueo.fondo },
    { Concepto: 'Efectivo esperado en gaveta', Monto: arqueo.efectivoEsperado },
    { Concepto: 'Efectivo contado físico', Monto: round2(contadoNum) },
    { Concepto: 'Diferencia (Sobrante/Faltante)', Monto: diferencia }
  ];

  const handleExcel = () => {
    exportSheetsToExcel(`Arqueo_Caja_${fecha}.xlsx`, [{ name: 'Cierre de Caja', rows: buildRows() }]);
  };

  const handlePdf = () => {
    exportTablesToPdf({
      title: `Cierre y Arqueo de Caja — ${negocio.nombre}`,
      subtitle: `Día: ${fecha} · Cajero/Usuario: ${currentUser?.nombre || '-'}`,
      filename: `Arqueo_Caja_${fecha}.pdf`,
      tables: [
        {
          heading: 'Desglose por método de pago y arqueo de efectivo',
          columns: ['Concepto', 'Valor'],
          rows: buildRows().map((r) => [
            r.Concepto,
            typeof r.Monto === 'number' && !r.Concepto.includes('#')
              ? `${moneda}${r.Monto.toFixed(2)}`
              : String(r.Monto)
          ])
        }
      ]
    });
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <input
          type="date"
          value={fecha}
          onChange={(e) => {
            setFecha(e.target.value);
            setSavedMsg('');
          }}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800"
        />
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={handleExcel}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-emerald-700"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={handlePdf}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-700"
          >
            <FileDown className="h-3.5 w-3.5" />
            PDF
          </button>
        </div>
      </div>

      {/* Tarjetas de métodos de pago */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] text-slate-500">Efectivo cobrado</p>
          <p className="text-base font-black text-slate-900">
            {moneda}
            {arqueo.efectivo.toFixed(2)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] text-slate-500">Tarjeta</p>
          <p className="text-base font-black text-slate-900">
            {moneda}
            {arqueo.tarjeta.toFixed(2)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] text-slate-500">Transferencia</p>
          <p className="text-base font-black text-slate-900">
            {moneda}
            {arqueo.transferencia.toFixed(2)}
          </p>
        </div>
        <div className="rounded-2xl bg-slate-900 p-3 text-white">
          <p className="text-[11px] text-slate-400">
            Ventas netas ({arqueo.numVentas} tkt)
          </p>
          <p className="text-base font-black text-emerald-400">
            {moneda}
            {arqueo.ventasNetas.toFixed(2)}
          </p>
        </div>
      </div>

      {/* Formulario de arqueo físico */}
      <form
        onSubmit={handleGuardarCierre}
        className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Arqueo de Efectivo en Gaveta
        </h4>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Fondo inicial ({moneda})
            </label>
            <input
              type="number"
              step="0.01"
              value={fondoInicial}
              onChange={(e) => setFondoInicial(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Efectivo contado ({moneda})
            </label>
            <input
              type="number"
              step="0.01"
              placeholder={arqueo.efectivoEsperado.toFixed(2)}
              value={efectivoContado}
              onChange={(e) => setEfectivoContado(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold"
            />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-xs">
          <span>
            Esperado: <strong>{moneda}{arqueo.efectivoEsperado.toFixed(2)}</strong>
            {arqueo.reembolsoEfectivo > 0 && (
              <span className="text-rose-600">
                {' '}(−{moneda}{arqueo.reembolsoEfectivo.toFixed(2)} dev.)
              </span>
            )}
          </span>
          <span
            className={`font-black ${
              Math.abs(diferencia) < 0.01
                ? 'text-emerald-700'
                : diferencia > 0
                ? 'text-sky-700'
                : 'text-rose-600'
            }`}
          >
            Dif: {diferencia >= 0 ? '+' : ''}
            {moneda}
            {diferencia.toFixed(2)}
          </span>
        </div>

        <input
          type="text"
          value={notas}
          onChange={(e) => setNotas(e.target.value)}
          placeholder="Observaciones del turno (opcional)"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
        />

        {savedMsg && (
          <p className="flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            {savedMsg}
          </p>
        )}

        <button
          type="submit"
          className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white active:bg-slate-800"
        >
          Guardar cierre de turno
        </button>
      </form>

      {(data?.cierres || []).length > 0 && (
        <div className="space-y-1.5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Cierres guardados
          </h4>
          {data.cierres.map((c) => (
            <div
              key={c.id}
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              <div>
                <p className="font-bold text-slate-800">
                  {c.dia} · {c.usuario_nombre}
                </p>
                <p className="text-[11px] text-slate-500">
                  Neto {moneda}
                  {(c.ventasNetas || 0).toFixed(2)} · Contado {moneda}
                  {(c.efectivo_contado || 0).toFixed(2)}
                </p>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  Math.abs(c.diferencia || 0) < 0.01
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                Dif {moneda}
                {(c.diferencia || 0).toFixed(2)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
