import { Op } from "sequelize";
import { AccountDocument, AccountDocumentPayment, CartaPorte, CfdiPago } from "../models";
import type { AccountDocumentEstatus, AccountDocumentTipo } from "../models/AccountDocument";
import { roundMoney } from "./calc";
import { computeAgingBucket, computeDisplayEstatus, type DisplayEstatus } from "./accountDocumentService";
import { formatCatalogCode } from "./cfdiPdf/satCatalogLabels";
import { num } from "../utils/numbers";

export interface CobranzaReportRow {
  pago_id: string;
  document_id: string;
  entidad_id: string;
  client_id: string | null;
  cliente: string;
  folio_factura: string;
  uuid_factura: string;
  fecha_emision: string;
  estatus_factura: AccountDocumentEstatus;
  estatus: DisplayEstatus;
  fecha_pago: string;
  monto: number;
  forma_pago: string;
  folio_complemento: string;
  uuid_complemento: string;
}

function day(value: unknown): string {
  if (!value) return "";
  return String(value).slice(0, 10);
}

function entidadId(doc: {
  tipo: AccountDocumentTipo;
  client_id: string | null;
  supplier_id: string | null;
  entidad_nombre: string;
}): string {
  if (doc.tipo === "cxc" && doc.client_id) return `c:${doc.client_id}`;
  if (doc.tipo === "cxp" && doc.supplier_id) return `s:${doc.supplier_id}`;
  return `n:${doc.entidad_nombre.trim().toLowerCase()}`;
}

function folioComplemento(serie: string | null | undefined, folio: string | null | undefined): string {
  const left = serie?.trim() ?? "";
  const right = folio?.trim() ?? "";
  if (left && right) return `${left}-${right}`;
  return right || left;
}

