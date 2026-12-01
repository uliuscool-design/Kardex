import {
  db,
  calcularStockPorSku,
  round2,
  round3,
  toLocalDateKey,
  unidadesVencidasPorSku
} from '../db/database';

export const METODOS_PAGO = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
  mixto: 'Mixto',
  credito: 'Saldo a favor (cambio)'
};

export const ESTADOS_VENTA = {
  completada: { label: 'Completada', className: 'bg-emerald-100 text-emerald-700' },
  devolucion_parcial: { label: 'Devolución parcial', className: 'bg-amber-100 text-amber-800' },
  devuelta: { label: 'Devuelta', className: 'bg-slate-200 text-slate-700' },
  anulada: { label: 'Anulada', className: 'bg-rose-100 text-rose-700' }
};

export function calcularTotales(items, descuento) {
  const subtotal = round2(items.reduce((s, i) => s + i.precio_unitario * i.cantidad, 0));
  let descuentoMonto = 0;
  if (descuento && Number(descuento.valor) > 0) {
    descuentoMonto =
      descuento.tipo === 'porcentaje'
        ? (subtotal * Math.min(Number(descuento.valor), 100)) / 100
        : Math.min(Number(descuento.valor), subtotal);
  }
  descuentoMonto = round2(descuentoMonto);
  return { subtotal, descuentoMonto, total: round2(subtotal - descuentoMonto) };
}

function distribuirDescuento(items, subtotal, descuentoMonto) {
  let acumulado = 0;
  return items.map((item, idx) => {
    if (idx === items.length - 1) return round2(descuentoMonto - acumulado);
    const share = subtotal > 0 ? round2((descuentoMonto * item.precio_unitario * item.cantidad) / subtotal) : 0;
    acumulado += share;
    return share;
  });
}

function movimientoBase(usuario, now) {
  return { empresa_id: 1, sucursal_id: 1, fecha: now, usuario_id: usuario?.id ?? null };
}

/**
 * Registra una venta con bloqueo estricto de stock (nunca negativo, cuarentena excluida),
 * asignación FIFO de lotes (si el módulo está activo) y movimientos salida_venta.
 */
