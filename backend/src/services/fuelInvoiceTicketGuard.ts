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
