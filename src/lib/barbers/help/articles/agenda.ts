import type { HelpArticle } from "../types";

const article: HelpArticle = {
  slug: "agenda",
  title: "Agendar y atender citas",
  summary: "Cómo ver la Agenda, agendar citas, cambiar su estado, crear bloqueos y cobrar una cita en Vender.",
  areas: ["operate"],
  order: 2,
  body: `
## Para qué sirve

La **Agenda** muestra las citas y los bloqueos de cada colaborador en una sucursal. Sirve para saber quién está libre, apartar un espacio para un cliente y seguir la cita desde que se agenda hasta que se cobra.

## Quién puede hacerlo

- **Cajera**: ve la agenda, agenda citas, cambia estados y crea bloqueos (menos el almuerzo).
- **Administrador**: todo lo anterior; además crea o quita el almuerzo y puede agendar sobre un choque.
- **Contador**: no usa la Agenda.

## Paso a paso

### Moverse por la agenda

1. Elija la sucursal si se lo pide.
2. Escoja la vista **Día**, **Semana** o **Mes**. En la vista de día hay una columna por colaborador; en semana y mes, toque un día para abrirlo.
3. Use las flechas para ir al día anterior o al siguiente, **Hoy** para volver a hoy, o elija una fecha.
4. Para ver a una sola persona, elíjala en lugar de **Todos los colaboradores**. Marque **Mostrar canceladas** si necesita ver las citas canceladas.

### Agendar una cita

1. Toque un espacio libre en la columna del colaborador, o el botón **Nueva cita**.
2. Revise **Colaborador**, **Fecha** y **Hora de inicio**.
3. En **Cliente**, busque al cliente o escriba su nombre; agregue el **Teléfono** si lo tiene.
4. Marque uno o más **Servicios**. Solo aparecen los que ese colaborador tiene asignados; si no tiene ninguno, un administrador debe asignárselos en **Configurar agenda** antes de poder agendarle citas. Abajo verá la hora de fin, los minutos y el precio estimado.
5. Indique el **Origen** (Llamada, WhatsApp, En el local...) y, si hace falta, **Notas**.
6. Toque **Guardar cita**.

### Si hay un choque

Si la cita cae fuera del horario, sobre otra cita o sobre un bloqueo, la pantalla lo explica (por ejemplo, **Fuera del horario del colaborador** o **Choca con la cita de…**) y no deja guardar.

- Cajera: elija otra hora u otro colaborador.
- Administrador: puede escribir el **Motivo para agendar de todos modos (administrador)** y tocar **Agendar de todos modos**. El motivo queda anotado en la cita.

### Cambiar el estado de una cita

Toque la cita para abrirla. Según el paso en que esté, verá **Confirmar**, **Llegó**, **Iniciar**, **Finalizar**, **No se presentó** o **Cancelar cita**.

- Para cambiar hora, servicios o colaborador use **Editar / reprogramar**.
- **Cancelar cita** pide el motivo; sin motivo no se cancela.
- Una cita cobrada, cancelada o que no se presentó ya no se puede cambiar.

### Cobrar la cita

Cuando la cita está en **Llegó**, **En proceso** o **Finalizada**, aparece **Cobrar en Vender**. Ese botón abre la factura en Vender con los datos de la cita. Al registrar la venta, la cita pasa a **Cobrada**. Una cita solo se marca como cobrada desde Vender.

### Bloqueos

Un bloqueo aparta tiempo de un colaborador (almuerzo, descanso, permiso, vacaciones, reunión u otro).

1. Toque un espacio o **Nueva cita** y cambie a la pestaña **Bloqueo**.
2. Elija el **Tipo de bloqueo**, las fechas **Desde** y **Hasta** y las horas, o marque **Todo el día**. Si deja **Hasta** vacío, el bloqueo se repite sin fecha final. Puede limitarlo a ciertos días en **Repetir solo estos días (opcional)**.
3. Si el tipo es **Otro**, el motivo es obligatorio.
4. Toque **Guardar bloqueo**.

Para quitarlo, tóquelo en la agenda y elija **Quitar bloqueo**, o en uno que se repite **Quitar solo este día** o **Quitar todos los días**. Siempre se pide el motivo.

> El almuerzo solo lo crea o lo quita un administrador.

## Si algo sale mal

- **Solo un administrador puede agendar sobre un choque.**: busque otra hora o pida ayuda a la administración.
- **Ese colaborador no está autorizado para alguno de los servicios.**: quite ese servicio o elija a otra persona.
- **Este profesional no tiene servicios asignados.**: un administrador debe asignárselos en Catálogos → Configurar agenda.
- **Ese colaborador no está asignado a esta sucursal.**: revise la sucursal elegida.
- **Revise las horas.**: la hora de fin es anterior a la de inicio, o falta una hora.
- **Indique el motivo.**: falta el motivo al cancelar, al quitar un bloqueo o en un bloqueo de tipo Otro.

> Los horarios de la sucursal, los días cerrados, el horario de cada colaborador y la duración de los servicios los configura un administrador en Catálogos, opción **Configurar agenda**.

## Relacionado

- [Registrar una venta](/barbers)
`,
};

export default article;
