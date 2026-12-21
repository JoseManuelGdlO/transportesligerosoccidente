import PDFDocument from "pdfkit";
import { Op } from "sequelize";
import {
  Driver,
  FuelLoad,
  FuelProrationAssignment,
  FuelSupplierInvoice,
  FuelSupplierInvoiceTicket,
  FuelTicket,
  Supplier,
  Tenant,
  Trip,
  Truck,
} from "../models";
import { roundMoney, roundMoney6 } from "./calc";

export type LineaGastoPdf = {
  operador: string;
  unidad: string;
  folioViaje: string;
  folioTicket: string;
  descripcion: string;
  litros: number;
  importe: number;
  km: number;
};

export type GastosPdfInput = {
  empresa: string;
  empresaRfc: string;
  empresaDomicilio: string;
  proveedor: string;
  proveedorRfc: string;
  proveedorDomicilio: string;
  folioProveedor: string;
  folioGastos: string;
  fechaEmision: string;
  fechaVencimiento: string;
  subtotal: number;
  iva: number;
  total: number;
  lineas: LineaGastoPdf[];
};

type CargaConViaje = FuelLoad & {
  Trip?: Trip | null;
  FuelTicket?: FuelTicket | null;
};

function httpError(message: string, status: number): Error {
  return Object.assign(new Error(message), { status });
}

function folioVisible(folio: string | null | undefined): string {
  const limpio = folio?.trim();
  return limpio ? limpio : "sin folio";
}

