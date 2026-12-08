import { describe, expect, it } from "vitest";
import type { jsPDF } from "jspdf";
import {
  buildAccountStatementPdf,
  columnasVisibles,
  coincideEstatusFactura,
  diasAtraso,
  empresaLineasParaSaldos,
  enRangoFecha,
  groupSaldos,
  filasDocumento,
  filtrarPorClasificacion,
  filtrosClasificacionActivos,
  rowFromAccountDocument,
  statementWorkbook,
  type AccountStatementRow,
} from "./accountStatementPdf";
import type { AccountDocument } from "@/types/tlo";
import { DEFAULT_TEMPLATE_SETTLEMENT, DEFAULT_TEMPLATE_TRIP, type PdfTemplatesConfig } from "@/types/pdfTemplate";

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
      for (const m of matches) {
        parts.push(m.slice(1, -1).replace(/\\(.)/g, "$1"));
      }
    }
  }
  return parts.join(" ");
}

function row(partial: Partial<AccountStatementRow> & Pick<AccountStatementRow, "entidad_id" | "entidad_nombre">): AccountStatementRow {
  return {
    tipo_docto: "FACTURA",
    folio: "RA-1",
    fecha_emision: "2026-09-24",
    fecha_ingreso_cobranza: null,
    fecha_vencimiento: null,
    monto_original: 0,
    abonos: 0,
    saldo_pendiente: 0,
    ...partial,
  };
}

function cxc(partial: Partial<AccountDocument> = {}): AccountDocument {
  return {
    id: "d1",
    tipo: "cxc",
    entidad_nombre: "LATEX MEXICANA",
    folio: "RA-1",
    concepto: "Servicio",
    conceptos: [],
    fecha_emision: "2026-09-24",
    monto_original: 100,
    abonos: 0,
    saldo_pendiente: 100,
    estatus: "abierta",
    estatus_display: "Al día",
    origen: "viaje",
    ...partial,
  };
}

describe("rowFromAccountDocument", () => {
  it("pone FACTURA, EFECTIVO o SIN COMISION según la modalidad del viaje", () => {
    expect(rowFromAccountDocument(cxc()).tipo_docto).toBe("FACTURA");
    expect(rowFromAccountDocument(cxc({ modalidad_cobro: "factura" })).tipo_docto).toBe("FACTURA");
    expect(rowFromAccountDocument(cxc({ modalidad_cobro: "efectivo" })).tipo_docto).toBe("EFECTIVO");
    expect(rowFromAccountDocument(cxc({ modalidad_cobro: "sin_comision" })).tipo_docto).toBe("SIN COMISION");
  });
});

describe("diasAtraso", () => {
  it("sin vencimiento es 0", () => {
    expect(diasAtraso(null, "2026-10-01")).toBe(0);
    expect(diasAtraso("", "2026-10-01")).toBe(0);
    expect(diasAtraso(undefined, "2026-10-01")).toBe(0);
  });

  it("es negativo cuando el corte es anterior al vencimiento", () => {
    expect(diasAtraso("2026-10-21", "2026-10-01")).toBe(-20);
  });
});

