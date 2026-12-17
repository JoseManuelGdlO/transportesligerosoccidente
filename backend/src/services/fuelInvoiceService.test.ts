import assert from "node:assert/strict";
import { describe, it, mock, afterEach } from "node:test";
import { FuelSupplierInvoice, FuelSupplierInvoiceTicket, FuelTicket } from "../models";
import { conciliateFuelInvoice } from "./fuelInvoiceService";

describe("conciliateFuelInvoice", () => {
  afterEach(() => mock.restoreAll());

  it("rechaza cuando el verde no está en cero", async () => {
    mock.method(FuelSupplierInvoice, "findOne", async () => ({
      id: "inv-1",
      tenant_id: "t1",
      estatus: "borrador",
      supplier_id: "sup-1",
      folio_proveedor: "R-100",
      total: "1000.00",
      subtotal: "862.07",
      iva: "137.93",
      descripcion: "DIESEL",
    }));
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [{ fuel_ticket_id: "tk-1" }]);
    mock.method(FuelTicket, "findAll", async () => [
      {
        id: "tk-1",
        folio: "501",
        importe_total: "400.00",
        supplier_id: "sup-1",
        prorrateo_confirmado_at: new Date(),
      },
    ]);
    await assert.rejects(
      () => conciliateFuelInvoice("t1", "inv-1"),
      /El verde todavía tiene saldo/,
    );
  });
});
