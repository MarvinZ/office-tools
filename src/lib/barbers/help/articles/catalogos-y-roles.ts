import type { HelpArticle } from "../types";

const article: HelpArticle = {
  slug: "catalogos-y-roles",
  title: "Configurar el local: catálogos y roles",
  summary: "Un repaso de los catálogos del menú Catálogos (profesionales, sucursales, servicios, productos, métodos de pago, configuración) y de cómo asignar roles.",
  areas: ["configure"],
  order: 10,
  body: `
## Para qué sirve

Los catálogos son los datos base con los que trabaja todo el sistema: quién trabaja en el local, en qué sucursales, qué servicios y productos se venden, a qué precio y con qué comisión. Si están bien configurados, las ventas, los cierres y las liquidaciones salen correctos sin cálculos a mano.

## Quién puede hacerlo

Solo el **administrador**. Todo lo de esta guía está en el menú **Catálogos**.

## Paso a paso

### Profesionales y personal

1. Abra **Catálogos** y elija [Barberos](/barbers/barbers).
2. Haga clic en **+ Agregar barbero**, complete **Nombre**, **Apellido** y, si quiere, teléfono, correo y **Especialidad**.
3. En **Tipo** elija **Profesional (se liquida)** para quien cobra comisión, o **Personal (cajera, administración)** para quien no se liquida. Los vales y créditos del personal van a Deducciones del personal.
4. Marque las sucursales en **Asignar a sucursales** y haga clic en **Crear barbero**.
5. Para completar sus datos, haga clic en **Ver →** en la lista. En esa página encontrará:

- **Foto**: haga clic en el ícono de cámara junto a las iniciales y elija una foto (PNG, JPG o WebP, hasta 3 MB). Aparece en las columnas de la Agenda. La **X** la quita.
- **Porcentajes de comisión**: el porcentaje de cada servicio. Puede **Definir excepción** para un servicio o **Restablecer al predeterminado**.
- **Cambios de comisión**: para un cambio que empieza en una fecha. Elija en **Aplica a** un servicio o **Todos los servicios (porcentaje fijo)**, el **Nuevo porcentaje** y **A partir del**, y haga clic en **Guardar cambio**. Los servicios anteriores a esa fecha conservan el porcentaje anterior; las quincenas cerradas no cambian.
- **Tipo**: si es **Personal** pero también hace servicios (por ejemplo, estética), en **Editar** marque **También presta servicios (por ejemplo, estética)**. Así aparece en Vender y en la Agenda, y en la liquidación solo por sus servicios; sus vales y créditos siguen en Deducciones del personal.
- **Liquidación**: **Porcentaje de comisión fijo** (vacío = se paga según el servicio), **Aplica cuota de mantenimiento**, **IVA solo informativo**, **Base de IVA**, **Adicional fijo por quincena** y **El faltante va a descuento salarial**.
- **Datos de pago**: **Cédula**, **Banco**, **IBAN** y **Alias del nombre**.

> En **Alias del nombre** escriba, separadas por comas, las otras formas en que aparece el nombre de la persona en los archivos de cierre diario. Así la importación de cierres la reconoce sola.

### Sucursales y metas

1. En [Sucursales](/barbers/locations) haga clic en **+ Agregar sucursal**, escriba el nombre y la dirección, y haga clic en **Crear sucursal**.
2. Las metas de venta se definen en el [Panel](/barbers/panel), en **Metas y días de operación**: **Meta mensual (₡)** y **Meta diaria (₡)** por sucursal, y los **Días que el local no abre**. Luego haga clic en **Guardar metas**.

### Servicios y precios por sucursal

1. En [Servicios](/barbers/services) haga clic en **+ Agregar servicio**: nombre, categoría y **Porcentaje de comisión predeterminado**.
2. El porcentaje se escribe como decimal: 0.20 significa 20 %.
3. El precio se define por sucursal: abra la sucursal en Sucursales (botón **Ver →**), vaya a **Precios de servicios**, escriba el precio en **Definir precio** y haga clic en **Guardar cambios**.
4. La duración de cada servicio para la agenda se configura en [Configurar agenda](/barbers/agenda/settings).

### Servicios que hace cada persona

Cada profesional solo puede facturar y recibir citas de los servicios que tenga asignados. Si no tiene ninguno, Vender y la Agenda no le dejan registrar nada hasta que un administrador se los asigne.

1. Abra [Configurar agenda](/barbers/agenda/settings) y elija a la persona.
2. En **Servicios autorizados** los servicios están agrupados por categoría. Use **Todos** o **Ninguno** para marcar o quitar una categoría completa, ajuste servicios sueltos si hace falta y guarde.

> Cuando cree un servicio nuevo, asígneselo a quienes lo hacen; si no, nadie lo podrá facturar.

### Productos

1. En [Productos](/barbers/products) haga clic en **+ Agregar producto**.
2. Complete **Nombre del producto**, **Precio**, **Comisión de venta (₡ por unidad)** y marque **Gravar con IVA** si al precio se le suma el IVA.
3. Un cambio de precio solo aplica a las ventas nuevas.
4. Opcional: con **Editar** puede poner un **Precio colaborador**, que es lo que paga un profesional cuando se lleva el producto a crédito. Si lo deja vacío, se cobra el precio normal.

### Métodos de pago

1. En [Métodos de pago](/barbers/payment-methods) haga clic en **+ Agregar método de pago**.
2. En **Porcentaje de comisión del medio de pago** escriba la comisión como decimal: 0.065 para 6,5 %. Use 0 para efectivo y SINPE.
3. Esa comisión se rebaja en la liquidación del profesional. Un cambio solo aplica a los servicios que se registren de ahora en adelante.

### Configuración del local

En [Configuración](/barbers/settings) se definen el **IVA**, la **Cuota diaria de mantenimiento**, sobre qué precio se cobra el datáfono (**El datáfono se cobra sobre**) y el **Correo para facturas electrónicas**. Haga clic en **Guardar cambios**.

### Roles de las personas

En la misma página de Configuración, la sección **Personas y roles** lista a todos los usuarios.

1. Para agregar a alguien, invítelo primero desde **Equipo**.
2. Elija su rol: **Administrador** (todo), **Cajera** (recepción: ventas, vales, propinas, asistencia) o **Contador** (solo consulta: liquidaciones, reportes, historial, caja).
3. Si hay más de una sucursal, en **Locales** marque dónde puede trabajar. Sin locales marcados, puede trabajar en todos.

> El rol que se asigna aquí es el que manda dentro de Barbers, sin importar el rol que la persona tenga en la organización.

### Identidad visual (logo y colores)

En **Catálogos → [Identidad visual](/barbers/branding)** (solo administradores):

1. Escriba el **Nombre comercial** (el que se ve arriba y en los comprobantes).
2. Haga clic en **Subir logo** y elija el archivo (PNG, JPG, WebP o SVG, hasta 2 MB). Se muestra cómo se ve sobre fondo claro y oscuro.
3. Elija el **Color primario** y el **Color secundario** con el selector o escribiendo el código (por ejemplo #7B8F84). **Usar colores NOURA** pone los de la marca.
4. Revise la **Vista previa** y haga clic en **Guardar y aplicar**.

> El sistema elige solo si el texto sobre el color va en negro o blanco, para que siempre se lea. Cada cambio queda en el Historial con el valor anterior; para volver atrás, ponga de nuevo el valor anterior o use **Volver a los colores predeterminados**.

## Si algo sale mal

- **"No puede cambiar su propio rol."**: pida a otro administrador que lo haga.
- **"El porcentaje debe ser mayor a 0 % y como máximo 100 %."**: revise el porcentaje escrito.
- **"Ese IBAN no parece válido (p. ej. CR05015202001026284066)."**: revise el IBAN en Datos de pago.
- **"El IVA debe estar entre 0 % y 99 %."**: corrija el IVA en Configuración.
- **"Solo se pueden eliminar cambios que aún no han comenzado."**: un cambio de comisión que ya empezó no se borra; registre otro cambio con la fecha nueva.

## Relacionado

- [Importar precios](/barbers/price-import)
- [Historial](/barbers/history)
`,
};

export default article;
