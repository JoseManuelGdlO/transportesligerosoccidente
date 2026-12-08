import { jsPDF } from "jspdf";
import { autoTable, type CellInput } from "jspdf-autotable";
import type { WorkbookSheet } from "@/lib/exportXlsx";
import type { AccountDocument, AccountDocumentOrigen } from "@/types/tlo";
import type { PdfTemplate, PdfTemplatesConfig } from "@/types/pdfTemplate";
import { tipoDoctoSaldos } from "./modalidadCobro";
import { fmtNumber, parseDateOnlyLocal } from "./format";

/** Texto de ejemplo del bloque fiscal. Si no se personalizó, no se imprime un RFC falso. */
const PLACEHOLDER_COMPANY_TEXT =
  "RAZÓN SOCIAL S.A. DE C.V.\nDirección, número exterior\nColonia, CP: 00000\nMunicipio, Estado\nRFC: XXXXXXXXXXX\nTels. 00-00000000";

const CXP_TIPO: Record<AccountDocumentOrigen, string> = {
  manual: "MANUAL",
  viaje: "VIAJE",
  combustible: "COMBUSTIBLE",
  mantenimiento: "MANTENIMIENTO",
  gasto: "GASTO",
};

export type SaldosAlcance = "activos" | "todos" | "pantalla";

/** Columna con la que se ordenan los documentos de cada cliente en el estado de saldos. */
export type SaldosOrden = "folio" | "expedicion" | "recepcion" | "vencimiento";

export const SALDOS_ALCANCE_LABEL: Record<SaldosAlcance, string> = {
  activos: "ACTIVOS",
  todos: "TODOS",
  pantalla: "FILTRO DE PANTALLA",
};

export type SaldosColumna =
  | "tipo"
  | "folio"
  | "expedicion"
  | "recepcion"
  | "vencimiento"
  | "atraso"
  | "neto"
  | "pagos"
  | "saldo"
  | "saldoMn"
  | "moneda"
  | "estado"
  | "fechaPago"
  | "forma"
  | "complemento"
  | "uuid";

export type FiltroColumnaTipo = "texto" | "fechas" | "estado";

export const COLUMNAS_REPORTE: {
  id: SaldosColumna;
  label: string;
  filtro: FiltroColumnaTipo | null;
  defecto: boolean;
}[] = [
  { id: "tipo", label: "Tipo de documento", filtro: null, defecto: true },
  { id: "folio", label: "Serie folio", filtro: "texto", defecto: true },
  { id: "expedicion", label: "Fecha de expedición", filtro: "fechas", defecto: true },
  { id: "recepcion", label: "Recepción de documento", filtro: "fechas", defecto: true },
  { id: "vencimiento", label: "Fecha de vencimiento", filtro: "fechas", defecto: true },
  { id: "atraso", label: "Días de atraso", filtro: null, defecto: true },
  { id: "neto", label: "Neto", filtro: null, defecto: true },
  { id: "pagos", label: "Pagos", filtro: null, defecto: true },
  { id: "saldo", label: "Saldo", filtro: null, defecto: true },
  { id: "saldoMn", label: "Saldo MN", filtro: null, defecto: true },
  { id: "moneda", label: "Moneda", filtro: null, defecto: true },
  { id: "estado", label: "Estado", filtro: "estado", defecto: false },
  { id: "fechaPago", label: "Fecha de pago", filtro: "fechas", defecto: false },
  { id: "forma", label: "Forma de pago", filtro: "texto", defecto: false },
  { id: "complemento", label: "Complemento", filtro: "texto", defecto: false },
  { id: "uuid", label: "UUID", filtro: "texto", defecto: false },
];

export const COLUMNAS_DEFECTO: SaldosColumna[] = COLUMNAS_REPORTE.filter((col) => col.defecto).map((col) => col.id);

export type SaldosEstatusFiltro = "todos" | "abierta" | "al_dia" | "vencida" | "pagada" | "cancelada";

export interface FiltroColumnas {
  folio: string;
  expedicionDesde: string;
  expedicionHasta: string;
  recepcionDesde: string;
  recepcionHasta: string;
  vencimientoDesde: string;
  vencimientoHasta: string;
  estado: SaldosEstatusFiltro;
  pagoDesde: string;
  pagoHasta: string;
  forma: string;
  complemento: string;
  uuid: string;
}

