import { describe, expect, it } from "vitest";
import { helpPlainText, parseHelp, parseInline, searchKey, slugify } from "./markdown";

describe("help markdown", () => {
  it("parses headings, paragraphs, lists and tips", () => {
    const blocks = parseHelp(`
## Paso a paso
Primero abra la caja
y luego venda.

1. Elija la **Sucursal**.
2. Toque **Guardar**.
- uno
- dos
> Consejo: revise el total.
> Sigue el consejo.
Texto final.
`);
    expect(blocks.map((b) => b.kind)).toEqual(["h2", "p", "ol", "ul", "tip", "p"]);
    expect(blocks[0]).toEqual({ kind: "h2", id: "paso-a-paso", text: "Paso a paso" });
    expect(blocks[1]).toEqual({ kind: "p", inlines: [{ kind: "text", text: "Primero abra la caja y luego venda." }] });
    expect(blocks[2]).toMatchObject({ kind: "ol", items: [[{ kind: "text", text: "Elija la " }, { kind: "bold", text: "Sucursal" }, { kind: "text", text: "." }], expect.anything()] });
    expect(blocks[4]).toEqual({ kind: "tip", inlines: [{ kind: "text", text: "Consejo: revise el total. Sigue el consejo." }] });
  });

  it("only links inside the app", () => {
    expect(parseInline("vea [Caja](/barbers/register) o [esto](https://x.com)")).toEqual([
      { kind: "text", text: "vea " },
      { kind: "link", text: "Caja", href: "/barbers/register" },
      { kind: "text", text: " o " },
      { kind: "text", text: "esto" },
    ]);
  });

  it("gives repeated headings unique ids", () => {
    const ids = parseHelp("## Qué es\n### Qué es\n## Qué es").map((b) => ("id" in b ? b.id : ""));
    expect(ids).toEqual(["que-es", "que-es-2", "que-es-3"]);
  });

  it("search text drops the markup and ignores accents", () => {
    expect(helpPlainText("## Título\n- **Vender** en [Caja](/barbers/register)")).toBe("Título\nVender en Caja");
    expect(searchKey("Liquidación")).toBe(searchKey("liquidacion"));
    expect(slugify("¿Quién puede hacerlo?")).toBe("quien-puede-hacerlo");
  });
});
