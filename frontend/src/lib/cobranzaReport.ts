import { jsPDF } from "jspdf";
import { autoTable, type CellInput } from "jspdf-autotable";
import { fmtPdfDate } from "@/lib/accountStatementPdf";
import type { WorkbookSheet } from "@/lib/exportXlsx";
import { fmtNumber } from "@/lib/format";

export type CobranzaEstatusFiltro = "todos" | "abierta" | "al_dia" | "vencida" | "pagada" | "cancelada";

export interface CobranzaRow {
  pago_id: string;
  document_id: string;
  entidad_id: string;
  client_id: string | null;
  cliente: string;
  folio_factura: string;
  uuid_factura: string;
  fecha_emision: string;
  estatus_factura: "abierta" | "pagada" | "cancelada";
  estatus: "Al día" | "Vencida" | "Pagada" | "Cancelada";
  fecha_pago: string;
  monto: number;
  forma_pago: string;
  folio_complemento: string;
  uuid_complemento: string;
}

export interface CobranzaFiltros {
  /** Null incluye a todos. Un arreglo vacío no incluye a ninguno. */
  entidadIds: string[] | null;
  pagoDesde: string;
  pagoHasta: string;
  emisionDesde: string;
  emisionHasta: string;
  estatus: CobranzaEstatusFiltro;
}

const ESTATUS_LABEL: Record<CobranzaEstatusFiltro, string> = {
  todos: "Todos",
  abierta: "Abierta",
  al_dia: "Al día",
  vencida: "Vencida",
  pagada: "Pagada",
  cancelada: "Cancelada",
};

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function pdfSafeText(text: string): string {
  return text
    .replace(/\u2192/g, " > ")
    .replace(/\u2014/g, "-")
    .replace(/\u2013/g, "-")
    .replace(/\u2212/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, " ");
}

function day(iso: string): string {
  return iso.trim().slice(0, 10);
}

function inRange(iso: string, desde: string, hasta: string): boolean {
  const value = day(iso);
  if (desde && value < desde) return false;
  if (hasta && value > hasta) return false;
  return true;
}

function matchEstatus(row: CobranzaRow, estatus: CobranzaEstatusFiltro): boolean {
  if (estatus === "todos") return true;
  if (estatus === "abierta") return row.estatus_factura === "abierta";
  if (estatus === "al_dia") return row.estatus === "Al día";
  if (estatus === "vencida") return row.estatus === "Vencida";
  if (estatus === "pagada") return row.estatus === "Pagada";
  return row.estatus === "Cancelada";
}

function compareRows(a: CobranzaRow, b: CobranzaRow): number {
  const cliente = a.cliente.localeCompare(b.cliente, "es", { sensitivity: "base" });
  if (cliente !== 0) return cliente;
  const fecha = a.fecha_pago.localeCompare(b.fecha_pago);
  if (fecha !== 0) return fecha;
  const folio = a.folio_factura.localeCompare(b.folio_factura, "es", { numeric: true, sensitivity: "base" });
  if (folio !== 0) return folio;
  return a.pago_id.localeCompare(b.pago_id);
}

export function filterCobranzaRows(rows: CobranzaRow[], filtros: CobranzaFiltros): CobranzaRow[] {
  return rows
    .filter((row) => {
      if (filtros.entidadIds && !filtros.entidadIds.includes(row.entidad_id)) return false;
      if (!inRange(row.fecha_pago, filtros.pagoDesde, filtros.pagoHasta)) return false;
      if (!inRange(row.fecha_emision, filtros.emisionDesde, filtros.emisionHasta)) return false;
      return matchEstatus(row, filtros.estatus);
    })
    .sort(compareRows);
}

function rangeLabel(desde: string, hasta: string, vacio: string): string {
  if (desde && hasta) return `${fmtPdfDate(desde)} al ${fmtPdfDate(hasta)}`;
  if (desde) return `desde ${fmtPdfDate(desde)}`;
  if (hasta) return `hasta ${fmtPdfDate(hasta)}`;
  return vacio;
}

