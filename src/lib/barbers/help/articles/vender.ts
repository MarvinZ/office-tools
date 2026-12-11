import type { HelpArticle } from "../types";

const article: HelpArticle = {
  slug: "vender",
  title: "Registrar una venta",
  summary: "Cómo cobrar servicios y productos en la pestaña Vender, con pago dividido, servicios a crédito y citas de la Agenda.",
  areas: ["operate"],
  order: 1,
  body: `
## Para qué sirve

En la pestaña **Vender** se registra cada factura al cobrarla: los servicios que hizo un profesional y los productos que se llevó el cliente. De aquí salen el pago a los profesionales y el cierre de la caja, así que anótelo al momento y con el método de pago correcto.

## Quién puede hacerlo

- **Cajera**: sí, es su trabajo diario.
- **Administrador**: sí.
- **Contador**: no; solo consulta los reportes.

Si la administración le limitó a ciertas sucursales, solo podrá vender en esas.

## Paso a paso

### Antes de empezar

1. La primera vez que use un dispositivo, elija la **Sucursal**. No se lo volverá a preguntar en ese dispositivo; si necesita otra, use **Cambiar sucursal**.
2. En **¿Quién trabaja hoy?** toque el nombre de cada profesional que llegó. Solo los marcados aparecen en la lista **Barbero**.
3. Revise el aviso de arriba: si dice que la caja está cerrada, lo que cobre no entra en ningún corte. Abra la caja primero con el enlace **Abrir caja**.

### Registrar la factura

1. En **Barbero**, elija quién hizo el servicio.
2. En **Método de pago**, elija cómo pagó el cliente.
3. En **Nombre del cliente**, busque por nombre o teléfono. Si el cliente no tiene ficha, puede tocar **Crear ficha para…**, escribir el teléfono y la fecha de nacimiento, y tocar **Crear y usar**. El cliente es opcional.
4. Revise la **Fecha y hora**; normalmente ya está bien.
5. Agregue los servicios tocando uno de **Más usados aquí** o buscándolo en **Servicio**. Puede cambiar el precio de cada línea o quitarla. Solo aparecen los servicios que ese profesional tiene asignados.
6. Si se vendieron productos, elíjalos en **Agregar un producto…**, indique la cantidad y en **Comisión para** quién gana la comisión (por defecto, **El barbero de la factura**, o **Sin comisión**).
7. Revise el **Total a cobrar** y toque **Registrar**. Verá un mensaje verde con lo que se guardó y la factura aparece en **Actividad de hoy**.

### Descuentos, propina y vuelto

- **Descuento:** si baja el precio de un servicio por debajo del precio de lista del local, debajo del nombre aparece **Descuento ₡… (…%)** y se pide el **Motivo del descuento**. Sin motivo no se guarda. La comisión del profesional se calcula sobre lo cobrado.
- Las cajeras pueden dar como máximo el porcentaje que el administrador definió en **Configuración → Descuento máximo de cajeras** (10 % al inicio). Más que eso, lo cobra un administrador.
- **Propina:** escriba el monto en **Propina**. Queda a nombre del profesional del tiquete (se ve en Propinas y se suma a su transferencia); no se suma al total a cobrar.
- **Vuelto:** cuando se paga en efectivo, escriba lo que entregó el cliente en **Efectivo recibido** y el sistema muestra el **Vuelto**. Es solo una ayuda; no se guarda.

### Órdenes en espera

Si el cliente todavía no paga (por ejemplo, va a agregar otro servicio o espera a alguien), toque **Poner en espera**. La venta se guarda sin cobrar y la pantalla queda libre para atender a otro cliente.

- Las órdenes en espera aparecen arriba del formulario, con el nombre del cliente y la hora.
- **Retomar** vuelve a cargar los servicios, productos, cliente, descuento y propina. Revise los precios y la forma de pago, y cobre como siempre.
- **Descartar** la borra; no se había cobrado nada.
- Para retomar una orden, la venta actual debe estar vacía (cóbrela o póngala en espera primero).
- Una orden en espera no cuenta como venta, ni para la caja ni para el pago de nadie, hasta que se cobra.

### Comprobante para el cliente

Después de guardar, junto al mensaje verde aparece **Ver comprobante**. También puede abrirlo luego con el ícono de recibo en la lista de servicios del día.

- **Imprimir / PDF:** abre el diálogo de impresión; para PDF elija **Guardar como PDF**. La primera impresión es el original; las siguientes salen marcadas **Copia** y quedan en el Historial.
- **Enviar por correo:** aparece si el cliente tiene correo registrado.
- **WhatsApp:** abre un mensaje listo con el detalle, para revisarlo y enviarlo usted.

Cada comprobante tiene un número consecutivo (T-000001, T-000002…). No sustituye la factura electrónica.

### Dividir el pago

Si el cliente paga con dos métodos (por ejemplo, parte en efectivo y parte con tarjeta):

1. Toque **Dividir el pago** debajo del total.
2. Elija cada método y escriba su monto. Use **Agregar método** si son más de dos.
3. Los montos deben sumar el total: la pantalla indica **Faltan** o **Sobran** hasta que diga **Suma el total**.

Para volver a un solo método, toque **No dividir**.

### Servicio a crédito para un colaborador

Cuando un profesional le hace un servicio a un compañero que no lo paga en el momento:

1. En **Servicio a crédito para un colaborador**, elija **A crédito de** la persona que recibe el servicio.
2. Registre solo los servicios. No se cobra en caja: el monto se le rebaja de su liquidación.

> Un servicio a crédito no puede llevar productos ni pago dividido. Registre los productos en una factura aparte.

### Cobrar una cita de la Agenda

En la Agenda, cuando el cliente ya llegó, toque **Cobrar en Vender**. La factura se abre con el aviso **Cobrando la cita de…** y el profesional ya elegido. Complete y registre como siempre: al guardar, la cita queda como cobrada. Si en realidad no es por esa cita, toque **No es por la cita**.

## Si algo sale mal

- **Agregue al menos un servicio.**: la factura está vacía.
- **Este profesional no tiene servicios asignados.**: la lista de servicios sale vacía; un administrador debe asignárselos en Catálogos → Configurar agenda.
- **Ese colaborador no está autorizado para alguno de los servicios.**: quite ese servicio de la factura o elija a otra persona.
- **Los montos del pago dividido deben sumar el total del ticket.**: corrija los montos del pago dividido.
- **Un profesional no puede recibir a crédito su propio servicio.**: elija otra persona en el crédito o quítelo.
- **No hay porcentaje de comisión o cargo de pago configurado para esto.**: avise a la administración para que revise el servicio, el profesional o el método de pago.
- **Esa cita ya no se puede cobrar**: la cita ya se cobró, se canceló o todavía no está marcada como que el cliente llegó.

Si se equivocó en una factura ya registrada, no se borra: use el menú de la fila en **Actividad de hoy** (vea el artículo sobre anular un servicio).

- **"Hay servicios por debajo del precio de lista: escriba el motivo del descuento."**: escriba el motivo o vuelva al precio de lista.
- **"El descuento supera el máximo permitido a cajeras (…%)."**: pida a un administrador que lo cobre, o ajuste el precio.

## Relacionado

- [Agenda](/barbers/agenda)
- [Caja](/barbers/register)
`,
};

export default article;