describe("groupSaldos", () => {
  it("agrupa por cliente y suma totales del reporte", () => {
    const { grupos, totales } = groupSaldos([
      row({
        entidad_id: "c:2",
        entidad_nombre: "RECAL ESTRUCTURAS",
        folio: "RA-304",
        fecha_emision: "2026-09-30",
        monto_original: 545664,
        saldo_pendiente: 545664,
      }),
      row({
        entidad_id: "c:1",
        entidad_nombre: "LATEX MEXICANA",
        folio: "RA-305",
        fecha_emision: "2026-09-30",
        monto_original: 100,
        abonos: 40,
        saldo_pendiente: 60,
      }),
      row({
        entidad_id: "c:1",
        entidad_nombre: "LATEX MEXICANA",
        folio: "RA-303",
        fecha_emision: "2026-09-24",
        monto_original: 12903.84,
        saldo_pendiente: 12903.84,
      }),
    ]);

    expect(grupos.map((g) => g.nombre)).toEqual(["LATEX MEXICANA", "RECAL ESTRUCTURAS"]);
    expect(grupos[0].rows.map((r) => r.folio)).toEqual(["RA-303", "RA-305"]);
    expect(grupos[0]).toMatchObject({ neto: 13003.84, pagos: 40, saldo: 12963.84 });
    expect(grupos[1]).toMatchObject({ neto: 545664, pagos: 0, saldo: 545664 });
    expect(totales).toEqual({ neto: 558667.84, pagos: 40, saldo: 558627.84 });
  });

  it("ordena por la columna elegida y deja las fechas vacías al final", () => {
    const rows = [
      row({
        entidad_id: "c:1",
        entidad_nombre: "RECAL ACEROS",
        folio: "CP-4847",
        fecha_emision: "2026-11-05",
        fecha_ingreso_cobranza: "2026-11-26",
        fecha_vencimiento: "2026-12-04",
      }),
      row({
        entidad_id: "c:1",
        entidad_nombre: "RECAL ACEROS",
        folio: "CP-4742",
        fecha_emision: "2026-11-11",
        fecha_ingreso_cobranza: "2026-11-11",
        fecha_vencimiento: null,
      }),
      row({
        entidad_id: "c:1",
        entidad_nombre: "RECAL ACEROS",
        folio: "CP-4519",
        fecha_emision: "2026-10-21",
        fecha_ingreso_cobranza: null,
        fecha_vencimiento: "2026-12-03",
      }),
    ];

    expect(groupSaldos(rows).grupos[0].rows.map((r) => r.folio)).toEqual(["CP-4519", "CP-4742", "CP-4847"]);
    expect(groupSaldos(rows, "expedicion").grupos[0].rows.map((r) => r.folio)).toEqual([
      "CP-4519",
      "CP-4847",
      "CP-4742",
    ]);
    expect(groupSaldos(rows, "recepcion").grupos[0].rows.map((r) => r.folio)).toEqual([
      "CP-4742",
      "CP-4847",
      "CP-4519",
    ]);
    expect(groupSaldos(rows, "vencimiento").grupos[0].rows.map((r) => r.folio)).toEqual([
      "CP-4519",
      "CP-4847",
      "CP-4742",
    ]);
  });
});

describe("empresaLineasParaSaldos", () => {
  const config: PdfTemplatesConfig = {
    version: 2,
    settlement: DEFAULT_TEMPLATE_SETTLEMENT,
    trip: DEFAULT_TEMPLATE_TRIP,
  };

  it("usa el nombre del tenant si el bloque sigue siendo el ejemplo", () => {
    expect(empresaLineasParaSaldos(config, "Transportes Ligeros")).toEqual(["Transportes Ligeros"]);
  });

  it("prefiere el texto personalizado de liquidación", () => {
    const custom = structuredClone(config);
    const block = custom.settlement.sections.header.find((b) => b.id === "company_fiscal_block");
    if (block) block.props = { ...block.props, text: "GOCAL TRANSPORTACIONES\nRFC: RTR1502233P2" };
    expect(empresaLineasParaSaldos(custom, "Transportes Ligeros")).toEqual([
      "GOCAL TRANSPORTACIONES",
      "RFC: RTR1502233P2",
    ]);
  });
});