export async function registrarVenta({
  items,
  descuento,
  metodo,
  pagos,
  recibido,
  cambio,
  usuario,
  modulos = {},
  saldoFavorOrigen = null
}) {
  if (!items?.length) throw new Error('El carrito está vacío.');
  const { subtotal, descuentoMonto, total } = calcularTotales(items, descuento);
  const shares = distribuirDescuento(items, subtotal, descuentoMonto);
  const now = new Date().toISOString();
  const base = movimientoBase(usuario, now);
  let ventaId;
  const detallesCreados = [];

  await db.transaction('rw', [db.ventas, db.venta_detalles, db.movimientos, db.lotes], async () => {
    const lotesTodos = modulos.lotes ? await db.lotes.toArray() : [];
    const vencidos = unidadesVencidasPorSku(lotesTodos);

    // Bloqueo estricto: se verifica de nuevo contra el Kardex dentro de la transacción
    const requeridoPorSku = new Map();
    for (const it of items) {
      requeridoPorSku.set(it.sku.id, round3((requeridoPorSku.get(it.sku.id) || 0) + it.cantidad));
    }
    for (const [skuId, requerido] of requeridoPorSku) {
      const movs = await db.movimientos.where('sku_id').equals(skuId).toArray();
      const stock = calcularStockPorSku(movs).get(skuId) || { vendible: 0 };
      const disponible = round3(stock.vendible - (modulos.lotes ? vencidos.get(skuId) || 0 : 0));
      if (!(requerido > 0) || disponible < requerido) {
        const it = items.find((i) => i.sku.id === skuId);
        throw new Error(
          `Stock insuficiente para ${it.sku.sku_codigo}: disponible ${Math.max(0, disponible)}, solicitado ${requerido}.`
        );
      }
    }

    const count = await db.ventas.count();
    const folio = `V-${String(count + 1).padStart(5, '0')}`;

    ventaId = await db.ventas.add({
      folio,
      fecha: now,
      usuario_id: usuario?.id ?? null,
      usuario_nombre: usuario?.nombre ?? '',
      subtotal,
      descuento: descuentoMonto,
      descuento_detalle: descuentoMonto > 0 ? { tipo: descuento.tipo, valor: Number(descuento.valor) } : null,
      descuento_autorizado_por: descuentoMonto > 0 ? descuento.autorizadoPor?.nombre ?? null : null,
      total,
      metodo_pago: metodo,
      pagos,
      recibido: recibido ?? null,
      cambio: cambio ?? 0,
      estado: 'completada',
      saldo_favor_origen: saldoFavorOrigen
    });

    const todayKey = toLocalDateKey(new Date());

    for (let idx = 0; idx < items.length; idx += 1) {
      const it = items[idx];
      const lotesAsignados = [];

      if (modulos.lotes) {
        let restante = it.cantidad;
        const lotesSku = lotesTodos
          .filter(
            (l) =>
              l.sku_id === it.sku.id &&
              l.activo &&
              l.cantidad_disponible > 0 &&
              !(l.fecha_vencimiento && l.fecha_vencimiento < todayKey)
          )
          .sort((a, b) => (a.fecha_vencimiento || '9999').localeCompare(b.fecha_vencimiento || '9999'));

        for (const lote of lotesSku) {
          if (restante <= 0) break;
          const tomar = Math.min(restante, lote.cantidad_disponible);
          lote.cantidad_disponible = round3(lote.cantidad_disponible - tomar);
          await db.lotes.update(lote.id, { cantidad_disponible: lote.cantidad_disponible });
          lotesAsignados.push({ lote_id: lote.id, codigo_lote: lote.codigo_lote, cantidad: tomar });
          restante = round3(restante - tomar);
        }
      }

      const detalle = {
        venta_id: ventaId,
        sku_id: it.sku.id,
        sku_codigo: it.sku.sku_codigo,
        descripcion: it.producto?.nombre || it.sku.sku_codigo,
        talla: it.sku.talla,
        color: it.sku.color,
        cantidad: it.cantidad,
        precio_unitario: it.precio_unitario,
        costo_unitario: it.sku.costo || 0,
        descuento: shares[idx],
        importe: round2(it.precio_unitario * it.cantidad - shares[idx]),
        serie: it.serie || '',
        lotes_asignados: lotesAsignados,
        cantidad_devuelta: 0
      };
      const detalleId = await db.venta_detalles.add(detalle);
      detallesCreados.push({ ...detalle, id: detalleId });

      const asignado = lotesAsignados.reduce((s, l) => s + l.cantidad, 0);
      for (const l of lotesAsignados) {
        await db.movimientos.add({
          ...base,
          sku_id: it.sku.id,
          lote_id: l.lote_id,
          tipo: 'salida_venta',
          cantidad: l.cantidad,
          costo_unitario: it.sku.costo || 0,
          referencia_tipo: 'venta',
          referencia_id: ventaId,
          notas: `Venta ${folio} (lote ${l.codigo_lote})`
        });
      }
      const resto = round3(it.cantidad - asignado);
      if (resto > 0) {
        await db.movimientos.add({
          ...base,
          sku_id: it.sku.id,
          lote_id: null,
          tipo: 'salida_venta',
          cantidad: resto,
          costo_unitario: it.sku.costo || 0,
          referencia_tipo: 'venta',
          referencia_id: ventaId,
          notas: `Venta ${folio}`
        });
      }
    }
  });

  return { venta: await db.ventas.get(ventaId), detalles: detallesCreados };
}

async function restaurarLotes(detalle, cantidad) {
  const asignados = (detalle.lotes_asignados || []).map((a) => ({ ...a }));
  let restante = cantidad;
  for (let i = asignados.length - 1; i >= 0 && restante > 0; i -= 1) {
    const a = asignados[i];
    const libre = round3(a.cantidad - (a.devuelto || 0));
    const devolver = Math.min(libre, restante);
    if (devolver <= 0) continue;
    const lote = await db.lotes.get(a.lote_id);
    if (lote) {
      await db.lotes.update(lote.id, { cantidad_disponible: round3(lote.cantidad_disponible + devolver) });
    }
    a.devuelto = round3((a.devuelto || 0) + devolver);
    restante = round3(restante - devolver);
  }
  return asignados;
}

