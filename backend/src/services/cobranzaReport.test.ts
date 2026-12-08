import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { AccountDocument, AccountDocumentPayment, CartaPorte, CfdiPago } from "../models";
import { listCobranzaReport } from "./cobranzaReport";

describe("listCobranzaReport", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("un renglón por abono, con uuid de la factura y folio solo si el complemento está timbrado", async () => {
    mock.method(AccountDocument, "findAll", async () => [
      {
        id: "doc-a",
        tipo: "cxc",
        client_id: "client-1",
        supplier_id: null,
        entidad_nombre: "ACEROS HH",
        folio: "FAC-1",
        fecha_emision: "2026-03-01",
        fecha_vencimiento: null,
        monto_original: "1000.00",
        estatus: "abierta",
        trip_id: "trip-1",
        carta_porte_id: "carta-1",
      },
      {
        id: "doc-b",
        tipo: "cxc",
        client_id: "client-2",
        supplier_id: null,
        entidad_nombre: "VIMIFOS",
        folio: "FAC-2",
        fecha_emision: "2026-01-15",
        fecha_vencimiento: "2000-01-01",
        monto_original: "500.00",
        estatus: "pagada",
        trip_id: null,
        carta_porte_id: null,
      },
    ] as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [
      {
        id: "pay-1",
        document_id: "doc-a",
        monto: "400.00",
        fecha: "2026-04-02",
        pago_externo: false,
        cfdi_pago_id: "pago-1",
      },
      {
        id: "pay-2",
        document_id: "doc-a",
        monto: "100.50",
        fecha: "2026-05-01",
        pago_externo: true,
        cfdi_pago_id: null,
      },
      {
        id: "pay-3",
        document_id: "doc-b",
        monto: "500.00",
        fecha: "2026-02-01",
        pago_externo: false,
        cfdi_pago_id: "pago-err",
      },
    ] as never);
    mock.method(CfdiPago, "findAll", async () => [
      {
        id: "pago-1",
        estatus: "timbrado",
        serie: "P",
        folio: "15",
        forma_pago_p: "03",
        uuid: "uuid-pago",
      },
      {
        id: "pago-err",
        estatus: "error",
        serie: "P",
        folio: "99",
        forma_pago_p: "01",
        uuid: null,
      },
    ] as never);
    mock.method(CartaPorte, "findAll", async () => [
      {
        id: "carta-1",
        trip_id: "trip-1",
        uuid: "uuid-factura",
        timbrado_at: new Date("2026-03-02T12:00:00Z"),
      },
    ] as never);

    const rows = await listCobranzaReport("t1", "cxc");

    assert.equal(rows.length, 3);
    const stamped = rows.find((row) => row.pago_id === "pay-1");
    assert.equal(stamped?.uuid_factura, "uuid-factura");
    assert.equal(stamped?.forma_pago, "03 - Transferencia electrónica de fondos");
    assert.equal(stamped?.folio_complemento, "P-15");
    assert.equal(stamped?.uuid_complemento, "uuid-pago");
    assert.equal(stamped?.estatus, "Al día");
    assert.equal(stamped?.estatus_factura, "abierta");
    assert.equal(stamped?.document_id, "doc-a");
    assert.equal(stamped?.entidad_id, "c:client-1");

    const externo = rows.find((row) => row.pago_id === "pay-2");
    assert.equal(externo?.monto, 100.5);
    assert.equal(externo?.folio_complemento, "Externo");
    assert.equal(externo?.forma_pago, "");
    assert.equal(externo?.uuid_complemento, "");

    const fallido = rows.find((row) => row.pago_id === "pay-3");
    assert.equal(fallido?.folio_complemento, "");
    assert.equal(fallido?.forma_pago, "");
    assert.equal(fallido?.uuid_factura, "");
    assert.equal(fallido?.estatus, "Pagada");
  });

  it("sin documentos no consulta abonos", async () => {
    mock.method(AccountDocument, "findAll", async () => [] as never);
    const payments = mock.method(AccountDocumentPayment, "findAll", async () => [] as never);
    const rows = await listCobranzaReport("t1", "cxc");
    assert.deepEqual(rows, []);
    assert.equal(payments.mock.calls.length, 0);
  });
});
