import type { Transaction } from "sequelize";
import { FuelSupplierInvoice, FuelSupplierInvoiceTicket } from "../models";

export type LigaFacturaTicket = {
  folio: string | null;
  folioProveedor: string;
  estatus: "borrador" | "conciliada";
};

export function mensajeFolioEnFactura(liga: LigaFacturaTicket): string {
  if (liga.estatus === "conciliada") {
    return `La factura ${liga.folioProveedor} ya está conciliada.`;
  }
  const folio = liga.folio?.trim() || "sin folio";
  return `El folio ${folio} está en la factura ${liga.folioProveedor}. Quítalo de esa factura antes de continuar.`;
}

export function assertLinkAllowsMutation(liga: LigaFacturaTicket | null): void {
  if (!liga) return;
  const err = Object.assign(new Error(mensajeFolioEnFactura(liga)), { status: 400 });
  throw err;
}

export async function assertTicketNotLinkedToInvoice(
  tenantId: string,
  ticketId: string,
  folio: string | null,
  transaction?: Transaction,
): Promise<void> {
  const link = await FuelSupplierInvoiceTicket.findOne({
    where: { tenant_id: tenantId, fuel_ticket_id: ticketId },
    include: [{ model: FuelSupplierInvoice, attributes: ["folio_proveedor", "estatus"] }],
    transaction,
  });
  const invoice = link?.FuelSupplierInvoice;
  assertLinkAllowsMutation(
    invoice
      ? {
          folio,
          folioProveedor: invoice.folio_proveedor,
          estatus: invoice.estatus,
        }
      : null,
  );
}
