import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mensajeFolioEnFactura } from "./fuelInvoiceTicketGuard";

describe("mensajeFolioEnFactura", () => {
  it("pide quitar el folio de un borrador", () => {
    assert.equal(
      mensajeFolioEnFactura({ folio: "501", folioProveedor: "R-100", estatus: "borrador" }),
      "El folio 501 está en la factura R-100. Quítalo de esa factura antes de continuar.",
    );
  });

  it("usa sin folio cuando el folio viene vacío en un borrador", () => {
    assert.equal(
      mensajeFolioEnFactura({ folio: null, folioProveedor: "R-100", estatus: "borrador" }),
      "El folio sin folio está en la factura R-100. Quítalo de esa factura antes de continuar.",
    );
    assert.equal(
      mensajeFolioEnFactura({ folio: "   ", folioProveedor: "R-100", estatus: "borrador" }),
      "El folio sin folio está en la factura R-100. Quítalo de esa factura antes de continuar.",
    );
  });

  it("bloquea una factura ya conciliada", () => {
    assert.equal(
      mensajeFolioEnFactura({ folio: null, folioProveedor: "R-100", estatus: "conciliada" }),
      "La factura R-100 ya está conciliada.",
    );
  });
});