/** Anula una venta: nunca se borra; genera entradas de devolución al Kardex. */
export async function anularVenta({ ventaId, motivo, usuario, autorizadoPor }) {
  const now = new Date().toISOString();
  const base = movimientoBase(usuario, now);
  let ventaAntes;

  await db.transaction('rw', [db.ventas, db.venta_detalles, db.movimientos, db.lotes], async () => {
    const venta = await db.ventas.get(ventaId);
    if (!venta) throw new Error('Venta no encontrada.');
    if (venta.estado === 'anulada') throw new Error('La venta ya estaba anulada.');
    ventaAntes = venta;

    const detalles = await db.venta_detalles.where('venta_id').equals(ventaId).toArray();
    for (const d of detalles) {
      const pendiente = round3(d.cantidad - (d.cantidad_devuelta || 0));
      if (pendiente <= 0) continue;
      const lotes = await restaurarLotes(d, pendiente);
      await db.movimientos.add({
        ...base,
        sku_id: d.sku_id,
        tipo: 'entrada_devolucion',
        cantidad: pendiente,
        costo_unitario: d.costo_unitario,
        referencia_tipo: 'anulacion',
        referencia_id: ventaId,
        notas: `Anulación ${venta.folio}: ${motivo}`
      });
      await db.venta_detalles.update(d.id, { cantidad_anulada: pendiente, lotes_asignados: lotes });
    }

    await db.ventas.update(ventaId, {
      estado: 'anulada',
      anulada_fecha: now,
      anulada_por: usuario?.nombre ?? null,
      anulacion_autorizada_por: autorizadoPor?.nombre ?? null,
      motivo_anulacion: motivo
    });
  });

  return ventaAntes;
}

/**
 * Devolución / cambio parcial o total. El producto regresa a stock vendible
 * (entrada_devolucion) o a cuarentena (entrada_cuarentena) si viene defectuoso.
 */
export async function registrarDevolucion({
  ventaId,
  lineas,
  destino,
  tipo,
  metodoReembolso,
  motivo,
  usuario,
  autorizadoPor
}) {
  const now = new Date().toISOString();
  const base = movimientoBase(usuario, now);
  let montoTotal = 0;
  let folio = '';
  let estadoFinal = '';

  await db.transaction(
    'rw',
    [db.ventas, db.venta_detalles, db.movimientos, db.lotes, db.devoluciones, db.recepcion_incidencias],
    async () => {
      const venta = await db.ventas.get(ventaId);
      if (!venta) throw new Error('Venta no encontrada.');
      if (venta.estado === 'anulada') throw new Error('No se puede devolver una venta anulada.');
      folio = venta.folio;

      const detalles = await db.venta_detalles.where('venta_id').equals(ventaId).toArray();
      const seleccion = lineas.filter((l) => Number(l.cantidad) > 0);
      if (seleccion.length === 0) throw new Error('Selecciona al menos un artículo a devolver.');

      for (const l of seleccion) {
        const d = detalles.find((x) => x.id === l.detalleId);
        if (!d) continue;
        const cantidad = round3(Number(l.cantidad));
        const max = round3(d.cantidad - (d.cantidad_devuelta || 0));
        if (cantidad > max) throw new Error(`Solo quedan ${max} unidad(es) de ${d.sku_codigo} por devolver.`);

        const unit = d.cantidad > 0 ? (d.precio_unitario * d.cantidad - (d.descuento || 0)) / d.cantidad : 0;
        const monto = round2(unit * cantidad);
        montoTotal += monto;

        const devId = await db.devoluciones.add({
          venta_id: ventaId,
          folio_venta: venta.folio,
          detalle_id: d.id,
          sku_id: d.sku_id,
          sku_codigo: d.sku_codigo,
          cantidad,
          monto,
          destino,
          tipo,
          metodo_reembolso: tipo === 'cambio' ? 'cambio' : metodoReembolso,
          motivo,
          fecha: now,
          usuario_id: usuario?.id ?? null,
          usuario_nombre: usuario?.nombre ?? '',
          autorizado_por: autorizadoPor?.nombre ?? null
        });

        let lotes = d.lotes_asignados || [];
        if (destino === 'stock') {
          lotes = await restaurarLotes(d, cantidad);
          await db.movimientos.add({
            ...base,
            sku_id: d.sku_id,
            tipo: 'entrada_devolucion',
            cantidad,
            costo_unitario: d.costo_unitario,
            referencia_tipo: 'devolucion',
            referencia_id: devId,
            notas: `Devolución ${venta.folio}: ${motivo}`
          });
        } else {
          const incId = await db.recepcion_incidencias.add({
            recepcion_id: null,
            pedido_id: null,
            sku_esperado_id: d.sku_id,
            sku_encontrado_id: d.sku_id,
            tipo_incidencia: 'Devolución de cliente',
            cantidad_afectada: cantidad,
            foto_url: '',
            accion_tomada: 'cuarentena',
            notas: motivo || 'Devolución de cliente (defectuoso)',
            proveedor_nombre: 'Cliente (devolución)',
            folio: venta.folio,
            estado: 'abierta',
            resolucion: null,
            fecha: now
          });
          await db.movimientos.add({
            ...base,
            sku_id: d.sku_id,
            tipo: 'entrada_cuarentena',
            cantidad,
            costo_unitario: d.costo_unitario,
            referencia_tipo: 'devolucion',
            referencia_id: incId,
            notas: `Devolución defectuosa ${venta.folio}: ${motivo}`
          });
        }

        d.cantidad_devuelta = round3((d.cantidad_devuelta || 0) + cantidad);
        await db.venta_detalles.update(d.id, { cantidad_devuelta: d.cantidad_devuelta, lotes_asignados: lotes });
      }

      const todoDevuelto = detalles.every((d) => (d.cantidad_devuelta || 0) >= d.cantidad);
      estadoFinal = todoDevuelto ? 'devuelta' : 'devolucion_parcial';
      await db.ventas.update(ventaId, { estado: estadoFinal });
    }
  );

  return { monto: round2(montoTotal), folio, estado: estadoFinal };
}