export const FILTRO_COLUMNAS_VACIO: FiltroColumnas = {
  folio: "",
  expedicionDesde: "",
  expedicionHasta: "",
  recepcionDesde: "",
  recepcionHasta: "",
  vencimientoDesde: "",
  vencimientoHasta: "",
  estado: "todos",
  pagoDesde: "",
  pagoHasta: "",
  forma: "",
  complemento: "",
  uuid: "",
};

export interface ColumnaClasificacion {
  variableId: string;
  label: string;
  visible: boolean;
  /** Null es «Todos»: no acota. */
  valorId: string | null;
}

export interface FiltroClasificacion {
  variableId: string;
  valorId: string;
}

export interface ColumnaClasificacionVisible {
  variableId: string;
  label: string;
}

/** Solo entran los menús visibles y distintos de Todos. Destildar la columna apaga el filtro. */
export function filtrosClasificacionActivos(columnas: ColumnaClasificacion[]): FiltroClasificacion[] {
  return columnas.flatMap((col) =>
    col.visible && col.valorId ? [{ variableId: col.variableId, valorId: col.valorId }] : [],
  );
}

export function filtrarPorClasificacion<
  T extends { clasificaciones?: { variable_id: string; valor_id: string }[] },
>(docs: T[], filtros: FiltroClasificacion[]): T[] {
  if (!filtros.length) return docs;
  return docs.filter((doc) =>
    filtros.every((filtro) =>
      (doc.clasificaciones ?? []).some(
        (row) => row.variable_id === filtro.variableId && row.valor_id === filtro.valorId,
      ),
    ),
  );
}

export interface PagoDetalle {
  fecha: string;
  monto: number;
  forma_pago: string;
  folio_complemento: string;
  uuid_factura: string;
  uuid_complemento: string;
}

export interface AccountStatementRow {
  document_id?: string;
  entidad_id: string;
  entidad_nombre: string;
  tipo_docto: string;
  folio: string;
  fecha_emision: string;
  fecha_ingreso_cobranza: string | null;
  fecha_vencimiento: string | null;
  monto_original: number;
  abonos: number;
  saldo_pendiente: number;
  estatus?: string;
  uuid_factura?: string;
  pagos_detalle?: PagoDetalle[];
  /** variableId -> nombre vigente del valor. Vacío si la cuenta no tiene esa variable. */
  clasificaciones?: Record<string, string>;
}

export interface SaldosGrupo {
  id: string;
  nombre: string;
  rows: AccountStatementRow[];
  neto: number;
  pagos: number;
  saldo: number;
}