export function cobranzaSubtitle(opts: {
  pagoDesde: string;
  pagoHasta: string;
  emisionDesde: string;
  emisionHasta: string;
  estatus: CobranzaEstatusFiltro;
  clientesLabel: string | null;
}): string {
  return [
    `Pagos: ${rangeLabel(opts.pagoDesde, opts.pagoHasta, "todas las fechas")}`,
    `Emision: ${rangeLabel(opts.emisionDesde, opts.emisionHasta, "todas")}`,
    `Estado: ${ESTATUS_LABEL[opts.estatus]}`,
    `Clientes: ${opts.clientesLabel ?? "Todos"}`,
  ].join(". ");
}

export function cobranzaFilename(pagoDesde: string, pagoHasta: string, ext: "pdf" | "xlsx"): string {
  const span = [pagoDesde, pagoHasta].filter(Boolean).join("_");
  return span ? `cobranza_${span}.${ext}` : `cobranza.${ext}`;
}

export function normalizeCobranzaRow(raw: Record<string, unknown>): CobranzaRow {
  const estatusFactura =
    raw.estatus_factura === "pagada" || raw.estatus_factura === "cancelada" ? raw.estatus_factura : "abierta";
  const estatus =
    raw.estatus === "Vencida" || raw.estatus === "Pagada" || raw.estatus === "Cancelada" ? raw.estatus : "Al día";
  return {
    pago_id: String(raw.pago_id ?? ""),
    document_id: String(raw.document_id ?? ""),
    entidad_id: String(raw.entidad_id ?? ""),
    client_id: raw.client_id != null && String(raw.client_id).trim() ? String(raw.client_id) : null,
    cliente: String(raw.cliente ?? ""),
    folio_factura: String(raw.folio_factura ?? ""),
    uuid_factura: String(raw.uuid_factura ?? ""),
    fecha_emision: day(String(raw.fecha_emision ?? "")),
    estatus_factura: estatusFactura,
    estatus,
    fecha_pago: day(String(raw.fecha_pago ?? "")),
    monto: Number(raw.monto ?? 0),
    forma_pago: String(raw.forma_pago ?? ""),
    folio_complemento: String(raw.folio_complemento ?? ""),
    uuid_complemento: String(raw.uuid_complemento ?? ""),
  };
}

function imageFormat(dataUrl: string): "PNG" | "JPEG" | "WEBP" {
  if (dataUrl.includes("image/jpeg") || dataUrl.includes("image/jpg")) return "JPEG";
  if (dataUrl.includes("image/webp")) return "WEBP";
  return "PNG";
}

function totalRow(label: string, total: number): CellInput[] {
  return [
    { content: label, colSpan: 5, styles: { fontStyle: "bold", halign: "right" } },
    { content: fmtNumber(total, 2), styles: { fontStyle: "bold", halign: "right" } },
    "",
    "",
  ];
}

