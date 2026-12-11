import type { HelpArticle } from "../types";

const article: HelpArticle = {
  slug: "importar-clientes-productos",
  title: "Importar clientes, productos e inventario desde Excel",
  summary: "Cómo cargar muchos clientes o productos de una vez desde un archivo Excel o CSV, revisar duplicados y deshacer una importación.",
  areas: ["configure"],
  order: 9,
  body: `
## Para qué sirve

Sirve para cargar de una vez muchos clientes, o productos con sus existencias, desde un archivo Excel (.xlsx) o CSV. Antes de guardar, el sistema muestra fila por fila lo que va a pasar y avisa de posibles duplicados. Nada se guarda hasta que usted confirme.

## Quién puede hacerlo

Solo el **administrador**. La cajera y el contador no ven estas páginas.

## Paso a paso

Las dos importaciones están en el menú **Catálogos**: **Importar clientes** e **Importar productos**. Ambas siguen los mismos pasos.

### 1. Plantilla y archivo

1. Haga clic en **Descargar plantilla**, o use su propio archivo: las columnas se relacionan después.
2. En la importación de productos, elija primero el **Tipo de importación (obligatorio)** (vea abajo).
3. Si lo necesita, elija la **Sucursal de la importación**, o deje **Sin sucursal**.
4. Haga clic en **Elegir archivo (.xlsx o .csv)** y seleccione el archivo.

### 2. Relacionar columnas

1. Para cada dato (por ejemplo **Nombre completo** o **Teléfono**) elija la columna del archivo que le corresponde. El sistema propone una relación; revísela.
2. Si un dato no viene en el archivo, deje **— No viene en el archivo —**.
3. Los datos con asterisco rojo son obligatorios.
4. En **Con los posibles duplicados**, elija qué hacer por defecto cuando una fila coincide con un registro que ya existe.
5. Haga clic en **Ver vista previa**.

### 3. Vista previa y duplicados

1. Arriba verá cuántas filas serán nuevas, actualizadas, omitidas, en revisión o con errores.
2. Use los filtros **Todas**, **Con problemas** y **Duplicados** para revisar.
3. En cada posible duplicado aparece con quién coincide (por ejemplo "Coincide con … (por teléfono)") y puede cambiar la decisión de esa fila.
4. Cuando todo esté bien, haga clic en **Confirmar importación** y acepte el mensaje.

> Las filas con errores nunca se guardan. Corríjalas en el archivo y vuelva a importarlas después.

### Duplicados de clientes

Un cliente se reconoce por teléfono, identificación o correo. Para cada coincidencia puede elegir:

- **Omitir**: deja el cliente que ya existe sin cambios.
- **Actualizar**: reemplaza sus datos con los del archivo (las celdas vacías no borran nada).
- **Fusionar (solo completar vacíos)**: solo llena los datos que el cliente todavía no tiene.
- **Dejar en revisión**: no se guarda nada de esa fila.

### Tipo de importación de productos

Debe elegirlo siempre; el sistema nunca adivina si sumar o reemplazar existencias.

- **Productos nuevos**: crea los productos que no existen; con los que ya existen se aplica la decisión de duplicados.
- **Sumar inventario**: suma la cantidad del archivo a lo que ya hay (compras, entradas).
- **Conteo físico**: reemplaza las existencias por la cantidad contada.
- **Actualizar datos**: cambia precios y datos de productos existentes. El inventario no cambia, salvo que marque **También reemplazar el inventario con la cantidad del archivo**.

Los productos se reconocen por SKU, código de barras o código interno y, si no hay código que coincida, por el nombre. Las existencias se guardan en la sucursal de cada fila o, si la fila no trae, en la sucursal elegida en el paso 1.

## Historial, archivo de errores y revertir

Debajo aparece el **Historial de importaciones**.

- **Archivo de errores** descarga un Excel con las filas que no se guardaron y el motivo.
- El botón **Revertir** deshace una importación. Le pedirá el motivo, que queda anotado.

> Solo se puede revertir mientras nada dependa de la importación: clientes sin ventas ni citas y sin cambios posteriores; productos sin ventas, sin movimientos de inventario posteriores y sin cambios posteriores.

## Si algo sale mal

- **"Elija el tipo de importación."** o **"Elija primero el tipo de importación."**: falta escoger el tipo en la importación de productos.
- **"Falta relacionar: …"**: falta elegir la columna de un dato obligatorio.
- **"No hay filas para guardar (todas tienen errores, están en revisión u omitidas)."**: revise las decisiones de duplicados y los errores.
- **"El producto no existe (en este tipo de importación no se crean productos)"**: en Sumar inventario, Conteo físico o Actualizar datos solo se usan productos existentes. Use Productos nuevos para crearlos.
- **"Ya no se puede revertir: hubo ventas, movimientos o cambios posteriores sobre esos registros."**: corrija los datos a mano.
- **"Este mismo archivo ya se importó (…)"**: el sistema no deja importar dos veces el mismo archivo (por ejemplo, para no sumar el inventario dos veces). Si de verdad hay que repetirlo, revierta primero la importación anterior.
- **"El precio (…) es menor que el costo (…)"**: es solo un aviso; la fila se importa. Revise que el precio y el costo estén bien.

## Importar precios

Para cambiar solo precios y comisiones de servicios y productos use [Importar precios](/barbers/price-import), en **Catálogos**.

1. Haga clic en **Descargar plantilla**: viene con sus servicios y productos actuales.
2. Cambie precios o agregue filas para servicios y productos nuevos. Una celda vacía conserva el valor actual.
3. Haga clic en **Elegir el archivo de Excel** y revise qué cambia.
4. Haga clic en **Aplicar** para guardar los cambios.

Esta importación nunca elimina servicios ni productos.

## Relacionado

- [Inventario](/barbers/inventory)
`,
};

export default article;
