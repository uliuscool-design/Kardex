# App de Inventario y Punto de Venta (POS) con Escaneo

**Versión:** 1.0 | **Fecha:** 2026-12-01

---

## 1. Resumen Ejecutivo

Aplicación de inventario y punto de venta (POS) diseñada inicialmente para zapaterías y tiendas de ropa, con arquitectura modular escalable a otros rubros (abarrotes, farmacia, ferretería, electrónica). Resuelve el control deficiente de mercancía derivado de hojas borrosas, códigos ilegibles y recepciones sin verificación.

**Propuesta de valor:** Eliminar faltantes en la recepción de mercancía mediante validación por escaneo, reporte de incidencias con evidencia fotográfica en cuarentena y cobro rápido en caja compatible con lectores láser estándar.

---

## 2. Problema y Oportunidad

### Dolores operativos actuales (Zapatería / Ropa)
* Códigos de barras borrosos o ilegibles en hojas de control manual.
* Faltantes detectados fuera de plazo de reclamo al proveedor.
* Ingreso al stock vendible de mercancía dañada, con talla/color erróneo o pares disparejos.
* Descuadres constantes de inventario por manejo de variantes agrupadas en lugar de SKUs individuales.
* Exposición de costos y márgenes de ganancia al personal de caja.

### Oportunidades frente a la competencia
* Recepción tratada como auditoría física con cuarentena y evidencia fotográfica (no como simple formulario).
* Gestión real de variantes (`Talla × Color`) como SKU independiente.
* Bloqueo estricto de ventas sin stock (sin saldos negativos).
* Compatibilidad universal con pistolas láser USB/Bluetooth sin hardware propietario.

---

## 3. Público Objetivo

* **Nicho inicial:** Zapaterías y tiendas de ropa (1 a 5 sucursales) que operan con papel, Excel o POS genéricos y ya poseen lectores láser básicos.
* **Expansión futura:** Abarrotes/comida (lotes y vencimientos), farmacias, ferreterías y electrónica (números de serie).

---

## 4. Diferenciadores Clave

1. **Control de calidad en recepción:** Valida talla, color, modelo y estado físico. Los artículos con fallas entran en **cuarentena** (no al stock vendible) con foto obligatoria y generan un reporte PDF/Excel para reclamo al proveedor.
2. **Variantes como SKU independiente:** Cada combinación (`Modelo-Color-Talla`) posee código de barras, precio, costo y kardex propios.
3. **Integración universal de escáneres:** Captura mediante emulación de teclado (*keyboard wedge* con detección por velocidad de pulsación), respaldo con cámara del teléfono y búsqueda manual.
4. **Seguridad por roles y Kardex inmutable:** El inventario solo cambia mediante movimientos registrados; los cajeros nunca visualizan costos ni márgenes.
5. **Núcleo configurable:** Base de datos única con atributos opcionales por rubro (lote, caducidad, peso, serie).

---

## 5. Alcance Funcional por Módulos

### 5.1 Recepción de Mercancía (Prioridad MVP)
* Carga de pedido esperado (manual, importación CSV/Excel o duplicación de pedido previo).
* Escaneo continuo con confirmación sonora/háptica y detección de duplicados.
* Comparación automática en tiempo real: *Esperado vs. Recibido OK vs. Faltantes vs. Sobrantes*.
* Exportación de reporte de diferencias en PDF/Excel compartible por WhatsApp o correo.

### 5.2 Incidencias y Cuarentena (Prioridad MVP)
* **Tipos:** Faltante, sobrante, talla incorrecta, color incorrecto, par disparejo, producto dañado, caja dañada, modelo incorrecto.
* **Flujo rápido:** Botón fijo `Reportar incidencia` durante el escaneo → selección de motivo → foto obligatoria con cámara → acción (`Rechazar` / `Retener en cuarentena` / `Aceptar con nota`).
* **Métrica de proveedores:** Historial acumulativo y tasa de entregas defectuosas por proveedor.

