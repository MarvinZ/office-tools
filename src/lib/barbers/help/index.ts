import { canAny, type BarbersRole } from "../permissions";
import type { HelpArticle } from "./types";
import vender from "./articles/vender";
import agenda from "./articles/agenda";
import caja from "./articles/caja";
import anularServicio from "./articles/anular-servicio";
import importarCierres from "./articles/importar-cierres";
import liquidaciones from "./articles/liquidaciones";
import comisionesProductos from "./articles/comisiones-productos";
import inventario from "./articles/inventario";
import importarClientesProductos from "./articles/importar-clientes-productos";
import catalogosYRoles from "./articles/catalogos-y-roles";
import reporteVentas from "./articles/reporte-ventas";

/**
 * Barbers help (Ayuda): how-to guides in Spanish. To add one, write a file in
 * ./articles (same shape as the others) and list it here.
 */
export const HELP_ARTICLES: HelpArticle[] = [
  vender,
  agenda,
  caja,
  anularServicio,
  importarCierres,
  liquidaciones,
  comisionesProductos,
  inventario,
  importarClientesProductos,
  catalogosYRoles,
  reporteVentas,
].sort((a, b) => a.order - b.order);

/** The articles a role can read (those about pages it can open). */
export function helpArticlesFor(role: BarbersRole): HelpArticle[] {
  return HELP_ARTICLES.filter((a) => canAny(role, a.areas));
}

export function helpArticle(role: BarbersRole, slug: string): HelpArticle | null {
  return helpArticlesFor(role).find((a) => a.slug === slug) ?? null;
}