describe("buildAccountStatementPdf", () => {
  it("crea un PDF con dos clientes y el título Saldos de Clientes", () => {
    const { grupos, totales } = groupSaldos([
      row({
        entidad_id: "c:1",
        entidad_nombre: "LATEX MEXICANA",
        folio: "RA-303",
        fecha_emision: "2026-09-24",
        monto_original: 12903.84,
        saldo_pendiente: 12903.84,
      }),
      row({
        entidad_id: "c:2",
        entidad_nombre: "RECAL ESTRUCTURAS",
        folio: "RA-304",
        fecha_emision: "2026-09-30",
        fecha_ingreso_cobranza: "2026-09-30",
        fecha_vencimiento: "2026-10-21",
        monto_original: 545664,
        saldo_pendiente: 545664,
      }),
    ]);
    const doc = buildAccountStatementPdf({
      titulo: "Saldos de Clientes",
      fechaCorte: "2026-10-01",
      alcanceLabel: "ACTIVOS",
      entidadEtiqueta: "CLIENTE",
      seleccionLabel: null,
      empresaLineas: ["GOCAL TRANSPORTACIONES"],
      grupos,
      totales,
      generadoEn: new Date("2026-10-01T15:25:00"),
    });
    const text = pdfText(doc);
    expect(text).toContain("Saldos de Clientes");
    expect(text).toContain("LATEX MEXICANA");
    expect(text).toContain("RECAL ESTRUCTURAS");
    expect(text).toContain("Totales por cliente:");
    expect(text).toContain("Totales del reporte:");
    expect(text).toContain("Fecha: 01/10/2026");
    expect(text).toContain("-20");
    expect(doc.getNumberOfPages()).toBeGreaterThan(0);
  });

  it("el detalle de lo pagado agrega fecha, complemento y uuid en el mismo reporte", () => {
    const { grupos, totales } = groupSaldos([
      row({
        entidad_id: "c:1",
        entidad_nombre: "ACEROS",
        folio: "FAC-10",
        monto_original: 1000,
        abonos: 400,
        saldo_pendiente: 600,
        pagos_detalle: [
          {
            fecha: "2026-04-02",
            monto: 400,
            forma_pago: "03 - Transferencia",
            folio_complemento: "P-15",
            uuid_factura: "UUID-10",
            uuid_complemento: "UUID-PAGO",
          },
        ],
      }),
    ]);
    const doc = buildAccountStatementPdf({
      titulo: "Saldos de Clientes",
      fechaCorte: "2026-10-01",
      alcanceLabel: "TODOS",
      entidadEtiqueta: "CLIENTE",
      seleccionLabel: null,
      empresaLineas: ["GOCAL"],
      grupos,
      totales,
      columnas: [
        "tipo",
        "folio",
        "expedicion",
        "neto",
        "pagos",
        "saldo",
        "fechaPago",
        "forma",
        "complemento",
        "uuid",
      ],
    });
    const text = pdfText(doc);
    expect(text).toContain("P-15");
    expect(text).toContain("UUID-10");
    expect(text).toContain("02/04/2026");
    expect(text).toContain("Saldo");
  });

  it("sin lo pagado no imprime la columna Pagos", () => {
    const { grupos, totales } = groupSaldos([
      row({
        entidad_id: "c:1",
        entidad_nombre: "ACEROS",
        folio: "FAC-10",
        monto_original: 1000,
        abonos: 400,
        saldo_pendiente: 600,
      }),
    ]);
    const doc = buildAccountStatementPdf({
      titulo: "Saldos de Clientes",
      fechaCorte: "2026-10-01",
      alcanceLabel: "TODOS",
      entidadEtiqueta: "CLIENTE",
      seleccionLabel: null,
      empresaLineas: ["GOCAL"],
      grupos,
      totales,
      columnas: ["tipo", "folio", "neto", "saldo"],
    });
    expect(pdfText(doc)).not.toContain("Pagos");
    expect(columnasVisibles(["tipo", "folio", "neto", "saldo"])).not.toContain("pagos");
  });
});

describe("filtros del estado de saldos", () => {
  it("el estado abierta incluye al día y vencida", () => {
    expect(coincideEstatusFactura({ estatus: "abierta", estatus_display: "Al día" }, "abierta")).toBe(true);
    expect(coincideEstatusFactura({ estatus: "abierta", estatus_display: "Vencida" }, "abierta")).toBe(true);
    expect(coincideEstatusFactura({ estatus: "pagada", estatus_display: "Pagada" }, "abierta")).toBe(false);
    expect(coincideEstatusFactura({ estatus: "abierta", estatus_display: "Vencida" }, "vencida")).toBe(true);
    expect(coincideEstatusFactura({ estatus: "abierta", estatus_display: "Al día" }, "al_dia")).toBe(true);
    expect(coincideEstatusFactura({ estatus: "abierta", estatus_display: "Al día" }, "vencida")).toBe(false);
  });

  it("el rango de fechas es inclusivo y vacío no filtra", () => {
    expect(enRangoFecha("2026-04-02", "2026-04-01", "2026-04-02")).toBe(true);
    expect(enRangoFecha("2026-04-03", "2026-04-01", "2026-04-02")).toBe(false);
    expect(enRangoFecha("2026-01-01", "", "")).toBe(true);
  });
});