/** Cada abono es un renglón. El complemento solo aporta forma, folio y UUID si ya está timbrado. */
export async function listCobranzaReport(
  tenantId: string,
  tipo: AccountDocumentTipo,
): Promise<CobranzaReportRow[]> {
  const docs = await AccountDocument.findAll({
    where: { tenant_id: tenantId, tipo },
    attributes: [
      "id",
      "tipo",
      "client_id",
      "supplier_id",
      "entidad_nombre",
      "folio",
      "fecha_emision",
      "fecha_vencimiento",
      "monto_original",
      "estatus",
      "trip_id",
      "carta_porte_id",
    ],
  });
  if (!docs.length) return [];

  const docIds = docs.map((doc) => doc.id);
  const payments = await AccountDocumentPayment.findAll({
    where: { tenant_id: tenantId, document_id: { [Op.in]: docIds } },
    attributes: ["id", "document_id", "monto", "fecha", "pago_externo", "cfdi_pago_id"],
  });
  if (!payments.length) return [];

  const paidByDoc = new Map<string, number>();
  for (const payment of payments) {
    paidByDoc.set(payment.document_id, (paidByDoc.get(payment.document_id) ?? 0) + num(payment.monto));
  }

  const cfdiIds = [...new Set(payments.flatMap((payment) => (payment.cfdi_pago_id ? [payment.cfdi_pago_id] : [])))];
  const cartaIds = [...new Set(docs.flatMap((doc) => (doc.carta_porte_id ? [doc.carta_porte_id] : [])))];
  const tripIds = [...new Set(docs.flatMap((doc) => (doc.trip_id ? [doc.trip_id] : [])))];

  const [pagos, cartas] = await Promise.all([
    cfdiIds.length
      ? CfdiPago.findAll({
          where: { tenant_id: tenantId, id: { [Op.in]: cfdiIds } },
          attributes: ["id", "estatus", "serie", "folio", "forma_pago_p", "uuid"],
        })
      : [],
    cartaIds.length || tripIds.length
      ? CartaPorte.findAll({
          where: {
            tenant_id: tenantId,
            estatus: "timbrada",
            tipo_comprobante: "ingreso",
            [Op.or]: [
              ...(cartaIds.length ? [{ id: { [Op.in]: cartaIds } }] : []),
              ...(tripIds.length ? [{ trip_id: { [Op.in]: tripIds } }] : []),
            ],
          },
          attributes: ["id", "trip_id", "uuid", "timbrado_at"],
        })
      : [],
  ]);

  const timbrados = new Map(
    pagos.filter((pago) => pago.estatus === "timbrado").map((pago) => [pago.id, pago] as const),
  );
  const cartaById = new Map(cartas.map((carta) => [carta.id, carta] as const));
  const cartasByTrip = new Map<string, typeof cartas>();
  for (const carta of cartas) {
    const list = cartasByTrip.get(carta.trip_id) ?? [];
    list.push(carta);
    cartasByTrip.set(carta.trip_id, list);
  }

  const docById = new Map(docs.map((doc) => [doc.id, doc] as const));
  const rows: CobranzaReportRow[] = [];
  for (const payment of payments) {
    const doc = docById.get(payment.document_id);
    if (!doc) continue;
    const saldo = roundMoney(Math.max(0, num(doc.monto_original) - (paidByDoc.get(doc.id) ?? 0)));
    const bucket = computeAgingBucket(
      {
        estatus: doc.estatus,
        fecha_vencimiento: doc.fecha_vencimiento ? day(doc.fecha_vencimiento) : null,
      },
      saldo,
    );
    const complemento = payment.cfdi_pago_id ? timbrados.get(payment.cfdi_pago_id) : undefined;
    const forma = complemento ? formatCatalogCode(complemento.forma_pago_p, "formaPago") : "";
    rows.push({
      pago_id: payment.id,
      document_id: payment.document_id,
      entidad_id: entidadId(doc),
      client_id: doc.client_id ?? null,
      cliente: doc.entidad_nombre.trim() || "Sin nombre",
      folio_factura: doc.folio,
      uuid_factura: uuidFactura(doc, cartaById, cartasByTrip),
      fecha_emision: day(doc.fecha_emision),
      estatus_factura: doc.estatus,
      estatus: computeDisplayEstatus(doc.estatus, bucket),
      fecha_pago: day(payment.fecha),
      monto: roundMoney(num(payment.monto)),
      forma_pago: forma === "—" ? "" : forma,
      folio_complemento: complemento
        ? folioComplemento(complemento.serie, String(complemento.folio))
        : payment.pago_externo
          ? "Externo"
          : "",
      uuid_complemento: complemento?.uuid?.trim() ?? "",
    });
  }

  return rows.sort((a, b) => {
    const cliente = a.cliente.localeCompare(b.cliente, "es", { sensitivity: "base" });
    if (cliente !== 0) return cliente;
    const fecha = a.fecha_pago.localeCompare(b.fecha_pago);
    if (fecha !== 0) return fecha;
    return a.folio_factura.localeCompare(b.folio_factura, "es", { numeric: true, sensitivity: "base" });
  });
}

function uuidFactura(
  doc: { carta_porte_id: string | null; trip_id: string | null },
  cartaById: Map<string, CartaPorte>,
  cartasByTrip: Map<string, CartaPorte[]>,
): string {
  const directa = doc.carta_porte_id ? cartaById.get(doc.carta_porte_id) : undefined;
  if (directa?.uuid?.trim()) return directa.uuid.trim();
  const delViaje = (doc.trip_id ? cartasByTrip.get(doc.trip_id) ?? [] : [])
    .filter((carta) => carta.uuid?.trim())
    .sort((a, b) => {
      const left = a.timbrado_at ? new Date(a.timbrado_at).getTime() : 0;
      const right = b.timbrado_at ? new Date(b.timbrado_at).getTime() : 0;
      return right - left;
    });
  return delViaje[0]?.uuid?.trim() ?? "";
}
