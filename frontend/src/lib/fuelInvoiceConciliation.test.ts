import { describe, expect, it } from "vitest";
import {
  costosDeViajesCoinciden,
  cuadreFactura,
  siguienteFolioGastos,
  totalesCoinciden,
} from "./fuelInvoiceConciliation";

describe("cuadreFactura", () => {
  it("cuadra cuando la suma es el total", () => {
    expect(cuadreFactura(1000, [400, 600])).toEqual({
      totalSeleccionado: 1000,
      restante: 0,
      puedeConciliar: true,
    });
  });

  it("deja restante cuando faltan folios", () => {
    const cuadre = cuadreFactura(499582.69, [142057.93]);
    expect(cuadre.totalSeleccionado).toBe(142057.93);
    expect(cuadre.restante).toBe(357524.76);
    expect(cuadre.puedeConciliar).toBe(false);
  });

  it("no concilia si la suma se pasa del total", () => {
    expect(cuadreFactura(1000, [400, 700]).restante).toBe(-100);
    expect(cuadreFactura(1000, [400, 700]).puedeConciliar).toBe(false);
  });

  it("no concilia una factura sin folios", () => {
    expect(cuadreFactura(0, []).puedeConciliar).toBe(false);
  });
});

describe("totales y folios", () => {
  it("exige subtotal más IVA igual al total", () => {
    expect(totalesCoinciden(46081.9, 7230.99, 53312.89)).toBe(true);
    expect(totalesCoinciden(182595.85, 29215.336, 211811.186)).toBe(true);
    expect(totalesCoinciden(100, 16, 115)).toBe(false);
  });

  it("exige que los viajes sumen el ticket y numera A-n", () => {
    expect(costosDeViajesCoinciden(400, [250, 150])).toBe(true);
    expect(costosDeViajesCoinciden(400, [250, 100])).toBe(false);
    expect(siguienteFolioGastos(["A-8", "A-42216"])).toBe("A-42217");
  });
});
