import type { HelpArticle } from "../types";

const article: HelpArticle = {
  slug: "anular-servicio",
  title: "Anular, marcar cortesía o registrar una garantía",
  summary: "Cómo corregir un servicio ya registrado sin borrarlo: anularlo con motivo, marcarlo como cortesía o registrar una garantía.",
  areas: ["operate"],
  order: 4,
  body: `
## Para qué sirve

Un servicio registrado nunca se borra. Si hubo un error o el servicio cambió, se corrige con el menú de acciones de esa fila. Así el pago de los profesionales queda bien y siempre se sabe quién hizo el cambio y por qué.

Hay tres casos:

- **Anulado**: el servicio no debió registrarse (por ejemplo, se registró dos veces). No cuenta para el pago ni para los días trabajados.
- **Cortesía**: el servicio fue regalado al cliente. El profesional recibe su comisión normal y no se le rebaja cargo de tarjeta.
- **Garantía**: hubo que repetir un servicio porque el cliente no quedó conforme.

## Quién puede hacerlo

- **Cajera**: sí, en las sucursales donde trabaja.
- **Administrador**: sí.
- **Contador**: no.

## Paso a paso

Busque el servicio en **Actividad de hoy**, en la pestaña Vender, y toque el botón de tres puntos (**Acciones**) al final de la fila.

### Anular un servicio

1. Toque **Anular…**.
2. Escriba el **Motivo de la anulación (obligatorio)**.
3. Toque **Anular servicio**.

La fila queda marcada como **Anulado**. Si se anuló por error, abra el menú otra vez y toque **Restaurar**.

### Marcar como cortesía

1. Toque **Marcar como cortesía**.
2. La fila queda marcada como **Cortesía**.

Para deshacerlo, toque **Marcar como normal (no cortesía)**.

### Registrar una garantía

1. En el servicio original, toque **Garantía…**.
2. En **Realizada por**, elija quién repite el servicio. El profesional original aparece con la nota (mismo profesional).
3. Si quiere, escriba una **Nota (opcional)**.
4. Toque **Registrar garantía**.

Se crea una nueva fila marcada como **Garantía**, unida al servicio original. Cómo se paga depende de quién la hizo:

- **Mismo profesional**: queda registrada, pero no se paga de nuevo.
- **Otro profesional**: recibe su comisión normal, y al profesional original se le rebaja la suya en la quincena de la garantía.

> Solo un servicio normal o de cortesía puede tener garantía, y cada servicio puede tener una sola.

### Servicios a crédito para un colaborador

Cuando un servicio se registró a crédito para un compañero, se crea un vale a nombre de quien lo recibió. Ese vale no se borra desde Vales: si el servicio no debió registrarse, anule el servicio y el vale deja de rebajarse.

## Si algo sale mal

- **Escriba por qué se anula este servicio.**: falta el motivo.
- **Primero anule la garantía de este servicio.**: el servicio tiene una garantía registrada. Anule primero la fila de la garantía y después el original.
- **Este servicio ya tiene una garantía registrada.**: no se puede registrar una segunda.
- **Solo un servicio normal o de cortesía puede tener garantía.**: el servicio está anulado o ya es una garantía.
- **Este vale viene de un servicio a crédito: anule el servicio en lugar de borrar el vale.**
- **No tiene permiso para registrar en ese local.**: el servicio es de una sucursal que no tiene asignada; pida ayuda a la administración.

## Relacionado

- [Registrar una venta](/barbers)
- [Vales](/barbers/vales)
`,
};

export default article;