export interface SaldosTotales {
  neto: number;
  pagos: number;
  saldo: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Helvetica (WinAnsi) no soporta →, —, etc.; un solo carácter rompe el kerning de toda la celda. */
function pdfSafeText(text: string): string {
  return text
    .replace(/\u2192/g, " > ")
    .replace(/\u2014/g, "-")
    .replace(/\u2013/g, "-")
    .replace(/\u2212/g, "-")
    .replace(/\u00B7/g, " - ")
    .replace(/\u2022/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, " ")
    .replace(/\u202F/g, " ");
}

function fmtAmount(n: number): string {
  return fmtNumber(n, 2);
}

/** `dd/MM/yyyy`. Vacío o inválido queda en guion ASCII. */
export function fmtPdfDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = parseDateOnlyLocal(String(iso).trim().slice(0, 10));
  if (!d) return "-";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

/**
 * Días de atraso = fecha de corte menos vencimiento.
 * Sin vencimiento es 0. Si el corte es anterior al vencimiento, el resultado es negativo.
 */
export function diasAtraso(fechaVencimiento: string | null | undefined, fechaCorte: string): number {
  if (!fechaVencimiento?.trim()) return 0;
  const corte = parseDateOnlyLocal(fechaCorte.trim().slice(0, 10));
  const venc = parseDateOnlyLocal(fechaVencimiento.trim().slice(0, 10));
  if (!corte || !venc) return 0;
  return Math.round((corte.getTime() - venc.getTime()) / 86_400_000);
}

export function entidadKey(
  doc: Pick<AccountDocument, "tipo" | "client_id" | "supplier_id" | "entidad_nombre">,
): string {
  if (doc.tipo === "cxc" && doc.client_id) return `c:${doc.client_id}`;
  if (doc.tipo === "cxp" && doc.supplier_id) return `s:${doc.supplier_id}`;
  return `n:${doc.entidad_nombre.trim().toLowerCase()}`;
}

export function docsConSaldo(docs: AccountDocument[]): AccountDocument[] {
  return docs.filter(
    (d) => d.saldo_pendiente > 0 && d.estatus !== "pagada" && d.estatus !== "cancelada",
  );
}

export function coincideEstatusFactura(
  doc: { estatus: string; estatus_display: string },
  filtro: SaldosEstatusFiltro,
): boolean {
  if (filtro === "todos") return true;
  if (filtro === "abierta") return doc.estatus === "abierta";
  if (filtro === "al_dia") return doc.estatus_display === "Al día";
  if (filtro === "vencida") return doc.estatus_display === "Vencida";
  if (filtro === "pagada") return doc.estatus === "pagada";
  return doc.estatus === "cancelada";
}

/** Sin límites deja pasar cualquier fecha. Una fecha vacía no entra si hay límite. */
export function enRangoFecha(iso: string | null | undefined, desde: string, hasta: string): boolean {
  if (!desde && !hasta) return true;
  const value = (iso ?? "").trim().slice(0, 10);
  if (!value) return false;
  if (desde && value < desde) return false;
  if (hasta && value > hasta) return false;
  return true;
}

export function sumaPagos(pagos: PagoDetalle[]): number {
  return round2(pagos.reduce((acc, pago) => acc + pago.monto, 0));
}

export function rowFromAccountDocument(doc: AccountDocument): AccountStatementRow {
  return {
    document_id: doc.id,
    entidad_id: entidadKey(doc),
    entidad_nombre: doc.entidad_nombre,
    tipo_docto: doc.tipo === "cxc" ? tipoDoctoSaldos(doc.modalidad_cobro) : (CXP_TIPO[doc.origen] ?? "DOCUMENTO"),
    folio: doc.folio,
    fecha_emision: doc.fecha_emision,
    fecha_ingreso_cobranza: doc.fecha_ingreso_cobranza ?? null,
    fecha_vencimiento: doc.fecha_vencimiento ?? null,
    estatus: doc.estatus_display,
    uuid_factura: doc.uuid,
    monto_original: doc.monto_original,
    abonos: doc.abonos,
    saldo_pendiente: doc.saldo_pendiente,
    clasificaciones: Object.fromEntries(
      (doc.clasificaciones ?? []).map((row) => [row.variable_id, row.valor_nombre]),
    ),
  };
}

function compareFolio(a: string, b: string): number {
  return a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });
}

/** Fechas vacías van al final. El texto ISO `YYYY-MM-DD` ya ordena de la más antigua a la más reciente. */
function compareFecha(a: string | null | undefined, b: string | null | undefined): number {
  const left = a?.trim() ?? "";
  const right = b?.trim() ?? "";
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  return left.localeCompare(right);
}

export function compareSaldosRows(a: AccountStatementRow, b: AccountStatementRow, orden: SaldosOrden): number {
  const primary =
    orden === "folio"
      ? compareFolio(a.folio, b.folio)
      : orden === "expedicion"
        ? compareFecha(a.fecha_emision, b.fecha_emision)
        : orden === "recepcion"
          ? compareFecha(a.fecha_ingreso_cobranza, b.fecha_ingreso_cobranza)
          : compareFecha(a.fecha_vencimiento, b.fecha_vencimiento);
  if (primary !== 0) return primary;
  return compareFolio(a.folio, b.folio);
}

