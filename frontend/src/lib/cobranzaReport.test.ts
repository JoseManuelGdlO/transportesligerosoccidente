import { Workbook } from "exceljs";
import { describe, expect, it } from "vitest";
import type { jsPDF } from "jspdf";
import { buildWorkbookBuffer } from "@/lib/exportXlsxBuild";
import { fmtNumber } from "@/lib/format";
import {
  buildCobranzaPdf,
  cobranzaWorkbook,
  filterCobranzaRows,
  type CobranzaRow,
} from "./cobranzaReport";

function pdfText(doc: jsPDF): string {
  const internal = doc as unknown as { internal?: { pages?: unknown[] } };
  const pages = internal.internal?.pages;
  if (!Array.isArray(pages)) return "";
  const parts: string[] = [];
  for (let i = 1; i < pages.length; i++) {
    const page = pages[i];
    if (!Array.isArray(page)) continue;
    for (const token of page) {
      if (typeof token !== "string") continue;
      const matches = token.match(/\((?:\\.|[^\\)])*\)/g) ?? [];
      for (const match of matches) {
        parts.push(match.slice(1, -1).replace(/\\(.)/g, "$1"));
      }
    }
  }
  return parts.join(" ");
}

function row(partial: Partial<CobranzaRow> & Pick<CobranzaRow, "pago_id" | "cliente" | "fecha_pago" | "monto">): CobranzaRow {
  return {
    document_id: "doc",
    entidad_id: "c:1",
    client_id: "1",
    folio_factura: "FAC-1",
    uuid_factura: "UUID-FAC",
    fecha_emision: "2026-03-01",
    estatus_factura: "abierta",
    estatus: "Al día",
    forma_pago: "03 - Transferencia electrónica de fondos",
    folio_complemento: "P-15",
    uuid_complemento: "UUID-PAGO",
    ...partial,
  };
}

const base: CobranzaRow[] = [
  row({
    pago_id: "p1",
    entidad_id: "c:aceros",
    client_id: "aceros",
    cliente: "ACEROS HH",
    folio_factura: "FAC-10",
    uuid_factura: "UUID-10",
    fecha_emision: "2026-03-01",
    estatus_factura: "abierta",
    estatus: "Al día",
    fecha_pago: "2026-04-02",
    monto: 400,
    folio_complemento: "P-15",
  }),
  row({
    pago_id: "p2",
    entidad_id: "c:aceros",
    client_id: "aceros",
    cliente: "ACEROS HH",
    folio_factura: "FAC-11",
    uuid_factura: "UUID-11",
    fecha_emision: "2026-01-10",
    estatus_factura: "abierta",
    estatus: "Vencida",
    fecha_pago: "2026-05-01",
    monto: 100,
    forma_pago: "",
    folio_complemento: "Externo",
    uuid_complemento: "",
  }),
  row({
    pago_id: "p3",
    entidad_id: "c:vimi",
    client_id: "vimi",
    cliente: "VIMIFOS",
    folio_factura: "FAC-20",
    uuid_factura: "UUID-20",
    fecha_emision: "2026-02-01",
    estatus_factura: "pagada",
    estatus: "Pagada",
    fecha_pago: "2026-04-15",
    monto: 500,
    forma_pago: "01 - Efectivo",
    folio_complemento: "P-20",
    uuid_complemento: "UUID-20-P",
  }),
];