### 5.3 Inventario y Kardex
* Stock calculado exclusivamente por suma de movimientos (`entrada_compra`, `entrada_devolucion`, `entrada_ajuste`, `salida_venta`, `salida_merma`, `salida_ajuste`, `transferencia`, `entrada_cuarentena`).
* Bloqueo de venta con stock $\le 0$.
* Alertas de stock mínimo, sugerencia de recompra y detección de inventario sin rotación.

### 5.4 Punto de Venta (POS)
* Escaneo rápido a nivel de SKU con visualización de precio y disponibilidad exacta.
* Pagos múltiples (efectivo, tarjeta, transferencia, mixto), cierre/arqueo de caja y comprobante digital por WhatsApp.
* Descuentos, devoluciones y anulaciones protegidos por PIN/autorización de administrador.

### 5.5 Usuarios, Roles y Seguridad
* **Admin / Dueño:** Control total, costos, reportes financieros, auditoría y aprobación de cuarentena.
* **Almacén / Recepción:** Carga de pedidos, escaneo de entradas y registro de incidencias.
* **Cajero / Vendedor:** Ventas, consulta de stock y cierre de turno (sin acceso a costos ni ajustes).
* Autenticación segura (hash bcrypt/argon2), PIN rápido en caja, cierre por inactividad y log de auditoría (`antes/después`).

### 5.6 Reportes y Módulos de Expansión
* Ventas por modelo/color/talla, curva de tallas, rotación, rentabilidad, cierre de caja e incidencias por proveedor.
* *Expansión:* Gestión FIFO por lotes y vencimientos (alimentos/farmacia), códigos de balanza (prefijo `2x`), impresión térmica de etiquetas y catálogo web sincronizado con stock real.

---

## 6. Arquitectura Técnica

### Stack Tecnológico
* **Frontend (Móvil / Caja):** PWA en React + Vite + Tailwind CSS (instalable en Android/Windows sin tiendas de aplicaciones).
* **Escaneo:** `html5-qrcode` (cámara) + Listener global *Keyboard Wedge* (pistolas láser) + App puente nativa (Fase 3 para captura en segundo plano en escritorio).
* **Backend y Base de Datos:** PostgreSQL (Supabase) con API REST, autenticación JWT y Row Level Security (RLS).
* **Modo Offline:** IndexedDB (`Dexie.js`) con cola de sincronización local-first.
* **Almacenamiento y Reportes:** Cloud Storage (fotos de incidencias) + `jsPDF` y `SheetJS` (generación local de PDF/Excel).

---

## 7. Modelo de Base de Datos

### Reglas de integridad
1. El stock nunca se modifica directamente; se deriva de la tabla `movimiento`.
2. Toda operación comercial ocurre sobre `sku` (nunca sobre el producto padre).
3. Aislamiento multitenant mediante `empresa_id` y borrado lógico (`activo = false`).

### Diagrama de Entidades
```text
EMPRESA (tenant)
 ├── SUCURSAL
 ├── USUARIO (rol)
 ├── PROVEEDOR
 ├── PRODUCTO (modelo padre: ej. "1409")
 │    └── SKU (unidad vendible: ej. "1409-Negro-40")
 │         └── LOTE (opcional)
 │              └── MOVIMIENTO (kardex)
 ├── PEDIDO_COMPRA ──► RECEPCION ──► RECEPCION_INCIDENCIA
 ├── VENTA ──► DETALLE_VENTA
 └── AUDITORIA
```

### Esquema de Tablas Principales

