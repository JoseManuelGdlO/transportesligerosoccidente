import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inferFolioPrefix, nextSequenceFolio } from "./folioSeries";

describe("nextSequenceFolio", () => {
  it("toma el mayor N de ese prefijo aunque el folio ya no esté en el camión", () => {
    const folio = nextSequenceFolio("TLO04", ["TLO04-77", "TLO04-78", "TLO09-3"]);
    assert.equal(folio, "TLO04-79");
  });

  it("ignora folios que solo comparten el inicio del prefijo", () => {
    const folio = nextSequenceFolio("TLO04", ["TLO04-2", "TLO040-9", "TLO04-78-extra"]);
    assert.equal(folio, "TLO04-3");
  });

  it("empieza en 1 cuando no hay folios de ese prefijo", () => {
    assert.equal(nextSequenceFolio("TLO09", ["TLO04-78"]), "TLO09-1");
  });
});

describe("inferFolioPrefix", () => {
  it("conserva la serie histórica si el número económico fue renombrado", () => {
    const folios = ["TLO04-76", "TLO04-77", "TLO09-1"];
    assert.equal(inferFolioPrefix("TLO09", folios), "TLO04");
  });

  it("usa el número económico cuando esa serie es la mayoritaria", () => {
    const folios = ["TLO09-4", "TLO09-5", "TLO04-78"];
    assert.equal(inferFolioPrefix("TLO09", folios), "TLO09");
  });

  it("usa el número económico si el camión aún no tiene viajes", () => {
    assert.equal(inferFolioPrefix(" TLO04 ", []), "TLO04");
  });
});
