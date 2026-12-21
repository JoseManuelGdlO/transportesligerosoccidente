import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  costosDeViajesCoinciden,
  cuadreFactura,
  siguienteFolioGastos,
  totalesCoinciden,
} from "./fuelInvoiceConciliation";

describe("cuadreFactura", () => {
  it("cuadra cuando la suma es el total", () => {
    const cuadre = cuadreFactura(1000, [400, 600]);
    assert.deepEqual(cuadre, { totalSeleccionado: 1000, restante: 0, puedeConciliar: true });
  });

  it("deja restante cuando faltan folios", () => {
    const cuadre = cuadreFactura(499582.69, [142057.93]);
    assert.equal(cuadre.totalSeleccionado, 142057.93);
    assert.equal(cuadre.restante, 357524.76);
    assert.equal(cuadre.puedeConciliar, false);
  });

  it("no concilia si la suma se pasa del total", () => {
    const cuadre = cuadreFactura(1000, [400, 700]);
    assert.equal(cuadre.restante, -100);
    assert.equal(cuadre.puedeConciliar, false);
  });

  it("no concilia una factura sin folios aunque el total sea 0", () => {
    assert.equal(cuadreFactura(0, []).puedeConciliar, false);
  });

  it("redondea cada importe antes de sumar", () => {
    const cuadre = cuadreFactura(10, [0.014, 0.014, 9.98]);
    assert.equal(cuadre.totalSeleccionado, 10);
    assert.equal(cuadre.puedeConciliar, true);
  });
});

describe("totalesCoinciden", () => {
  it("acepta subtotal más IVA igual al total", () => {
    assert.equal(totalesCoinciden(46081.9, 7230.99, 53312.89), true);
  });

  it("rechaza un total distinto", () => {
    assert.equal(totalesCoinciden(100, 16, 115), false);
  });
});

describe("costosDeViajesCoinciden", () => {
  it("acepta partes que suman el ticket", () => {
    assert.equal(costosDeViajesCoinciden(400, [250, 150]), true);
  });

  it("rechaza partes que no suman el ticket", () => {
    assert.equal(costosDeViajesCoinciden(400, [250, 100]), false);
  });
});

describe("siguienteFolioGastos", () => {
  it("empieza en A-1", () => {
    assert.equal(siguienteFolioGastos([]), "A-1");
  });

  it("sigue el mayor sufijo numérico", () => {
    assert.equal(siguienteFolioGastos(["A-8", "A-42216", "nota"]), "A-42217");
  });
});