export function groupSaldos(
  rows: AccountStatementRow[],
  orden: SaldosOrden = "folio",
): { grupos: SaldosGrupo[]; totales: SaldosTotales } {
  const map = new Map<string, SaldosGrupo>();
  for (const row of rows) {
    const id = row.entidad_id || `n:${row.entidad_nombre.trim().toLowerCase()}`;
    let grupo = map.get(id);
    if (!grupo) {
      grupo = {
        id,
        nombre: row.entidad_nombre.trim() || "Sin nombre",
        rows: [],
        neto: 0,
        pagos: 0,
        saldo: 0,
      };
      map.set(id, grupo);
    }
    grupo.rows.push(row);
    grupo.neto += row.monto_original;
    grupo.pagos += row.abonos;
    grupo.saldo += row.saldo_pendiente;
  }

  const grupos = [...map.values()]
    .map((grupo) => ({
      ...grupo,
      rows: [...grupo.rows].sort((a, b) => compareSaldosRows(a, b, orden)),
      neto: round2(grupo.neto),
      pagos: round2(grupo.pagos),
      saldo: round2(grupo.saldo),
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));

  const totales = grupos.reduce<SaldosTotales>(
    (acc, grupo) => ({
      neto: acc.neto + grupo.neto,
      pagos: acc.pagos + grupo.pagos,
      saldo: acc.saldo + grupo.saldo,
    }),
    { neto: 0, pagos: 0, saldo: 0 },
  );

  return {
    grupos,
    totales: {
      neto: round2(totales.neto),
      pagos: round2(totales.pagos),
      saldo: round2(totales.saldo),
    },
  };
}

function companyText(template?: PdfTemplate): string | null {
  if (!template) return null;
  const zones = [template.sections.header, template.sections.body, template.sections.footer];
  for (const zone of zones) {
    const block = zone.find((b) => b.id === "company_fiscal_block" && b.enabled);
    const text = block?.props?.text?.trim();
    if (text) return text;
  }
  return null;
}

function isPlaceholderCompany(text: string): boolean {
  return text.replace(/\r\n/g, "\n").trim() === PLACEHOLDER_COMPANY_TEXT;
}

/** Liquidación personalizada, si no el viaje, si no el nombre del tenant. */
export function empresaLineasParaSaldos(
  pdfConfig: PdfTemplatesConfig | null | undefined,
  tenantNombre: string,
): string[] {
  const settlement = companyText(pdfConfig?.settlement);
  const trip = companyText(pdfConfig?.trip);
  const chosen =
    settlement && !isPlaceholderCompany(settlement)
      ? settlement
      : trip && !isPlaceholderCompany(trip)
        ? trip
        : null;
  if (!chosen) {
    const name = tenantNombre.trim();
    return name ? [name] : [];
  }
  return chosen
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function imageFormat(dataUrl: string): "PNG" | "JPEG" | "WEBP" {
  if (dataUrl.includes("image/jpeg") || dataUrl.includes("image/jpg")) return "JPEG";
  if (dataUrl.includes("image/webp")) return "WEBP";
  return "PNG";
}

const COLUMNA_LABEL: Record<SaldosColumna, string> = {
  tipo: "Tipo de Docto.",
  folio: "Serie Folio",
  expedicion: "Fecha de Expedición",
  recepcion: "Recepción de documento",
  vencimiento: "Fecha de vencimiento",
  atraso: "Días de atraso",
  neto: "Neto",
  pagos: "Pagos",
  saldo: "Saldo",
  saldoMn: "Saldo MN",
  moneda: "Moneda",
  estado: "Estado",
  fechaPago: "Fecha de pago",
  forma: "Forma de pago",
  complemento: "Complemento",
  uuid: "UUID",
};

const COLUMNA_DINERO = new Set<SaldosColumna>(["neto", "pagos", "saldo", "saldoMn"]);

const ORDEN_COLUMNAS: SaldosColumna[] = COLUMNAS_REPORTE.map((col) => col.id);

export function columnasVisibles(activas: SaldosColumna[] = COLUMNAS_DEFECTO): SaldosColumna[] {
  const elegidas = new Set(activas);
  return ORDEN_COLUMNAS.filter((col) => elegidas.has(col));
}

const COLUMNAS_PAGO = new Set<SaldosColumna>(["fechaPago", "forma", "complemento", "uuid"]);

export function muestraPagos(columnas: SaldosColumna[]): boolean {
  return columnas.some((col) => COLUMNAS_PAGO.has(col));
}

function valorFactura(row: AccountStatementRow, col: SaldosColumna, fechaCorte: string): string {
  switch (col) {
    case "tipo":
      return row.tipo_docto;
    case "folio":
      return row.folio;
    case "expedicion":
      return fmtPdfDate(row.fecha_emision);
    case "recepcion":
      return fmtPdfDate(row.fecha_ingreso_cobranza);
    case "vencimiento":
      return fmtPdfDate(row.fecha_vencimiento);
    case "atraso":
      return String(diasAtraso(row.fecha_vencimiento, fechaCorte));
    case "neto":
      return fmtAmount(row.monto_original);
    case "pagos":
      return fmtAmount(row.abonos);
    case "saldo":
    case "saldoMn":
      return fmtAmount(row.saldo_pendiente);
    case "moneda":
      return "MN";
    case "estado":
      return row.estatus || "-";
    case "uuid":
      return row.uuid_factura || "-";
    case "fechaPago":
    case "forma":
    case "complemento":
      return "-";
    default:
      return "";
  }
}

function valorPago(pago: PagoDetalle, col: SaldosColumna, folio: string): string {
  switch (col) {
    case "tipo":
      return "PAGO";
    case "folio":
      return folio;
    case "pagos":
      return fmtAmount(pago.monto);
    case "fechaPago":
      return fmtPdfDate(pago.fecha);
    case "forma":
      return pago.forma_pago || "-";
    case "complemento":
      return pago.folio_complemento || "-";
    case "uuid":
      return pago.uuid_factura || pago.uuid_complemento || "-";
    case "estado":
      return "";
    default:
      return "";
  }
}

function valorCombinado(
  row: AccountStatementRow,
  pago: PagoDetalle | null,
  col: SaldosColumna,
  fechaCorte: string,
): string {
  if (!pago) return valorFactura(row, col, fechaCorte);
  if (col === "pagos") return fmtAmount(pago.monto);
  if (COLUMNAS_PAGO.has(col)) return valorPago(pago, col, row.folio);
  if (col === "uuid") return pago.uuid_factura || pago.uuid_complemento || row.uuid_factura || "-";
  return valorFactura(row, col, fechaCorte);
}

export function filasDocumento(
  row: AccountStatementRow,
  columnas: SaldosColumna[],
  fechaCorte: string,
  clasificacion: ColumnaClasificacionVisible[] = [],
): string[][] {
  const extra = clasificacion.map((col) => row.clasificaciones?.[col.variableId] ?? "");
  const pagos = row.pagos_detalle ?? [];
  if (muestraPagos(columnas) && pagos.length > 0) {
    return pagos.map((pago) => [...columnas.map((col) => valorCombinado(row, pago, col, fechaCorte)), ...extra]);
  }
  return [[...columnas.map((col) => valorCombinado(row, null, col, fechaCorte)), ...extra]];
}

function totalesRow(
  cols: SaldosColumna[],
  label: string,
  neto: number,
  pagos: number,
  saldo: number,
): CellInput[] {
  const amount = { fontStyle: "bold" as const, halign: "right" as const };
  const firstMoney = cols.findIndex((col) => COLUMNA_DINERO.has(col));
  const span = firstMoney === -1 ? cols.length : firstMoney;
  const cells: CellInput[] = [];
  if (span > 0) {
    cells.push({ content: label, colSpan: span, styles: { fontStyle: "bold", halign: "right" } });
  }
  for (const col of cols.slice(Math.max(span, 0))) {
    if (col === "neto") cells.push({ content: fmtAmount(neto), styles: amount });
    else if (col === "pagos") cells.push({ content: fmtAmount(pagos), styles: amount });
    else if (col === "saldo" || col === "saldoMn") cells.push({ content: fmtAmount(saldo), styles: amount });
    else cells.push("");
  }
  return cells;
}

export function buildAccountStatementPdf(opts: {
  titulo: "Saldos de Clientes" | "Saldos de Proveedores";
  fechaCorte: string;
  alcanceLabel: string;
  entidadEtiqueta: "CLIENTE" | "PROVEEDOR";
  /** Nombres cuando no están todos los del alcance. Null si la selección es completa. */
  seleccionLabel: string | null;
  empresaLineas: string[];
  logoDataUrl?: string | null;
  grupos: SaldosGrupo[];
  totales: SaldosTotales;
  columnas?: SaldosColumna[];
  clasificacion?: ColumnaClasificacionVisible[];
  notas?: string[];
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
      // Un logo ilegible no debe impedir el estado de saldos.
    }
  }

  const textX = opts.logoDataUrl ? margin + 20 : margin;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  let y = 12;
  const companyMaxW = pageW * 0.46;
  for (const line of opts.empresaLineas) {
    const wrapped = doc.splitTextToSize(pdfSafeText(line), companyMaxW);
    doc.text(wrapped, textX, y);
    y += wrapped.length * 3.5;
  }
  companyBottom = Math.max(companyBottom, y);

  let rightY = 12;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(pdfSafeText(opts.titulo), pageW - margin, rightY, { align: "right" });
  rightY += 7;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const filtro = opts.seleccionLabel
    ? `${opts.entidadEtiqueta}: ${opts.alcanceLabel} (${opts.seleccionLabel})`
    : `${opts.entidadEtiqueta}: ${opts.alcanceLabel}`;
  const filtroLines = doc.splitTextToSize(pdfSafeText(filtro), pageW * 0.42);
  doc.text(filtroLines, pageW - margin, rightY, { align: "right" });
  rightY += filtroLines.length * 4;
  doc.text(`Fecha: ${fmtPdfDate(opts.fechaCorte)}`, pageW - margin, rightY, { align: "right" });
  rightY += 4;
  for (const nota of opts.notas ?? []) {
    const notaLines = doc.splitTextToSize(pdfSafeText(nota), pageW * 0.42);
    doc.text(notaLines, pageW - margin, rightY, { align: "right" });
    rightY += notaLines.length * 4;
  }

  const startY = Math.max(companyBottom, rightY) + 3;
  const cols = columnasVisibles(opts.columnas);
  const clases = opts.clasificacion ?? [];
  const ancho = cols.length + clases.length;

  const body: CellInput[][] = [];
  for (const grupo of opts.grupos) {
    body.push([
      {
        content: grupo.nombre,
        colSpan: ancho,
        styles: { fontStyle: "bold", fillColor: [255, 255, 255], textColor: [33, 37, 41] },
      },
    ]);
    for (const row of grupo.rows) {
      for (const fila of filasDocumento(row, cols, opts.fechaCorte, clases)) {
        body.push(fila);
      }
    }
    body.push([...totalesRow(cols, "Totales por cliente:", grupo.neto, grupo.pagos, grupo.saldo), ...clases.map(() => "")]);
  }
  body.push([
    ...totalesRow(cols, "Totales del reporte:", opts.totales.neto, opts.totales.pagos, opts.totales.saldo),
    ...clases.map(() => ""),
  ]);

  const columnStyles: Record<number, { halign: "right" }> = {};
  cols.forEach((col, index) => {
    if (COLUMNA_DINERO.has(col) || col === "atraso") columnStyles[index] = { halign: "right" };
  });

  autoTable(doc, {
    startY,
    margin: { left: margin, right: margin, bottom: 16, top: 12 },
    theme: "plain",
    showHead: "everyPage",
    head: [[...cols.map((col) => COLUMNA_LABEL[col]), ...clases.map((col) => col.label)]],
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
    columnStyles,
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

export function statementWorkbook(opts: {
  titulo: string;
  subtitle?: string;
  grupos: SaldosGrupo[];
  totales: SaldosTotales;
  fechaCorte: string;
  columnas?: SaldosColumna[];
  clasificacion?: ColumnaClasificacionVisible[];
}): WorkbookSheet {
  const cols = columnasVisibles(opts.columnas);
  const clases = opts.clasificacion ?? [];
  const columns = [
    { key: "cliente", header: "Cliente", kind: "text" as const, width: 28, total: "none" as const },
    ...cols.map((col) => ({
      key: col,
      header: COLUMNA_LABEL[col],
      kind: (COLUMNA_DINERO.has(col) ? "money" : "text") as "money" | "text",
      width: col === "uuid" || col === "forma" ? 36 : 18,
      total: "none" as const,
    })),
    ...clases.map((col) => ({
      key: `clase_${col.variableId}`,
      header: col.label,
      kind: "text" as const,
      width: 22,
      total: "none" as const,
    })),
  ];
  const rows: Record<string, string | number | null>[] = [];
  for (const grupo of opts.grupos) {
    for (const row of grupo.rows) {
      const pagos = muestraPagos(cols) ? (row.pagos_detalle ?? []) : [];
      const fuentes = pagos.length > 0 ? pagos : [null];
      for (const pago of fuentes) {
        const record: Record<string, string | number | null> = { cliente: grupo.nombre };
        for (const col of cols) {
          const texto = valorCombinado(row, pago, col, opts.fechaCorte);
          record[col] = valorExcel(col, texto, row, pago);
        }
        for (const col of clases) {
          record[`clase_${col.variableId}`] = row.clasificaciones?.[col.variableId] || null;
        }
        rows.push(record);
      }
    }
  }
  return {
    type: "table",
    name: "Saldos",
    title: opts.titulo,
    subtitle: opts.subtitle,
    totals: {
      label: "TOTALES",
      values: {
        cliente: "TOTALES",
        neto: cols.includes("neto") ? opts.totales.neto : null,
        pagos: cols.includes("pagos") ? opts.totales.pagos : null,
        saldo: cols.includes("saldo") ? opts.totales.saldo : null,
        saldoMn: cols.includes("saldoMn") ? opts.totales.saldo : null,
      },
    },
    columns,
    rows,
  };
}

function valorExcel(
  col: SaldosColumna,
  texto: string,
  factura: AccountStatementRow | null,
  pago: PagoDetalle | null,
): string | number | null {
  if (COLUMNA_DINERO.has(col)) {
    if (!factura) return null;
    if (col === "pagos") return pago ? pago.monto : factura.abonos;
    if (col === "neto") return factura.monto_original;
    return factura.saldo_pendiente;
  }
  return texto || null;
}
