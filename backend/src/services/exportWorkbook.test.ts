import assert from "node:assert/strict";
import { describe, it } from "node:test";
import ExcelJS from "exceljs";
import { buildWorkbookBuffer, parseWorkbookExportBody } from "./exportWorkbook";

const saldosSheet = {
  type: "table" as const,
  name: "Saldos",
  title: "Saldos de Clientes",
  subtitle: "Fecha de corte: 22/12/2026",
  columns: [
    { key: "cliente", header: "Cliente", kind: "text" as const, total: "none" as const },
    { key: "saldo", header: "Saldo", kind: "money" as const },
  ],
  rows: [
    { cliente: "ACEROS HH", saldo: 1500.5 },
    { cliente: "FORMOSA", saldo: -20 },
  ],
  totals: { label: "TOTALES", values: { cliente: "TOTALES", saldo: 1480.5 } },
};

describe("buildWorkbookBuffer", () => {
  it("arma un xlsx con título, moneda y totales", async () => {
    const buffer = await buildWorkbookBuffer([saldosSheet]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    const ws = wb.getWorksheet("Saldos");
    assert.ok(ws);
    assert.equal(ws.getCell("A1").value, "Saldos de Clientes");
    assert.equal(ws.getCell("A2").value, "Fecha de corte: 22/12/2026");
    assert.equal(ws.getCell("A3").value, "Cliente");
    assert.equal(ws.getCell("B4").value, 1500.5);
    assert.equal(ws.getCell("B4").numFmt, '"$"#,##0.00;[Red]-"$"#,##0.00;"-"');
    assert.equal(ws.getCell("A6").value, "TOTALES");
    assert.equal(ws.getCell("B6").value, 1480.5);
  });

  it("rechaza un libro sin hojas", async () => {
    await assert.rejects(() => buildWorkbookBuffer([]), /No hay hojas para exportar/);
  });
});

describe("parseWorkbookExportBody", () => {
  it("acepta el Excel del estado de saldos", () => {
    const parsed = parseWorkbookExportBody({
      filename: "saldos-clientes-2026-12-22.xlsx",
      sheets: [saldosSheet],
    });
    assert.equal(parsed.filename, "saldos-clientes-2026-12-22.xlsx");
    assert.equal(parsed.sheets.length, 1);
  });

  it("agrega la extensión xlsx si falta", () => {
    const parsed = parseWorkbookExportBody({
      filename: "saldos-clientes-2026-12-22",
      sheets: [saldosSheet],
    });
    assert.equal(parsed.filename, "saldos-clientes-2026-12-22.xlsx");
  });

  it("rechaza un cuerpo sin hojas", () => {
    assert.throws(
      () => parseWorkbookExportBody({ filename: "saldos.xlsx", sheets: [] }),
      /Revisa el archivo y las hojas del Excel/,
    );
  });
});