export function buildCobranzaPdf(opts: {
  rows: CobranzaRow[];
  subtitle: string;
  empresaLineas: string[];
  logoDataUrl?: string | null;
  generadoEn?: Date;
}): jsPDF {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "letter" });
  const margin = 10;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  let companyBottom = 10;
  if (opts.logoDataUrl) {
    try {
      doc.addImage(opts.logoDataUrl, imageFormat(opts.logoDataUrl), margin, 8, 16, 16);
    } catch {
      // Un logo ilegible no debe impedir el reporte.
    }
  }

  const textX = opts.logoDataUrl ? margin + 20 : margin;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  let y = 12;
  for (const line of opts.empresaLineas) {
    const wrapped = doc.splitTextToSize(pdfSafeText(line), pageW * 0.46);
    doc.text(wrapped, textX, y);
    y += wrapped.length * 3.5;
  }
  companyBottom = Math.max(companyBottom, y);

  let rightY = 12;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("Reporte de cobranza", pageW - margin, rightY, { align: "right" });
  rightY += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const filtroLines = doc.splitTextToSize(pdfSafeText(opts.subtitle), pageW * 0.5);
  doc.text(filtroLines, pageW - margin, rightY, { align: "right" });
  rightY += filtroLines.length * 4;

  const body: CellInput[][] = [];
  let grand = 0;
  let current = "";
  let bucket: CobranzaRow[] = [];
  const flush = () => {
    if (!bucket.length) return;
    const total = round2(bucket.reduce((acc, row) => acc + row.monto, 0));
    grand += total;
    body.push(totalRow("Total del cliente:", total));
    bucket = [];
  };
  for (const row of opts.rows) {
    if (row.entidad_id !== current) {
      flush();
      current = row.entidad_id;
      body.push([
        {
          content: row.cliente,
          colSpan: 8,
          styles: { fontStyle: "bold", fillColor: [255, 255, 255], textColor: [33, 37, 41] },
        },
      ]);
    }
    bucket.push(row);
    body.push([
      row.folio_factura,
      row.uuid_factura || "-",
      fmtPdfDate(row.fecha_emision),
      row.estatus,
      fmtPdfDate(row.fecha_pago),
      fmtNumber(row.monto, 2),
      row.forma_pago || "-",
      row.folio_complemento || "-",
    ]);
  }
  flush();
  body.push(totalRow("Total del reporte:", round2(grand)));

  autoTable(doc, {
    startY: Math.max(companyBottom, rightY) + 3,
    margin: { left: margin, right: margin, bottom: 16, top: 12 },
    theme: "plain",
    showHead: "everyPage",
    head: [[
      "Folio factura",
      "UUID",
      "Emisión",
      "Estado",
      "Fecha de pago",
      "Monto",
      "Forma de pago",
      "Complemento",
    ]],
    body,
    styles: { fontSize: 7, cellPadding: 1.1, font: "helvetica", textColor: [33, 37, 41], lineWidth: 0 },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [33, 37, 41],
      fontStyle: "bold",
      fontSize: 7,
      lineWidth: { bottom: 0.3 },
      lineColor: [33, 37, 41],
    },
    columnStyles: { 5: { halign: "right" } },
    didParseCell: (hookData) => {
      hookData.cell.text = hookData.cell.text.map((line) => pdfSafeText(String(line)));
    },
  });

  const generado = (opts.generadoEn ?? new Date()).toLocaleString("es-MX", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(33, 37, 41);
    doc.text(pdfSafeText(generado), pageW - margin, pageH - 8, { align: "right" });
    doc.text(`Pagina ${i} de ${total}`, pageW - margin, pageH - 4, { align: "right" });
  }
  return doc;
}

export function cobranzaWorkbook(rows: CobranzaRow[], subtitle: string): WorkbookSheet {
  return {
    type: "table",
    name: "Cobranza",
    title: "Reporte de cobranza",
    subtitle,
    totals: true,
    columns: [
      { key: "cliente", header: "Cliente", kind: "text", width: 28, total: "none" },
      { key: "folio_factura", header: "Folio factura", kind: "text", width: 16, total: "none" },
      { key: "uuid_factura", header: "UUID factura", kind: "text", width: 38, total: "none" },
      { key: "fecha_emision", header: "Fecha emisión", kind: "text", width: 16, total: "none" },
      { key: "estatus", header: "Estado", kind: "text", width: 14, total: "none" },
      { key: "fecha_pago", header: "Fecha pago", kind: "text", width: 16, total: "none" },
      { key: "monto", header: "Monto", kind: "money", width: 16 },
      { key: "forma_pago", header: "Forma de pago", kind: "text", width: 36, total: "none" },
      { key: "folio_complemento", header: "Folio complemento", kind: "text", width: 20, total: "none" },
      { key: "uuid_complemento", header: "UUID complemento", kind: "text", width: 38, total: "none" },
    ],
    rows: rows.map((row) => ({
      cliente: row.cliente,
      folio_factura: row.folio_factura,
      uuid_factura: row.uuid_factura,
      fecha_emision: row.fecha_emision,
      estatus: row.estatus,
      fecha_pago: row.fecha_pago,
      monto: row.monto,
      forma_pago: row.forma_pago,
      folio_complemento: row.folio_complemento,
      uuid_complemento: row.uuid_complemento,
    })),
  };
}