function dinero(valor: number): string {
  const redondo = roundMoney(valor);
  const signo = redondo < 0 ? "-" : "";
  const [entero, decimales] = Math.abs(redondo).toFixed(2).split(".");
  const miles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${signo}${miles}.${decimales ?? "00"}`;
}

function dineroFactura(valor: number): string {
  const redondo = roundMoney6(valor);
  const signo = redondo < 0 ? "-" : "";
  const fijo = Math.abs(redondo).toFixed(6).replace(/0+$/, "");
  const [entero, decimales = ""] = fijo.split(".");
  const miles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const visibles = decimales.padEnd(2, "0");
  return `${signo}${miles}.${visibles}`;
}

function litrosTexto(valor: number): string {
  if (!Number.isFinite(valor)) return "";
  return valor.toFixed(3);
}

function kmTexto(valor: number): string {
  if (!Number.isFinite(valor)) return "";
  const redondo = Math.round(valor * 100) / 100;
  return Number.isInteger(redondo) ? String(redondo) : redondo.toFixed(2);
}

const TABLA_FONT = 8;

type ColumnaGasto = {
  titulo: string;
  ancho: number;
  align: "left" | "right";
  texto: (linea: LineaGastoPdf) => string;
};

function columnasGasto(anchoUtil: number): ColumnaGasto[] {
  const defs: Array<{
    titulo: string;
    peso: number;
    align: "left" | "right";
    texto: (linea: LineaGastoPdf) => string;
  }> = [
    { titulo: "Operador", peso: 124, align: "left", texto: (linea) => linea.operador },
    { titulo: "Unidad", peso: 48, align: "left", texto: (linea) => linea.unidad },
    { titulo: "Folio viaje", peso: 72, align: "left", texto: (linea) => linea.folioViaje },
    { titulo: "Folio", peso: 60, align: "left", texto: (linea) => linea.folioTicket },
    { titulo: "Descripción", peso: 72, align: "left", texto: (linea) => linea.descripcion },
    { titulo: "Litros", peso: 50, align: "right", texto: (linea) => litrosTexto(linea.litros) },
    { titulo: "Importe", peso: 62, align: "right", texto: (linea) => dinero(linea.importe) },
    { titulo: "Km", peso: 44, align: "right", texto: (linea) => kmTexto(linea.km) },
  ];
  const suma = defs.reduce((total, col) => total + col.peso, 0);
  return defs.map((col) => ({
    titulo: col.titulo,
    align: col.align,
    texto: col.texto,
    ancho: (col.peso / suma) * anchoUtil,
  }));
}

function anchoUtil(doc: PDFKit.PDFDocument): number {
  return doc.page.width - doc.page.margins.left - doc.page.margins.right;
}

function limiteY(doc: PDFKit.PDFDocument): number {
  return doc.page.height - doc.page.margins.bottom;
}

function altoDeCeldas(
  doc: PDFKit.PDFDocument,
  font: string,
  columnas: ColumnaGasto[],
  textos: string[],
): number {
  doc.font(font).fontSize(TABLA_FONT);
  const altos = textos.map((texto, indice) =>
    doc.heightOfString(texto.trim() ? texto : " ", { width: columnas[indice]?.ancho ?? 40 }),
  );
  return Math.max(...altos, TABLA_FONT + 2);
}

function dibujarCeldas(
  doc: PDFKit.PDFDocument,
  y: number,
  columnas: ColumnaGasto[],
  textos: string[],
  alto: number,
  negrita: boolean,
): void {
  doc.font(negrita ? "Helvetica-Bold" : "Helvetica").fontSize(TABLA_FONT);
  let x = doc.page.margins.left;
  for (let i = 0; i < columnas.length; i++) {
    const col = columnas[i];
    if (!col) continue;
    doc.text(textos[i] ?? "", x, y, {
      width: col.ancho,
      height: alto,
      align: col.align,
    });
    x += col.ancho;
  }
}

function dibujarEncabezado(doc: PDFKit.PDFDocument, y: number, columnas: ColumnaGasto[]): number {
  const textos = columnas.map((col) => col.titulo);
  const alto = altoDeCeldas(doc, "Helvetica-Bold", columnas, textos);
  dibujarCeldas(doc, y, columnas, textos, alto, true);
  const linea = y + alto + 2;
  doc
    .save()
    .lineWidth(0.4)
    .moveTo(doc.page.margins.left, linea)
    .lineTo(doc.page.width - doc.page.margins.right, linea)
    .stroke()
    .restore();
  return linea + 4;
}

function textoFecha(valor: unknown): string {
  if (valor == null || valor === "") return "";
  if (valor instanceof Date) {
    const anio = valor.getFullYear();
    const mes = String(valor.getMonth() + 1).padStart(2, "0");
    const dia = String(valor.getDate()).padStart(2, "0");
    return `${anio}-${mes}-${dia}`;
  }
  const texto = String(valor);
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(texto);
  return iso ? iso[1] : texto;
}

function domicilioFiscal(tenant: Tenant | null): string {
  if (!tenant) return "";
  return [tenant.calle_fiscal, tenant.colonia_fiscal, tenant.municipio_fiscal, tenant.estado_fiscal, tenant.cp_fiscal]
    .map((parte) => (parte ?? "").trim())
    .filter((parte) => parte.length > 0)
    .join(", ");
}

function porCreacion(a: { id: string; createdAt: Date }, b: { id: string; createdAt: Date }): number {
  const tiempo = a.createdAt.getTime() - b.createdAt.getTime();
  if (tiempo !== 0) return tiempo;
  return a.id.localeCompare(b.id);
}

export function renderGastosPdf(input: GastosPdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margin: 40 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    try {
      doc.fontSize(16).text("Factura Ticket Gastos");
      doc.moveDown(0.4);
      doc.fontSize(10);
      doc.text(`Folio: ${input.folioGastos}`);
      doc.text(input.empresa);
      doc.text(`RFC: ${input.empresaRfc}`);
      doc.text(`Domicilio: ${input.empresaDomicilio}`);
      doc.moveDown(0.4);
      doc.text(`Proveedor: ${input.proveedor}`);
      doc.text(`RFC: ${input.proveedorRfc}`);
      doc.text(`Domicilio: ${input.proveedorDomicilio}`);
      doc.text(`Factura: ${input.folioProveedor}`);
      doc.text(`Fecha de emisión: ${input.fechaEmision}`);
      doc.text(`Fecha de vencimiento: ${input.fechaVencimiento}`);
      doc.moveDown(0.6);
      const columnas = columnasGasto(anchoUtil(doc));
      let y = dibujarEncabezado(doc, doc.y, columnas);
      for (const linea of input.lineas) {
        const textos = columnas.map((col) => col.texto(linea));
        const alto = altoDeCeldas(doc, "Helvetica", columnas, textos);
        if (y + alto > limiteY(doc)) {
          doc.addPage();
          y = dibujarEncabezado(doc, doc.page.margins.top, columnas);
        }
        dibujarCeldas(doc, y, columnas, textos, alto, false);
        y += alto + 3;
      }
      doc.x = doc.page.margins.left;
      doc.y = y;
      doc.font("Helvetica").fontSize(10);
      doc.moveDown(0.6);
      doc.text(`Subtotal: ${dineroFactura(input.subtotal)}`);
      doc.text(`IVA: ${dineroFactura(input.iva)}`);
      doc.text(`Total: ${dineroFactura(input.total)}`);
      doc.end();
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export async function loadGastosPdfInput(tenantId: string, invoiceId: string): Promise<GastosPdfInput> {
  const invoice = await FuelSupplierInvoice.findOne({
    where: { id: invoiceId, tenant_id: tenantId },
    include: [{ model: Supplier, attributes: ["razon_social", "rfc"] }],
  });
  if (!invoice) throw httpError("Factura no encontrada", 404);
  if (!invoice.folio_gastos) throw httpError("La factura todavía no está conciliada", 400);

  const [tenant, links] = await Promise.all([
    Tenant.findByPk(tenantId, {
      attributes: ["razon_social", "rfc", "calle_fiscal", "colonia_fiscal", "municipio_fiscal", "estado_fiscal", "cp_fiscal"],
    }),
    FuelSupplierInvoiceTicket.findAll({
      where: { tenant_id: tenantId, invoice_id: invoice.id },
    }),
  ]);

  const ticketIds = [...links].sort(porCreacion).map((link) => link.fuel_ticket_id);
  const lineas = ticketIds.length ? await lineasDeCargas(tenantId, ticketIds, invoice.descripcion) : [];

  return {
    empresa: tenant?.razon_social?.trim() ?? "",
    empresaRfc: tenant?.rfc?.trim() ?? "",
    empresaDomicilio: domicilioFiscal(tenant),
    proveedor: invoice.Supplier?.razon_social?.trim() ?? "",
    proveedorRfc: invoice.Supplier?.rfc?.trim() ?? "",
    proveedorDomicilio: invoice.proveedor_domicilio?.trim() ?? "",
    folioProveedor: invoice.folio_proveedor,
    folioGastos: invoice.folio_gastos,
    fechaEmision: textoFecha(invoice.fecha_emision),
    fechaVencimiento: textoFecha(invoice.fecha_vencimiento),
    subtotal: roundMoney6(Number(invoice.subtotal)),
    iva: roundMoney6(Number(invoice.iva)),
    total: roundMoney6(Number(invoice.total)),
    lineas,
  };
}

async function lineasDeCargas(tenantId: string, ticketIds: string[], descripcion: string): Promise<LineaGastoPdf[]> {
  const [cargas, asignaciones] = await Promise.all([
    FuelLoad.findAll({
      where: { tenant_id: tenantId, fuel_ticket_id: { [Op.in]: ticketIds } },
      include: [
        { model: FuelTicket, as: "FuelTicket", attributes: ["folio"] },
        {
          model: Trip,
          attributes: ["id", "folio", "driver_id"],
          include: [
            { model: Driver, attributes: ["nombre"] },
            { model: Truck, attributes: ["numero_economico"] },
          ],
        },
      ],
    }),
    FuelProrationAssignment.findAll({
      where: { tenant_id: tenantId, fuel_ticket_id: { [Op.in]: ticketIds } },
      attributes: ["trip_id", "fuel_ticket_id", "costo_asignado", "km_recorridos"],
    }),
  ]);

  const costoPorViaje = new Map<string, FuelProrationAssignment>();
  for (const fila of asignaciones) {
    costoPorViaje.set(`${fila.trip_id}:${fila.fuel_ticket_id}`, fila);
  }

  const porTicket = new Map<string, CargaConViaje[]>();
  for (const carga of [...(cargas as CargaConViaje[])].sort(porCreacion)) {
    if (!carga.fuel_ticket_id || !(Number(carga.litros) > 0)) continue;
    const grupo = porTicket.get(carga.fuel_ticket_id) ?? [];
    grupo.push(carga);
    porTicket.set(carga.fuel_ticket_id, grupo);
  }

  const lineas: LineaGastoPdf[] = [];
  for (const ticketId of ticketIds) {
    for (const carga of porTicket.get(ticketId) ?? []) {
      const viaje = carga.Trip;
      const asignacion = costoPorViaje.get(`${carga.trip_id}:${ticketId}`);
      if (!asignacion) {
        throw httpError(
          `El folio ${folioVisible(carga.FuelTicket?.folio)} no tiene asignación para una de sus cargas.`,
          400,
        );
      }
      lineas.push({
        operador: viaje?.Driver?.nombre ?? "",
        unidad: viaje?.Truck?.numero_economico ?? "",
        folioViaje: viaje?.folio ?? "",
        folioTicket: carga.FuelTicket?.folio ?? "",
        descripcion,
        litros: Number(carga.litros),
        importe: roundMoney(Number(asignacion.costo_asignado)),
        km: Number(asignacion.km_recorridos ?? 0),
      });
    }
  }
  return lineas;
}
