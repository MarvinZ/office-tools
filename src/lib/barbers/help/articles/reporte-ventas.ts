import type { HelpArticle } from "../types";

const article: HelpArticle = {
  slug: "reporte-ventas",
  title: "Reporte de ventas por rango de fechas",
  summary: "Cuánto se vendió entre dos fechas: por día, forma de pago, profesional, servicio y producto, con descuentos y vales.",
  areas: ["view"],
  order: 11,
  body: `
## Para qué sirve

Muestra lo que se vendió en cualquier rango de fechas, en una sede o en todas. Sirve para revisar una semana, un mes o una quincena sin sumar a mano.

Ventas = lo que pagaron los clientes, con IVA incluido: servicios activos (los anulados no cuentan) y productos vendidos a clientes. Las propinas no se suman. Los vales se muestran aparte.

## Quién puede verlo

- **Administrador**: sí.
- **Contador**: sí.
- **Cajera**: no.

## Paso a paso

1. Entre a [Reporte de ventas](/barbers/sales-report), en el menú Reportes.
2. Elija **Desde**, **Hasta** y la sede (o todas) y toque **Aplicar**. Si no elige nada, muestra el mes en curso.
3. Arriba están los totales: vendido, servicios, productos, descuentos y vales.
4. Abajo, las tablas por forma de pago, profesional, servicio, producto, vales por persona y por día.

## Imprimir o exportar

- **Imprimir** abre la impresión del navegador; ahí puede elegir «Guardar como PDF».
- **Exportar a Excel** baja el mismo reporte con una hoja por tabla.

## Relacionado

- [Cierre del día](/barbers/register/day)
- [Reporte de cierres](/barbers/closings-report)
`,
};

export default article;
