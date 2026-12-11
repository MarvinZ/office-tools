import type { HelpArticle } from "../types";

const article: HelpArticle = {
  slug: "liquidaciones",
  title: "Revisar, cerrar y aprobar la liquidación de la quincena",
  summary: "Cómo leer la tabla de liquidaciones, pasar los controles, cerrar, aprobar, enviar comprobantes y exportar.",
  areas: ["view"],
  order: 6,
  body: `
## Para qué sirve

La pestaña **Liquidaciones** muestra lo que se le debe a cada profesional en la quincena, a partir de servicios, vales, productos a crédito y propinas. Mientras la quincena está abierta las cifras se calculan en vivo; al cerrarla quedan fijas y son las que se pagan.

## Quién puede hacerlo

- **Administrador:** cierra, reabre, traslada saldos, aprueba y envía comprobantes.
- **Contador:** puede ver la quincena y exportar (Excel, impresión y comprobantes), pero no cerrar, reabrir ni aprobar.
- **Cajera:** no tiene acceso a esta página.

## Cómo leer la tabla

Use las flechas **Quincena anterior** y **Quincena siguiente** para cambiar de quincena. Las columnas principales son:

- **Ingreso (sin IVA):** la comisión sobre el precio sin IVA.
- **Datáfono, Mantenimiento, Productos, Vales:** rebajos. El datáfono se cobra sobre la parte pagada con tarjeta; el mantenimiento, por cada día con al menos un servicio.
- **Saldo anterior:** lo que se trasladó del faltante de la quincena anterior (solo aparece si hay).
- **Neto calculado:** el resultado de control; puede ser negativo.
- **Neto facturable:** el neto, pero nunca menor que cero. Sobre este se calcula el IVA.
- **Factura:** el monto que la persona debe facturar.
- **Complemento sin IVA:** solo para quien tiene una **Base de IVA** menor al 100 % (Maicol). Ver abajo.
- **Propinas:** se suman aparte, fuera de la factura.
- **Transferencia:** lo que se le deposita.
- **Saldo pendiente:** aparece cuando los rebajos superan el ingreso. Bajo el nombre se lee "Los rebajos superan el ingreso por…".

## El caso de Maicol: 50 % gravable + 50 % complemento

Maicol recibe el 100 % del servicio antes del IVA, dividido en dos partes iguales. En su ficha tiene **Porcentaje de comisión fijo** 100 % y **Base de IVA** 50 %.

1. **50 % gravable:** la mitad de sus ingresos sin IVA. Aquí se rebajan **todos** los rebajos (datáfono, mantenimiento, productos, vales…), una sola vez.
2. **Neto gravable:** el 50 % gravable menos los rebajos. Sobre este se calcula el **IVA 13 %**.
3. **Monto a facturar:** neto gravable + IVA.
4. **Complemento 50 % sin IVA:** la otra mitad, sin IVA y sin rebajos. En el comprobante aparece resaltado para que no se confunda con una comisión extra.
5. **Total a transferir:** monto a facturar + complemento + propinas.

> En los cierres diarios sus líneas vienen escritas al 50 %. Es lo correcto: el sistema las importa sin preguntar y las guarda al 100 %, y la liquidación hace la división. No se duplica nada.

## Los estados de la quincena

- **Preliminar:** nunca se ha cerrado; las cifras pueden cambiar.
- **Corregido:** se cerró y luego se reabrió; vuelve al cálculo en vivo.
- **Cerrada:** las cifras quedaron fijas. Muestra la fecha y, si se cerró más de una vez, la versión (v2, v3…).
- **Aprobada:** cerrada y aprobada; los comprobantes son definitivos y se pueden enviar.

## Paso a paso

### Revisar los controles

Antes de cerrar, el sistema revisa que todo cuadre: entre otros, que cada día de operación tenga su cierre diario, que no queden cortes de caja abiertos, que no haya facturas ni transferencias negativas y que ningún servicio tenga el método de pago "Pendiente".

Si todo está bien verá "Lista para cerrar: todos los controles cuadran." Si algo no cuadra, cada control con problema muestra **No cuadra** y el detalle. Corrija lo indicado (por ejemplo, cierre el corte de caja pendiente o importe el día que falta) y vuelva a abrir la página.

### Cerrar la quincena

1. Haga clic en **Cerrar quincena** y confirme.
2. Si hay controles que no cuadran y aun así debe cerrarse, el botón dice **Cerrar con excepción**. Escriba el motivo; queda guardado y visible con el cierre.

> Si después de cerrar cambia algún dato, verá un aviso de que los datos cambiaron. Las cifras siguen siendo las del cierre hasta que la reabra y la cierre de nuevo.

### Reabrir

1. Haga clic en **Reabrir** y escriba por qué (es obligatorio).
2. La quincena vuelve a **Corregido**. El cierre anterior queda en el **Historial de cierres**, donde puede verlo con **Ver** y regresar con **Volver a la actual**.

### Trasladar un faltante

Con la quincena cerrada, bajo el nombre de quien tiene saldo pendiente aparece **Trasladar a la siguiente quincena**. Escriba el monto (todo o una parte del faltante). Se rebaja en la quincena siguiente como saldo anterior. Puede usar **Deshacer** mientras la siguiente quincena siga abierta. Quien tiene el faltante a descuento salarial no lo traslada.

### Aprobar y enviar comprobantes

1. Con la quincena cerrada, haga clic en **Aprobar** y confirme.
2. Luego haga clic en **Enviar comprobantes**. Cada profesional recibe por correo su comprobante en Excel.
3. Verá el resultado: enviados, fallidos y sin correo. A quien no tenga correo, agrégueselo en su ficha (**Correo electrónico**).

### Exportar

- **Excel:** resumen, transferencias y una hoja por persona.
- **Imprimir / PDF:** una liquidación por página; elija "Guardar como PDF" en el diálogo de impresión.
- **Comprobantes (ZIP):** el comprobante de cada persona en un solo archivo.
- En cada fila hay íconos para imprimir o descargar el comprobante de una sola persona.

## Si algo sale mal

- **"Hay controles que no cuadran. Corríjalos o cierre con una excepción documentada."** Revise la lista de controles.
- **"Esta quincena aún no ha comenzado."** Solo se cierra una quincena que ya empezó.
- **"Escriba por qué se reabre esta quincena."** El motivo es obligatorio.
- **"Primero cierre la quincena; luego se puede aprobar."**
- **"Los comprobantes solo se envían con la quincena cerrada y aprobada."**
- **"La quincena siguiente ya está cerrada."** Ya no se puede trasladar ni deshacer un saldo hacia ella.

## Relacionado

- [Importar cierres diarios](/barbers/imports)
- [Caja](/barbers/register)
`,
};

export default article;
