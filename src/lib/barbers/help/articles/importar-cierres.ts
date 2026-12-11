import type { HelpArticle } from "../types";

const article: HelpArticle = {
  slug: "importar-cierres",
  title: "Importar los cierres diarios",
  summary: "Cómo subir los archivos CIERRE de las cajeras, responder las preguntas del sistema y guardar los días.",
  areas: ["configure"],
  order: 5,
  body: `
## Para qué sirve

Cuando un día se cerró en la hoja de Excel CIERRE en lugar de la Caja del sistema, ese archivo se importa aquí. El sistema lee los servicios, vales, productos a crédito y salidas de efectivo de cada profesional, y los deja listos para la liquidación de la quincena. Primero se revisa todo y no se guarda nada hasta que usted importa.

## Quién puede hacerlo

- **Administrador:** sube los archivos, responde las preguntas e importa.
- **Cajera y contador:** pueden abrir la página y revisar los archivos, pero no importarlos. Verán el aviso "Solo un administrador puede importar."

## Paso a paso

### Revisar los archivos

1. Abra la pestaña **Cierres** ([Importación de cierres diarios](/barbers/imports)).
2. Si el negocio tiene más de una sucursal, elija la **Sucursal** a la que pertenecen los cierres.
3. Haga clic en **Archivos de cierre (.xlsx)** y elija uno o varios archivos. Lo ideal es que se llamen CIERRE DD-MM-AAAA.xlsx.
4. Espere mientras aparece "Leyendo archivos…". Cada archivo se muestra con su estado: **Nuevo**, **Reemplaza** (esa fecha ya se había importado), **Ya importado** (el mismo archivo, sin cambios) o **Requiere atención**.
5. Revise el resumen de cada día: lo facturado, los servicios, el proveedor y la tabla por profesional con servicios, vales y rebajos, y productos a crédito.

### Responder las preguntas

Un archivo marcado como **Requiere atención** no se importa hasta que usted decida. Las preguntas son:

- **¿Quién es?** Aparece cuando un nombre del archivo no coincide con el nombre ni con el alias de ninguna persona. Elija a la persona correcta, **Crear "nombre" como profesional nuevo** o **No es profesional (omitir)**. Su respuesta se guarda como alias para reconocerlo la próxima vez.
- **Fecha distinta.** Si el nombre del archivo dice una fecha y la hoja dice otra, el sistema pregunta de qué día es. Marque la opción correcta ("Es del…").
- **Porcentajes escritos distintos al % fijo de la persona.** Si una línea tiene escrito un porcentaje diferente al porcentaje fijo de esa persona, marque **Aplicar el % fijo de cada persona a estas líneas**. Si el % fijo no es el correcto, corríjalo primero en la ficha de la persona y vuelva a elegir los archivos. Las líneas de Maicol escritas al 50 % no preguntan: es su parte gravable (ver la guía de liquidaciones).
- **Salidas de efectivo no cargadas a un profesional.** Para cada salida, deje **Gasto del salón** o elija **Cargar a** la persona que corresponde. A veces el sistema sugiere un nombre ("¿quizás…?").

Revise también las advertencias de cada archivo (por ejemplo, cuando las líneas no suman el total de la hoja). Si no hay nada que revisar, verá "Sin advertencias."

### Importar

1. Cuando todo esté respondido, haga clic en el botón **Importar** (dice cuántos archivos se guardarán).
2. Verá el mensaje **Importación terminada** con el resultado de cada archivo.
3. Los días guardados aparecen abajo, en **Días importados**.

> Importar de nuevo una fecha reemplaza ese día por completo: el archivo anterior y sus líneas se sustituyen por el nuevo. No se suman dos veces.

### Volver a importar un archivo sin cambios

Si cambió porcentajes o la configuración después de importar, marque **Importar de nuevo archivos ya importados** y elija los archivos otra vez. Los días se reemplazan con los valores nuevos.

## Si algo sale mal

- **"Este día pertenece a una quincena cerrada. Reábrala para importar este archivo."** Un administrador debe reabrir la quincena en [Liquidaciones](/barbers/settlements), importar y volver a cerrarla.
- **"Otro archivo elegido tiene la misma fecha. Elija solo uno por día."** Quite uno de los dos archivos y vuelva a elegirlos.
- **"Responda las preguntas de arriba para importar este archivo."** Falta alguna respuesta de las descritas arriba.
- **"No hay fecha en el nombre del archivo ni en la hoja."** Renombre el archivo como CIERRE DD-MM-AAAA.xlsx.
- **"Falta la hoja…"** El archivo no tiene la hoja esperada; pida a la cajera el archivo correcto.
- **"…: solo se aceptan archivos .xlsx."** Guarde el archivo en formato Excel (.xlsx).
- **"Máximo 31 archivos a la vez."** Impórtelos en varias tandas.
- Si el botón dice **Nada que importar**, todos los archivos ya estaban importados o requieren atención.

## Relacionado

- [Liquidaciones](/barbers/settlements)
- [Caja](/barbers/register)
`,
};

export default article;
