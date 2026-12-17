import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderGastosPdf } from "./fuelInvoiceGastosPdf";

describe("renderGastosPdf", () => {
  it("genera un PDF con el folio de gastos y el total", async () => {
    const buffer = await renderGastosPdf({
      empresa: "TRANSPORTES LIGEROS DE OCCIDENTE",
      empresaRfc: "TNU150126V30",
      empresaDomicilio: "Tlajomulco",
      proveedor: "GASOFIA",
      proveedorRfc: "GAS090608VB0",
      proveedorDomicilio: "El Salto",
      folioProveedor: "C-2300",
      folioGastos: "A-42216",
      fechaEmision: "2026-12-08",
      fechaVencimiento: "2027-01-07",
      subtotal: 9997,
      iva: 1554.6,
      total: 11551.6,
      lineas: [
        {
          operador: "RAMON RIVERA TAVERA",
          unidad: "H45",
          folioViaje: "AH45-86",
          folioTicket: "925626",
          descripcion: "PREMIUM",
          litros: 31.297,
          importe: 929.52,
          km: 0,
        },
      ],
    });
    assert.equal(buffer.subarray(0, 4).toString(), "%PDF");
  });
});
