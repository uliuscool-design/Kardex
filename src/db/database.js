import Dexie from 'dexie';

export const db = new Dexie('pos_zapateria_db');

const SCHEMA_V1 = {
  empresas: '++id, nombre, rubro, moneda',
  productos: '++id, empresa_id, codigo_base, nombre, marca, activo',
  skus: '++id, producto_id, &codigo_barras, &sku_codigo, talla, color, activo',
  movimientos: '++id, empresa_id, sucursal_id, sku_id, tipo, referencia_tipo, referencia_id, fecha',
  pedidos_compra: '++id, empresa_id, folio, estado, fecha',
  pedido_detalles: '++id, pedido_id, sku_id',
  recepciones: '++id, pedido_id, fecha',
  recepcion_detalles: '++id, recepcion_id, sku_id',
  recepcion_incidencias: '++id, recepcion_id, pedido_id, sku_esperado_id, tipo_incidencia, fecha'
};

db.version(1).stores(SCHEMA_V1);

// v2: POS, usuarios/roles, auditoría, configuración por rubro, lotes y cierres de caja
db.version(2).stores({
  ...SCHEMA_V1,
  ventas: '++id, folio, fecha, estado, usuario_id, metodo_pago',
  venta_detalles: '++id, venta_id, sku_id',
  devoluciones: '++id, venta_id, sku_id, fecha',
  usuarios: '++id, rol, activo',
  auditoria: '++id, fecha, accion, entidad, usuario_id',
  configuracion: '&clave',
  lotes: '++id, sku_id, fecha_vencimiento',
  cierres_caja: '++id, fecha'
});

export const TIPOS_MOVIMIENTO = {
  entrada_compra: 'Entrada por compra',
  entrada_devolucion: 'Entrada por devolución',
  entrada_ajuste: 'Ajuste positivo',
  entrada_cuarentena: 'Entrada a cuarentena',
  salida_cuarentena: 'Salida de cuarentena',
  salida_venta: 'Salida por venta',
  salida_merma: 'Salida por merma',
  salida_ajuste: 'Ajuste negativo',
  ajuste: 'Ajuste'
};

/**
 * Calcula el stock actual por SKU sumando exclusivamente los registros de `movimientos`.
 * Regla de integridad: el stock nunca se edita manualmente.
 * El stock en cuarentena se lleva aparte y NUNCA suma al vendible.
 */
export function calcularStockPorSku(movimientos) {
  const stockMap = new Map();

  for (const mov of movimientos) {
    const current = stockMap.get(mov.sku_id) || { vendible: 0, cuarentena: 0 };
    const qty = Number(mov.cantidad) || 0;

    switch (mov.tipo) {
      case 'entrada_compra':
      case 'entrada_devolucion':
      case 'entrada_ajuste':
      case 'ajuste':
        current.vendible += qty;
        break;
      case 'salida_venta':
      case 'salida_ajuste':
        current.vendible -= qty;
        break;
      case 'salida_merma':
        // Las mermas resueltas desde cuarentena ya salieron vía salida_cuarentena
        if (mov.referencia_tipo !== 'resolucion_incidencia') current.vendible -= qty;
        break;
      case 'entrada_cuarentena':
        current.cuarentena += qty;
        break;
      case 'salida_cuarentena':
        current.cuarentena = Math.max(0, current.cuarentena - qty);
        break;
      default:
        break;
    }

    stockMap.set(mov.sku_id, current);
  }

  for (const value of stockMap.values()) {
    value.vendible = round3(value.vendible);
    value.cuarentena = round3(value.cuarentena);
  }

  return stockMap;
}

export function movimientoSigno(mov) {
  const qty = Number(mov.cantidad) || 0;
  if (['entrada_compra', 'entrada_devolucion', 'entrada_ajuste', 'ajuste'].includes(mov.tipo)) return qty;
  if (['salida_venta', 'salida_ajuste'].includes(mov.tipo)) return -qty;
  if (mov.tipo === 'salida_merma' && mov.referencia_tipo !== 'resolucion_incidencia') return -qty;
  return 0;
}

export async function getStockSku(skuId) {
  const movs = await db.movimientos.where('sku_id').equals(skuId).toArray();
  return calcularStockPorSku(movs).get(skuId) || { vendible: 0, cuarentena: 0 };
}

/** Unidades de lotes vencidos que no pueden venderse (módulo de lotes). */
export function unidadesVencidasPorSku(lotes, hoy = new Date()) {
  const map = new Map();
  const todayKey = toLocalDateKey(hoy);
  for (const lote of lotes || []) {
    if (!lote.activo || !(lote.cantidad_disponible > 0)) continue;
    if (lote.fecha_vencimiento && lote.fecha_vencimiento < todayKey) {
      map.set(lote.sku_id, (map.get(lote.sku_id) || 0) + lote.cantidad_disponible);
    }
  }
  return map;
}

export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function round3(n) {
  return Math.round((Number(n) || 0) * 1000) / 1000;
}

export function toLocalDateKey(value) {
  const d = value instanceof Date ? value : new Date(value);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatMoney(value, simbolo = '$') {
  return `${simbolo}${(Number(value) || 0).toFixed(2)}`;
}
