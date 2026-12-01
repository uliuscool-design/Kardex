import { db } from '../db/database';

/**
 * Registra una acción crítica en la tabla `auditoria` (antes / después).
 * Llamar FUERA de transacciones que no incluyan la tabla auditoria.
 */
export async function logAudit({
  usuario,
  accion,
  entidad,
  entidadId = null,
  antes = null,
  despues = null,
  autorizadoPor = null,
  detalle = ''
}) {
  try {
    return await db.auditoria.add({
      fecha: new Date().toISOString(),
      usuario_id: usuario?.id ?? null,
      usuario_nombre: usuario?.nombre ?? 'Sistema',
      rol: usuario?.rol ?? null,
      accion,
      entidad,
      entidad_id: entidadId,
      datos_antes: antes,
      datos_despues: despues,
      autorizado_por: autorizadoPor ? autorizadoPor.nombre : null,
      detalle
    });
  } catch (err) {
    console.error('No se pudo registrar auditoría:', err);
    return null;
  }
}

export const ACCIONES_AUDITORIA = {
  login: 'Inicio de sesión',
  logout: 'Cierre de sesión',
  bloqueo_inactividad: 'Bloqueo por inactividad',
  venta: 'Venta registrada',
  descuento_venta: 'Descuento autorizado',
  anulacion_venta: 'Anulación de venta',
  devolucion_venta: 'Devolución / cambio',
  ajuste_stock: 'Ajuste manual de stock',
  cambio_precio: 'Cambio de precio / costo',
  cambio_stock_minimo: 'Cambio de stock mínimo',
  resolucion_cuarentena: 'Resolución de cuarentena',
  incidencia: 'Incidencia registrada',
  recepcion: 'Recepción confirmada',
  alta_producto: 'Alta de producto / SKU',
  alta_lote: 'Alta de lote',
  cierre_caja: 'Cierre de caja',
  config_negocio: 'Configuración del negocio',
  cambio_pin: 'Cambio de usuario / PIN',
  respaldo_descarga: 'Descarga de respaldo',
  respaldo_restauracion: 'Restauración de respaldo'
};