describe("clasificación en el estado de saldos", () => {
  const banco = { variable_id: "var-banco", valor_id: "val-bbva", valor_nombre: "BBVA" };
  const desvio = { variable_id: "var-desvio", valor_id: "val-si", valor_nombre: "Sí" };

  function doc(
    id: string,
    clases: { variable_id: string; valor_id: string; valor_nombre: string }[],
  ) {
    return cxc({
      id,
      folio: id,
      clasificaciones: clases.map((row) => ({
        ...row,
        variable_nombre: row.variable_id,
        variable_estatus: "activo" as const,
        valor_estatus: "activo" as const,
      })),
    });
  }

  const bbva = doc("bbva", [banco, desvio]);
  const sinBanco = doc("sin-banco", [desvio]);
  const otro = doc("otro", [
    { variable_id: "var-banco", valor_id: "val-bajio", valor_nombre: "Bajío" },
    desvio,
  ]);

  it("combina dos variables y Todos no quita cuentas", () => {
    const ambos = filtrarPorClasificacion([bbva, sinBanco, otro], [
      { variableId: "var-banco", valorId: "val-bbva" },
      { variableId: "var-desvio", valorId: "val-si" },
    ]);
    expect(ambos.map((row) => row.id)).toEqual(["bbva"]);

    const soloDesvio = filtrarPorClasificacion([bbva, sinBanco, otro], [
      { variableId: "var-desvio", valorId: "val-si" },
    ]);
    expect(soloDesvio.map((row) => row.id)).toEqual(["bbva", "sin-banco", "otro"]);
  });

  it("filtrar BBVA deja fuera a la cuenta sin valor y sin filtro la celda queda vacía", () => {
    const filtradas = filtrarPorClasificacion([bbva, sinBanco], [
      { variableId: "var-banco", valorId: "val-bbva" },
    ]);
    expect(filtradas.map((row) => row.id)).toEqual(["bbva"]);

    const columna = [{ variableId: "var-banco", label: "Cuenta bancaria" }];
    const conValor = filasDocumento(rowFromAccountDocument(bbva), ["folio"], "2026-10-01", columna);
    const sinValor = filasDocumento(rowFromAccountDocument(sinBanco), ["folio"], "2026-10-01", columna);
    expect(conValor[0]?.at(-1)).toBe("BBVA");
    expect(sinValor[0]?.at(-1)).toBe("");
  });

  it("ignora el filtro de una columna destildada", () => {
    expect(
      filtrosClasificacionActivos([
        { variableId: "var-banco", label: "Cuenta bancaria", visible: false, valorId: "val-bbva" },
        { variableId: "var-desvio", label: "Desvío", visible: true, valorId: null },
        { variableId: "var-unidad", label: "Unidad", visible: true, valorId: "val-1" },
      ]),
    ).toEqual([{ variableId: "var-unidad", valorId: "val-1" }]);
  });

  it("PDF y Excel imprimen la columna encendida y la omiten apagada", () => {
    const { grupos, totales } = groupSaldos([
      rowFromAccountDocument(bbva),
    ]);
    const comun = {
      titulo: "Saldos de Clientes" as const,
      fechaCorte: "2026-10-01",
      alcanceLabel: "ACTIVOS",
      entidadEtiqueta: "CLIENTE" as const,
      seleccionLabel: null,
      empresaLineas: ["GOCAL"],
      grupos,
      totales,
      columnas: ["folio" as const],
      notas: ["Cuenta bancaria: BBVA"],
    };
    const encendida = [{ variableId: "var-banco", label: "Cuenta bancaria" }];
    const pdfOn = buildAccountStatementPdf({ ...comun, clasificacion: encendida });
    const textoOn = pdfText(pdfOn);
    expect(textoOn).toContain("Cuenta bancaria");
    expect(textoOn).toContain("BBVA");
    expect(textoOn).toContain("Cuenta bancaria: BBVA");

    const pdfOff = buildAccountStatementPdf({ ...comun, notas: [], clasificacion: [] });
    expect(pdfText(pdfOff)).not.toContain("Cuenta bancaria");

    const excelOn = statementWorkbook({
      titulo: comun.titulo,
      subtitle: "Fecha de corte: 01/10/2026. Cuenta bancaria: BBVA",
      grupos,
      totales,
      fechaCorte: comun.fechaCorte,
      columnas: comun.columnas,
      clasificacion: encendida,
    });
    const excelOff = statementWorkbook({
      titulo: comun.titulo,
      grupos,
      totales,
      fechaCorte: comun.fechaCorte,
      columnas: comun.columnas,
    });
    if (excelOn.type !== "table" || excelOff.type !== "table") throw new Error("se esperaba una hoja de tabla");
    expect(excelOn.columns.map((col) => col.header)).toContain("Cuenta bancaria");
    expect(excelOn.rows[0]?.["clase_var-banco"]).toBe("BBVA");
    expect(excelOn.subtitle).toContain("Cuenta bancaria: BBVA");
    expect(excelOff.columns.map((col) => col.header)).not.toContain("Cuenta bancaria");
  });
});
