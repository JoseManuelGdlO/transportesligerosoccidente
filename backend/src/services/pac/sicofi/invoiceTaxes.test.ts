import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeTripInvoiceTaxes } from "./invoiceTaxes";

describe("computeTripInvoiceTaxes", () => {
  it("calcula IVA 16% y retención 4% por defecto", () => {
    const t = computeTripInvoiceTaxes(250);
    assert.equal(t.subtotal, 250);
    assert.equal(t.iva, 40);
    assert.equal(t.retencion, 10);
    assert.equal(t.total, 280);
    assert.equal(t.traslados.length, 1);
    assert.equal(t.retenciones.length, 1);
  });

  it("respeta tasas personalizadas", () => {
    const t = computeTripInvoiceTaxes(100, { ivaTasa: 0.08, retencionTasa: 0.02 });
    assert.equal(t.iva, 8);
    assert.equal(t.retencion, 2);
    assert.equal(t.total, 106);
  });

  it("exento sin impuestos", () => {
    const t = computeTripInvoiceTaxes(500, { exento: true });
    assert.equal(t.iva, 0);
    assert.equal(t.retencion, 0);
    assert.equal(t.total, 500);
    assert.equal(t.traslados.length, 0);
  });

  it("conserva 6 decimales en el IVA de la partida y redondea el total a centavos", () => {
    const t = computeTripInvoiceTaxes(4317.6);
    assert.equal(t.subtotal, 4317.6);
    assert.equal(t.iva, 690.816);
    assert.equal(t.retencion, 172.704);
    assert.equal(t.traslados[0].Importe, 690.816);
    assert.equal(t.retenciones[0].Importe, 172.704);
    // CFDI40119: 4317.60 + round2(690.816) − round2(172.704) = 4317.60 + 690.82 − 172.70
    assert.equal(t.total, 4835.72);
  });

  it("arma el total con impuestos ya redondeados a centavos (CFDI40119)", () => {
    const t = computeTripInvoiceTaxes(2844.38);
    assert.equal(t.subtotal, 2844.38);
    assert.equal(t.iva, 455.1008);
    assert.equal(t.retencion, 113.7752);
    assert.equal(t.traslados[0].Importe, 455.1008);
    assert.equal(t.retenciones[0].Importe, 113.7752);
    // 2844.38 + round2(455.1008) − round2(113.7752) = 2844.38 + 455.10 − 113.78
    assert.equal(t.total, 3185.7);
  });
});
