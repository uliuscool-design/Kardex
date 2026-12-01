import { db } from './database';
import { hashPin } from '../utils/security';

export const DEFAULT_NEGOCIO = {
  clave: 'negocio',
  nombre: 'Kardex',
  rubro: 'zapateria',
  moneda: '$',
  telefono_whatsapp: '',
  dias_sin_movimiento: 30,
  modulos: {
    lotes: false,
    series: false,
    peso: false
  }
};

let seedDefaultsPromise = null;
let seedDbPromise = null;

function isConstraintError(err) {
  return err?.name === 'ConstraintError' || err?.inner?.name === 'ConstraintError';
}

/** Usuarios por defecto (PIN editable por el Admin) y configuración del negocio. */
export function seedSystemDefaults() {
  if (!seedDefaultsPromise) {
    seedDefaultsPromise = db
      .transaction('rw', [db.usuarios, db.configuracion], async () => {
        if ((await db.usuarios.count()) === 0) {
          await db.usuarios.bulkAdd([
            { nombre: 'Dueño', rol: 'admin', pin_hash: hashPin('1234'), pin_por_defecto: true, activo: true },
            { nombre: 'Almacén', rol: 'almacen', pin_hash: hashPin('2222'), pin_por_defecto: true, activo: true },
            { nombre: 'Cajero', rol: 'cajero', pin_hash: hashPin('3333'), pin_por_defecto: true, activo: true }
          ]);
        }
        if (!(await db.configuracion.get('negocio'))) {
          await db.configuracion.put(DEFAULT_NEGOCIO);
        }
      })
      .catch((err) => {
        if (!isConstraintError(err)) throw err;
      });
  }
  return seedDefaultsPromise;
}

export function seedDatabaseIfEmpty() {
  if (!seedDbPromise) {
    seedDbPromise = (async () => {
      const productCount = await db.productos.count();
      if (productCount > 0) return;

      await db.transaction(
        'rw',
        [
          db.empresas,
          db.productos,
          db.skus,
          db.movimientos,
          db.pedidos_compra,
          db.pedido_detalles,
          db.recepcion_incidencias
        ],
        async () => {
          if ((await db.productos.count()) > 0) return;
          const empresaId = await db.empresas.add({
        nombre: 'Kardex',
        rubro: 'zapateria',
        moneda: 'USD'
      });

      const now = new Date().toISOString();

      // 3 modelos padre de calzado
      const p1409 = await db.productos.add({
        empresa_id: empresaId,
        codigo_base: '1409',
        nombre: 'Botín Urbano Cuero 1409',
        marca: 'StepPro',
        activo: true
      });

      const p2210 = await db.productos.add({
        empresa_id: empresaId,
        codigo_base: '2210',
        nombre: 'Tenis Running Air 2210',
        marca: 'Veloce',
        activo: true
      });

      const p3050 = await db.productos.add({
        empresa_id: empresaId,
        codigo_base: '3050',
        nombre: 'Mocasín Clásico 3050',
        marca: 'Dorian',
        activo: true
      });

      // SKUs independientes por variante Talla x Color
      const skuDefs = [
        {
          producto_id: p1409,
          sku_codigo: '1409-Negro-40',
          codigo_barras: '750140900401',
          talla: '40',
          color: 'Negro',
          precio: 68.0,
          costo: 39.0,
          stockInicial: 6
        },
        {
          producto_id: p1409,
          sku_codigo: '1409-Negro-41',
          codigo_barras: '750140900418',
          talla: '41',
          color: 'Negro',
          precio: 68.0,
          costo: 39.0,
          stockInicial: 4
        },
        {
          producto_id: p1409,
          sku_codigo: '1409-Rojo-38',
          codigo_barras: '750140900388',
          talla: '38',
          color: 'Rojo',
          precio: 68.0,
          costo: 39.0,
          stockInicial: 3
        },
        {
          producto_id: p2210,
          sku_codigo: '2210-Blanco-39',
          codigo_barras: '750221000395',
          talla: '39',
          color: 'Blanco',
          precio: 54.0,
          costo: 31.0,
          stockInicial: 8
        },
        {
          producto_id: p2210,
          sku_codigo: '2210-Azul-42',
          codigo_barras: '750221000425',
          talla: '42',
          color: 'Azul',
          precio: 54.0,
          costo: 31.0,
          stockInicial: 5
        },
        {
          producto_id: p3050,
          sku_codigo: '3050-Cafe-40',
          codigo_barras: '750305000404',
          talla: '40',
          color: 'Café',
          precio: 62.0,
          costo: 35.0,
          stockInicial: 2
        },
        {
          producto_id: p3050,
          sku_codigo: '3050-Negro-41',
          codigo_barras: '750305000411',
          talla: '41',
          color: 'Negro',
          precio: 62.0,
          costo: 35.0,
          stockInicial: 0
        }
      ];

      const skuIds = {};
      for (const def of skuDefs) {
        const skuId = await db.skus.add({
          producto_id: def.producto_id,
          sku_codigo: def.sku_codigo,
          codigo_barras: def.codigo_barras,
          talla: def.talla,
          color: def.color,
          precio: def.precio,
          costo: def.costo,
          activo: true
        });
        skuIds[def.sku_codigo] = skuId;

        // Movimientos iniciales para derivar el stock
        if (def.stockInicial > 0) {
          await db.movimientos.add({
            empresa_id: empresaId,
            sucursal_id: 1,
            sku_id: skuId,
            tipo: 'entrada_compra',
            cantidad: def.stockInicial,
            costo_unitario: def.costo,
            referencia_tipo: 'seed_inicial',
            referencia_id: 0,
            fecha: now,
            notas: 'Inventario inicial de apertura'
          });
        }
      }

      // 1 pedido pendiente de proveedor listo para recibir
      const pedidoId = await db.pedidos_compra.add({
        empresa_id: empresaId,
        proveedor_nombre: 'Calzados del Norte S.A.',
        folio: 'OC-2026-001',
        fecha: now,
        estado: 'pendiente'
      });

      const lineasPedido = [
        { sku_codigo: '1409-Negro-40', cantidad_esperada: 10, costo_unitario: 39.0 },
        { sku_codigo: '1409-Rojo-38', cantidad_esperada: 6, costo_unitario: 39.0 },
        { sku_codigo: '2210-Blanco-39', cantidad_esperada: 12, costo_unitario: 31.0 },
        { sku_codigo: '3050-Negro-41', cantidad_esperada: 8, costo_unitario: 35.0 }
      ];

          for (const linea of lineasPedido) {
            await db.pedido_detalles.add({
              pedido_id: pedidoId,
              sku_id: skuIds[linea.sku_codigo],
              cantidad_esperada: linea.cantidad_esperada,
              costo_unitario: linea.costo_unitario
            });
          }
        }
      );
    })().catch((err) => {
      if (!isConstraintError(err)) throw err;
    });
  }
  return seedDbPromise;
}
