import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { eachDay, inclusiveDaySpan, mxDay, mxEnd, mxStart } from "./mxDay";

describe("días de México", () => {
  it("no cambia de día a las 23:30 hora del centro", () => {
    assert.equal(mxDay("2026-03-02T05:30:00.000Z"), "2026-03-01");
    assert.equal(mxDay(mxStart("2026-03-02")), "2026-03-02");
    assert.equal(mxDay(mxEnd("2026-03-02")), "2026-03-02");
    assert.equal(mxEnd("2026-03-02").toISOString().includes(".999"), false);
  });

  it("enumera la semana inclusiva", () => {
    assert.deepEqual(eachDay("2026-03-02", "2026-03-08"), [
      "2026-03-02",
      "2026-03-03",
      "2026-03-04",
      "2026-03-05",
      "2026-03-06",
      "2026-03-07",
      "2026-03-08",
    ]);
    assert.equal(inclusiveDaySpan("2026-03-02", "2026-03-08"), 7);
    assert.equal(inclusiveDaySpan("2026-03-02", "2026-04-02"), 32);
  });
});