export function buildTicketText({ venta, detalles, negocio }) {
  const m = negocio?.moneda || '$';
  const money = (n) => `${m}${(Number(n) || 0).toFixed(2)}`;
  const lines = [
    `*${negocio?.nombre || 'Kardex'}*`,
    `Ticket: ${venta.folio}`,
    `Fecha: ${new Date(venta.fecha).toLocaleString('es-ES')}`,
    `Atendió: ${venta.usuario_nombre || '-'}`,
    '------------------------------'
  ];

  for (const d of detalles) {
    lines.push(`${d.cantidad} x ${d.descripcion}`);
    lines.push(`   Talla ${d.talla} · ${d.color} (${d.sku_codigo})`);
    lines.push(`   ${money(d.precio_unitario)} c/u = ${money(d.precio_unitario * d.cantidad)}`);
    if (d.serie) lines.push(`   N° serie: ${d.serie}`);
    if (d.lotes_asignados?.length) {
      lines.push(`   Lote: ${d.lotes_asignados.map((l) => l.codigo_lote).join(', ')}`);
    }
  }

  lines.push('------------------------------');
  lines.push(`Subtotal: ${money(venta.subtotal)}`);
  if (venta.descuento > 0) lines.push(`Descuento: -${money(venta.descuento)}`);
  lines.push(`*TOTAL: ${money(venta.total)}*`);
  lines.push(`Pago: ${METODOS_PAGO[venta.metodo_pago] || venta.metodo_pago}`);

  const p = venta.pagos || {};
  if (venta.metodo_pago === 'mixto' || p.credito > 0) {
    if (p.credito > 0) lines.push(`  Saldo a favor: ${money(p.credito)}`);
    if (p.efectivo) lines.push(`  Efectivo: ${money(p.efectivo)}`);
    if (p.tarjeta) lines.push(`  Tarjeta: ${money(p.tarjeta)}`);
    if (p.transferencia) lines.push(`  Transferencia: ${money(p.transferencia)}`);
  }
  if (venta.metodo_pago === 'efectivo' && venta.recibido) {
    lines.push(`Recibido: ${money(venta.recibido)} · Cambio: ${money(venta.cambio)}`);
  }
  if (venta.estado === 'anulada') lines.push('*** VENTA ANULADA ***');
  lines.push('');
  lines.push('¡Gracias por su compra! 👟');
  lines.push('Cambios con ticket dentro de los 30 días.');
  return lines.join('\n');
}

export function openWhatsApp(text, phone = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  const url = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank', 'noopener');
}