| Tabla | Campos Clave |
| :--- | :--- |
| **`empresa`** | `id` (PK), `nombre`, `rubro`, `modulos_activos` (JSON), `moneda` |
| **`producto`** | `id` (PK), `empresa_id` (FK), `codigo_base`, `nombre`, `categoria_id`, `marca`, `tipo_venta` (unidad/peso), `usa_variantes`, `requiere_lote`, `requiere_vencimiento`, `requiere_serie`, `activo` |
| **`sku`** | `id` (PK), `producto_id` (FK), `codigo_barras` (UNIQUE), `sku_codigo` (UNIQUE), `atributos` (JSON: talla, color), `precio`, `costo`, `activo` |
| **`lote`** | `id` (PK), `sku_id` (FK), `codigo_lote`, `fecha_vencimiento`, `activo` |
| **`movimiento`** | `id` (PK), `empresa_id`, `sucursal_id`, `sku_id` (FK), `lote_id` (FK), `tipo`, `cantidad`, `costo_unitario`, `referencia_tipo`, `referencia_id`, `usuario_id`, `fecha`, `notas` |
| **`pedido_compra`** | `id` (PK), `proveedor_id` (FK), `fecha`, `estado` / **Detalle:** `pedido_id`, `sku_id`, `cantidad_esperada`, `costo_unitario` |
| **`recepcion`** | `id` (PK), `pedido_id` (FK), `usuario_id` (FK), `fecha` / **Detalle:** `recepcion_id`, `sku_id`, `lote_id`, `cantidad_recibida`, `cantidad_ok` |
| **`recepcion_incidencia`** | `id` (PK), `recepcion_id` (FK), `sku_esperado_id`, `sku_encontrado_id`, `tipo_incidencia`, `cantidad_afectada`, `foto_url`, `accion_tomada`, `notas`, `usuario_id`, `fecha` |
| **`venta`** | `id` (PK), `sucursal_id`, `usuario_id`, `fecha`, `subtotal`, `descuento`, `total`, `metodo_pago`, `estado` / **Detalle:** `venta_id`, `sku_id`, `lote_id`, `cantidad`, `precio_unitario`, `descuento` |
| **`usuario`** | `id` (PK), `empresa_id`, `nombre`, `email`, `password_hash`, `rol` (admin/almacen/cajero), `pin_caja`, `activo` |
| **`auditoria`** | `id` (PK), `empresa_id`, `usuario_id`, `accion`, `entidad`, `entidad_id`, `datos_antes` (JSON), `datos_despues` (JSON), `fecha`, `ip` |

*Índices recomendados:* `sku(codigo_barras)`, `sku(sku_codigo)`, `movimiento(sku_id, fecha)` y tabla materializada/cacheada `stock_actual(sku_id, sucursal_id, cantidad)`.

---

## 8. Roadmap y Alcance del MVP

### Alcance del MVP (Fase 1)
* **Incluye:** Autenticación básica (Admin y Almacén), gestión de productos con variantes (`Talla × Color`), carga de pedidos (manual/CSV), escaneo con cámara y pistola USB, reporte de incidencias con foto en cuarentena y exportación PDF de diferencias.
* **Excluye:** POS completo, lotes/vencimientos, multisucursal, catálogo virtual y analítica avanzada.

### Fases de Desarrollo
1. **Fase 1 (MVP):** Recepción, escaneo, comparación de faltantes, incidencias con foto y reporte PDF.
2. **Fase 2 (Inventario):** Kardex completo, ajustes auditados y bloqueo de stock negativo.
3. **Fase 3 (Hardware):** Programa puente en segundo plano para lectores láser en escritorio.
4. **Fase 4 (POS):** Cobro en caja en $\le 3$ toques, descuentos controlados y arqueo diario.
5. **Fase 5 (Seguridad y Reportes):** Roles granulares, curva de tallas, rotación e historial por proveedor.
6. **Fase 6 (Expansión):** Multisucursal, etiquetas térmicas propias, catálogo WhatsApp con stock real y módulo de lotes/vencimientos.

---

## 9. Modelo de Negocio y Riesgos

* **Monetización:** Modelo *Freemium* (módulo básico de recepción gratuito; POS, reportes y multisucursal por suscripción de **$5 a $15 USD/mes** por tienda). Validación inicial mediante piloto gratuito en zapatería real.
* **Mitigación de riesgos:**
  * *Resistencia al cambio:* Flujo de caja en máximo 3 pasos y recepción más rápida que el conteo en papel.
  * *Fallas de conectividad:* Arquitectura *offline-first* con sincronización automática al recuperar red.
  * *Códigos ilegibles:* Búsqueda manual instantánea e impresión de etiquetas internas.