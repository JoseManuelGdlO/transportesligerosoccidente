import { describe, expect, it } from "vitest";
import {
  clasesCambiaron,
  clasesParaFila,
  seleccionCompartidaVisible,
  seleccionComun,
} from "./clasificacionCobro";

describe("seleccionComun", () => {
  it("se queda con el valor que todas las facturas comparten", () => {
    expect(
      seleccionComun([
        { banco: "bbva", prueba: "si" },
        { banco: "bbva", prueba: "no" },
      ]),
    ).toEqual({ banco: "bbva" });
  });

  it("no propone un valor vacío", () => {
    expect(seleccionComun([{ banco: "" }, { banco: "" }])).toEqual({});
  });
});

describe("clasesParaFila", () => {
  const propias = { banco: "bbva", prueba: "si" };

  it("en modo todas solo pisa las variables que el usuario tocó", () => {
    expect(
      clasesParaFila({
        modo: "todas",
        comunes: { banco: "banorte", prueba: "" },
        tocadas: ["banco"],
        propias,
      }),
    ).toEqual({ banco: "banorte", prueba: "si" });
  });

  it("un Sin valor tocado quita esa variable y deja las demás", () => {
    expect(
      clasesParaFila({
        modo: "todas",
        comunes: { banco: "" },
        tocadas: ["banco"],
        propias,
      }),
    ).toEqual({ prueba: "si" });
  });

  it("en modo cada usa la selección de esa factura", () => {
    expect(
      clasesParaFila({
        modo: "cada",
        comunes: { banco: "banorte" },
        tocadas: ["banco"],
        propias: { banco: "santander" },
      }),
    ).toEqual({ banco: "santander" });
  });
});

describe("seleccionCompartidaVisible", () => {
  it("muestra la coincidencia hasta que el usuario elige otra", () => {
    const filas = [{ banco: "bbva", prueba: "si" }, { banco: "bbva", prueba: "no" }];
    expect(seleccionCompartidaVisible(filas, {}, [])).toEqual({ banco: "bbva" });
    expect(seleccionCompartidaVisible(filas, { banco: "banorte" }, ["banco"])).toEqual({
      banco: "banorte",
    });
  });
});

describe("clasesCambiaron", () => {
  it("ignora el orden y trata la ausencia como vacío", () => {
    expect(clasesCambiaron({ banco: "bbva" }, { banco: "bbva" })).toBe(false);
    expect(clasesCambiaron({ banco: "bbva" }, {})).toBe(true);
    expect(clasesCambiaron({}, { banco: "" })).toBe(false);
  });
});