describe("filterCobranzaRows", () => {
  it("deja solo los abonos cuya fecha de pago cae en el rango, inclusive", () => {
    const rows = filterCobranzaRows(base, {
      entidadIds: null,
      pagoDesde: "2026-04-02",
      pagoHasta: "2026-04-15",
      emisionDesde: "",
      emisionHasta: "",
      estatus: "todos",
    });
    expect(rows.map((item) => item.pago_id)).toEqual(["p1", "p3"]);
  });

  it("el rango de emisión recorta por la factura, no por el abono", () => {
    const rows = filterCobranzaRows(base, {
      entidadIds: null,
      pagoDesde: "",
      pagoHasta: "",
      emisionDesde: "2026-02-01",
      emisionHasta: "2026-03-31",
      estatus: "todos",
    });
    expect(rows.map((item) => item.pago_id)).toEqual(["p1", "p3"]);
  });

  it("abierta incluye al día y vencida, y excluye pagada", () => {
    const rows = filterCobranzaRows(base, {
      entidadIds: null,
      pagoDesde: "",
      pagoHasta: "",
      emisionDesde: "",
      emisionHasta: "",
      estatus: "abierta",
    });
    expect(rows.map((item) => item.pago_id)).toEqual(["p1", "p2"]);
  });

  it("cancelada solo deja facturas canceladas", () => {
    const rows = filterCobranzaRows(
      [
        ...base,
        row({
          pago_id: "p4",
          entidad_id: "c:x",
          client_id: "x",
          cliente: "CANCELADO",
          folio_factura: "FAC-99",
          estatus_factura: "cancelada",
          estatus: "Cancelada",
          fecha_pago: "2026-04-01",
          monto: 10,
        }),
      ],
      {
        entidadIds: null,
        pagoDesde: "",
        pagoHasta: "",
        emisionDesde: "",
        emisionHasta: "",
        estatus: "cancelada",
      },
    );
    expect(rows.map((item) => item.pago_id)).toEqual(["p4"]);
  });

  it("al día, vencida y pagada son filtros distintos", () => {
    const filtros = {
      entidadIds: null,
      pagoDesde: "",
      pagoHasta: "",
      emisionDesde: "",
      emisionHasta: "",
    };
    expect(filterCobranzaRows(base, { ...filtros, estatus: "al_dia" }).map((item) => item.pago_id)).toEqual(["p1"]);
    expect(filterCobranzaRows(base, { ...filtros, estatus: "vencida" }).map((item) => item.pago_id)).toEqual(["p2"]);
    expect(filterCobranzaRows(base, { ...filtros, estatus: "pagada" }).map((item) => item.pago_id)).toEqual(["p3"]);
  });

  it("sin clientes marcados no hay renglones; con uno, solo ese", () => {
    const filtros = {
      pagoDesde: "",
      pagoHasta: "",
      emisionDesde: "",
      emisionHasta: "",
      estatus: "todos" as const,
    };
    expect(filterCobranzaRows(base, { ...filtros, entidadIds: [] })).toEqual([]);
    expect(filterCobranzaRows(base, { ...filtros, entidadIds: ["c:vimi"] }).map((item) => item.pago_id)).toEqual([
      "p3",
    ]);
  });

  it("ordena por cliente y luego por fecha de pago", () => {
    const rows = filterCobranzaRows(
      [base[2]!, base[1]!, base[0]!],
      {
        entidadIds: null,
        pagoDesde: "",
        pagoHasta: "",
        emisionDesde: "",
        emisionHasta: "",
        estatus: "todos",
      },
    );
    expect(rows.map((item) => item.pago_id)).toEqual(["p1", "p2", "p3"]);
  });
});

describe("buildCobranzaPdf", () => {
  it("imprime folio, uuid, complemento y el total de los abonos", () => {
    const doc = buildCobranzaPdf({
      rows: filterCobranzaRows(base, {
        entidadIds: null,
        pagoDesde: "",
        pagoHasta: "",
        emisionDesde: "",
        emisionHasta: "",
        estatus: "todos",
      }),
      subtitle: "Pagos: todas las fechas",
      empresaLineas: ["GOCAL TRANSPORTACIONES"],
      generadoEn: new Date("2026-12-08T12:00:00"),
    });
    const text = pdfText(doc);
    expect(text).toContain("Reporte de cobranza");
    expect(text).toContain("ACEROS HH");
    expect(text).toContain("FAC-10");
    expect(text).toContain("UUID-10");
    expect(text).toContain("P-15");
    expect(text).toContain(fmtNumber(1000, 2));
  });
});

describe("cobranzaWorkbook", () => {
  it("exporta un renglón por abono y suma el monto", async () => {
    const sheet = cobranzaWorkbook(
      filterCobranzaRows(base, {
        entidadIds: null,
        pagoDesde: "",
        pagoHasta: "",
        emisionDesde: "",
        emisionHasta: "",
        estatus: "todos",
      }),
      "Pagos: todas las fechas",
    );
    const bytes = await buildWorkbookBuffer([sheet]);
    const wb = new Workbook();
    await wb.xlsx.load(bytes as unknown as Parameters<Workbook["xlsx"]["load"]>[0]);
    const ws = wb.getWorksheet("Cobranza");
    expect(ws?.getCell("A1").value).toBe("Reporte de cobranza");
    expect(ws?.getCell("A3").value).toBe("Cliente");
    expect(ws?.getCell("B4").value).toBe("FAC-10");
    expect(ws?.getCell("C4").value).toBe("UUID-10");
    expect(ws?.getCell("G4").value).toBe(400);
    expect(ws?.getCell("I4").value).toBe("P-15");
    expect(ws?.getCell("A7").value).toBe("TOTALES");
    expect(ws?.getCell("G7").value).toBe(1000);
  });
});
