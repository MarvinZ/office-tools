import type { HelpArticle } from "../types";

const article: HelpArticle = {
  slug: "caja",
  title: "Abrir y cerrar la caja",
  summary: "Cómo abrir un corte con el fondo, registrar salidas de efectivo y cerrarlo contando cada método de pago.",
  areas: ["operate"],
  order: 3,
  body: `
## Para qué sirve

La **Caja** lleva el control de cada corte del día (normalmente Corte 1 y Corte 2). Todo lo que se cobra en Vender mientras el corte está abierto en esa sucursal queda dentro de ese corte, así que al cerrar se sabe exactamente cuánto debería haber y cuánto hay.

## Quién puede hacerlo

- **Cajera**: abre la caja, registra salidas y cierra su corte.
- **Administrador**: lo mismo que la cajera.
- **Contador**: puede ver la caja y los reportes, pero no abre, ni registra salidas, ni cierra.

Solo hay un corte abierto a la vez por sucursal.

## Paso a paso

### Abrir la caja

1. Entre a [Caja](/barbers/register) y elija la sucursal si se lo pide.
2. Si el corte anterior dejó dinero para usted, verá un aviso con el monto que dejó. Cuente lo que recibe.
3. En **Fondo inicial en efectivo**, escriba lo que hay en la gaveta. Si no coincide con lo que dejó el corte anterior, la pantalla muestra la **Diferencia con lo recibido**.
4. Toque **Abrir caja** (el botón indica el número de corte, por ejemplo Corte 1).

Desde ese momento, las ventas que se registren en Vender en esa sucursal y ese día entran en su corte.

> Si la caja está cerrada, Vender le deja cobrar pero avisa que esas ventas no entran en ningún corte. Abra la caja antes de empezar a cobrar.

### Registrar una salida de efectivo

Use **Salidas de efectivo** cada vez que saque dinero de la gaveta.

1. Escriba el **Monto** y el **Concepto**.
2. En **¿Es un vale?**, elija el **vale de** un profesional si es un adelanto para esa persona, o **Gasto del salón (va a Gastos)** si es una compra o pago del local.
3. Toque **Registrar salida**.

Un vale queda registrado a nombre del profesional y se le rebaja en su pago. Un gasto del salón queda pendiente hasta que la administración lo apruebe.

Si se equivocó, puede eliminar la salida mientras el corte siga abierto.

### Cerrar la caja

1. En **Cerrar el Corte**, cuente cada método de pago y escriba lo contado. En efectivo, lo que hay en la gaveta, incluido el fondo; en tarjeta, el total del cierre del datáfono; en SINPE, los SINPE recibidos en el corte. El crédito no se cuenta.
2. Escriba 0 en los métodos que no tuvieron movimiento.
3. La pantalla muestra **Esperado**, **Contado** y la **Diferencia de efectivo**: **Cuadra**, **Faltan** o **Sobran**. La diferencia del corte es solo la del efectivo; las diferencias de tarjeta o SINPE son de control.
4. En **Efectivo entregado**, escriba cuánto entrega (vacío = todo el efectivo contado) y en **Se entrega a** elija **Al siguiente corte**, **A la administración** o **Depósito al banco**.
5. Agregue **Observaciones** si hace falta y toque **Cerrar caja**, luego **Confirmar cierre**.

> Si faltan colones en efectivo, el faltante no se cobra automáticamente: queda pendiente hasta que la administración decida si se rebaja.

### Cierre del día

Con el enlace **Cierre del día** verá todos los cortes del día uno al lado del otro con el **Total del día**: ventas por método, productos, facturas anuladas, vales, gastos, efectivo esperado y contado. Puede descargarlo con **Descargar Excel** o imprimirlo con **Imprimir / Guardar como PDF**. Cada corte también tiene **Ver e imprimir**.

## Si algo sale mal

- **Cierre pendiente**: un corte de un día anterior sigue abierto y no deja abrir la caja de hoy. Ciérrelo primero; las ventas de hoy no entran en él.
- **La caja de este local ya está abierta.**: alguien ya abrió el corte; trabaje sobre ese.
- **Ese corte ya está cerrado.**: actualice la página.
- **Escriba el monto contado de cada método (0 si no hubo).**: falta algún conteo.
- **Escriba el monto y el concepto.**: falta un dato en la salida.
- **Este vale salió de la caja. Elimínelo desde la Caja mientras el corte esté abierto.**: un vale hecho desde la caja solo se borra aquí.

## Relacionado

- [Registrar una venta](/barbers)
- [Cierre del día](/barbers/register/day)
`,
};

export default article;
