import type { HelpArticle } from "../types";

const article: HelpArticle = {
  slug: "inventario",
  title: "Revisar y ajustar el inventario",
  summary: "Cómo ver las existencias por sucursal, fijar mínimos y registrar compras, ajustes y traslados.",
  areas: ["configure", "view"],
  order: 8,
  body: `
## Para qué sirve

La página **Inventario** muestra cuántas unidades hay de cada producto en cada sucursal y avisa cuando un producto llega a su mínimo. También permite registrar a mano lo que entra, sale o se mueve entre sucursales, y deja un registro de cada movimiento.

## Quién puede hacerlo

- **Administrador**: ve el inventario, cambia los mínimos y registra movimientos manuales.
- **Contador**: solo puede consultar existencias y movimientos.
- **Cajera**: no tiene acceso a esta página.

## Paso a paso

### Ver las existencias

1. Abra el menú **Productos** y elija **Inventario**.
2. Arriba puede elegir **Todas las sucursales** o una sucursal en particular.
3. La tabla muestra **Producto**, **SKU**, **Categoría**, **Sucursal**, **Cantidad** y **Mínimo**.
4. Las filas resaltadas en amarillo están en o por debajo del mínimo. Encima de la tabla aparece un aviso con cuántos productos están en esa situación.

> Si la página dice que todavía no hay inventario registrado, cárguelo primero con una importación de tipo **Conteo físico** desde [Importar productos e inventario](/barbers/product-import).

### Cambiar el mínimo de un producto

1. En la columna **Mínimo**, haga clic sobre el número (o sobre la raya si no tiene).
2. Escriba el nuevo mínimo y presione Enter o haga clic fuera de la casilla.
3. Para quitar el mínimo, borre el número y salga de la casilla.

El mínimo es por sucursal: un mismo producto puede tener un mínimo distinto en cada local.

### Registrar un movimiento manual

El recuadro **Movimiento manual** tiene tres opciones:

- **Compra recibida**: mercadería que entra a una sucursal, por ejemplo una compra a un proveedor.
- **Ajuste**: corrige existencias con un motivo.
- **Traslado**: mueve existencias de una sucursal a otra.

1. Elija el tipo de movimiento.
2. En **Producto**, escriba parte del nombre en **Buscar…** para filtrar la lista y elija el producto.
3. Elija la **Sucursal**. En un traslado, elija **Desde** y **Hacia** (deben ser sucursales distintas).
4. En un **Ajuste**, elija el **Motivo** (Dañado, Uso interno, Pérdida o faltante, Corrección de conteo, Vencido u Otro) y el **Sentido**: **Sale (resta)** o **Entra (suma)**.
5. Escriba la **Cantidad**, siempre como número positivo; el sentido lo decide el tipo de movimiento.
6. Si quiere, anote el **Proveedor / factura (opcional)** en una compra, o una **Nota** en los demás.
7. Haga clic en **Guardar movimiento**. Verá el mensaje "Movimiento guardado." y las existencias se actualizan.

### Revisar los últimos movimientos

Abajo, **Últimos movimientos** muestra la fecha, el producto, la sucursal, el tipo de movimiento, la cantidad (en verde lo que entra, en rojo lo que sale), la nota y el usuario que lo hizo. Ahí aparecen también las ventas, las ventas eliminadas, las importaciones y los traslados.

### Hacer un conteo físico

1. En Inventario haga clic en **Conteo físico** (solo administradores) y elija la sucursal.
2. Escriba en **Contado** lo que hay en el estante. Lo que no cuente, déjelo vacío: no se toca. Puede buscar por nombre o SKU.
3. Haga clic en **Revisar diferencias**: verá sistema, contado y diferencia de cada producto que no coincide.
4. Si está bien, haga clic en **Confirmar ajustes**. Cada diferencia queda como un ajuste **Corrección de conteo · Conteo físico** y en el Historial.

> Si se vendió algo mientras contaba, no se pierde: el ajuste se calcula contra la existencia del momento en que confirma.

### Ver el historial de un producto (kardex)

Haga clic en el nombre de un producto en la tabla. Verá cada movimiento de esa sucursal con lo que entró, lo que salió y el **Saldo** después de cada uno. Puede filtrar por fechas (**Desde** / **Hasta**) y **Exportar a Excel**.

### Exportar el inventario

**Exportar a Excel** (arriba en Inventario) descarga las existencias por producto y sucursal, con el costo unitario y el valor (costo × cantidad). Si eligió una sucursal, solo esa.

## Lo que pasa solo

- Cuando se vende un producto a un cliente (en Vender o en Venta de productos), la cantidad se descuenta sola de la sucursal de la venta.
- Si esa venta se elimina, las unidades vuelven al inventario y queda un movimiento "Venta eliminada".
- Los productos vendidos a colaboradores a crédito **no** descuentan inventario, porque no tienen sucursal.

## Si algo sale mal

- **"Complete producto, sucursal y una cantidad mayor que cero."**: falta elegir el producto, la sucursal o la cantidad. En un traslado, revise también la sucursal de destino.
- **"No hay suficientes existencias: quedan …"**: un ajuste que resta o un traslado no puede dejar la sucursal por debajo de cero. Revise la cantidad o registre primero la compra.
- **"No tiene permiso para hacer esto."**: solo un administrador puede registrar movimientos o cambiar mínimos.
- Si el mínimo vuelve a su valor anterior al salir de la casilla, el número no era válido (por ejemplo, negativo).

## Relacionado

- [Importar productos e inventario](/barbers/product-import)
- [Venta de productos](/barbers/product-closing)
`,
};

export default article;
