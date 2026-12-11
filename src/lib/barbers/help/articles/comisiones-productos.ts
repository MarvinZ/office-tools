import type { HelpArticle } from "../types";

const article: HelpArticle = {
  slug: "comisiones-productos",
  title: "Vender productos a clientes y pagar sus comisiones",
  summary: "Cómo registrar ventas de productos, revisar el cierre de productos y pagar las comisiones, también en efectivo desde la caja.",
  areas: ["operate", "view"],
  order: 7,
  body: `
## Para qué sirve

La pestaña **Venta de productos** registra los productos vendidos a clientes y la comisión que gana el colaborador que los vendió. Cada producto tiene una comisión fija por unidad (se configura en Catálogos → Productos). Estas comisiones se pagan aquí, en el cierre de productos, aparte de la liquidación de servicios.

## Quién puede hacerlo

- **Cajera:** registra ventas y puede eliminar una venta mientras su comisión no se haya pagado. Al eliminarla, el sistema pide el motivo; la venta completa y el motivo quedan en el Historial y las unidades vuelven al inventario.
- **Administrador:** todo lo anterior, y además marca las comisiones como pagadas o deshace un pago.
- **Contador:** puede ver el cierre de productos y descargar el Excel.

## Paso a paso

### Registrar una venta

1. Abra [Venta de productos](/barbers/product-closing).
2. Elija el **Producto** y la **Cant.**
3. En **Colaborador** elija quién lo vendió, o **Sin comisión** si nadie gana comisión.
4. Elija el **Pago**, el **Local** y la **Fecha**.
5. Revise el resumen: precio, IVA, lo que **Paga el cliente** y la **Comisión**.
6. Haga clic en **Registrar venta**. Verá "Venta registrada."

> Los productos que se cobran en Vender junto con un servicio también aparecen aquí, con su comisión pendiente.

La comisión sale del precio sin IVA y no cambia lo que paga el cliente. Si el producto lleva IVA, este se suma encima del precio.

### Revisar el cierre de productos

1. En **Cierre de productos**, elija **Esta semana**, **Esta quincena** o **Quincena anterior**, o escriba fechas en **Desde** y **Hasta** y haga clic en **Ver**.
2. Arriba verá los totales: vendido sin IVA, IVA, cobrado, comisiones, pagado y pendiente.
3. La tabla por colaborador muestra cuánto ganó cada uno, cuánto se le pagó y cuánto está **Pendiente**.
4. Abajo está cada venta con su estado: **Pendiente** o "Pagada" con la fecha.
5. Use el botón **Excel** para descargar el período.

### Pagar comisiones

1. En la fila del colaborador, haga clic en **Marcar como pagado**.
2. Escriba la fecha de pago.
3. Haga clic en **Confirmar**. Todas sus comisiones pendientes del período pasan a pagadas.

### Pagar en efectivo desde la caja

Si la comisión se entrega en efectivo, debe salir de una caja abierta para que el corte cuadre.

1. Haga clic en **Marcar como pagado**.
2. Marque **como salida de caja**. Si hay más de una caja abierta, elija de cuál sale el efectivo.
3. Haga clic en **Confirmar**. Se crea una salida "Comisiones de productos" en ese corte, con la fecha de hoy.

Si no hay ninguna caja abierta, la opción dice "Pagar desde la caja (no hay caja abierta)" y no se puede marcar.

### Deshacer un pago

- Pago normal: en la venta, use el ícono **Deshacer pago**. La comisión vuelve a pendiente.
- Pago desde la caja: vaya a la [Caja](/barbers/register) y use **Eliminar salida** en esa salida mientras el corte esté abierto.

## Productos a crédito para profesionales

Es otra cosa: la pestaña **Productos a crédito** ([abrir](/barbers/product-sales)) registra productos que se le venden fiados a un profesional. No generan comisión; se rebajan de su liquidación de esa quincena, en la columna Productos.

## Si algo sale mal

- **"La comisión de esta venta ya se pagó, así que no se puede eliminar."** Primero deshaga el pago.
- **"Esta comisión se pagó desde la caja: para deshacerlo, elimine esa salida en la Caja mientras el corte esté abierto."**
- **"Pague desde la caja las comisiones de un colaborador a la vez."**
- **"Escoja la caja abierta de la que sale el efectivo."**
- **"No tiene permiso para hacer esto."** Solo un administrador puede marcar o deshacer pagos.
- Si no puede registrar ventas porque no hay productos, primero agréguelos en Catálogos → Productos.

## Relacionado

- [Caja](/barbers/register)
- [Liquidaciones](/barbers/settlements)
`,
};

export default article;
