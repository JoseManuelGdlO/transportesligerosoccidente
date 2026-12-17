import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import {
  FuelLoad,
  FuelProrationAssignment,
  FuelSupplierInvoice,
  FuelSupplierInvoiceTicket,
  Tenant,
} from "../models";
import { loadGastosPdfInput, renderGastosPdf } from "./fuelInvoiceGastosPdf";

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

  it("sigue siendo un PDF cuando la tabla pasa a otra página", async () => {
    const lineas = Array.from({ length: 80 }, (_, indice) => ({
      operador: "RAMON RIVERA TAVERA",
      unidad: "H45",
      folioViaje: `AH45-${indice}`,
      folioTicket: "925626",
      descripcion: "PREMIUM",
      litros: 31.297,
      importe: 929.52,
      km: indice === 0 ? 0 : 12.5,
    }));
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
      lineas,
    });
    assert.equal(buffer.subarray(0, 4).toString(), "%PDF");
    assert.ok(buffer.length > 1500);
  });
});

describe("loadGastosPdfInput", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("arma una línea por carga con costo_asignado y km_recorridos", async () => {
    mock.method(FuelSupplierInvoice, "findOne", async () => ({
      id: "inv-1",
      folio_gastos: "A-42216",
      folio_proveedor: "C-2300",
      descripcion: "PREMIUM",
      fecha_emision: "2026-12-08",
      fecha_vencimiento: "2027-01-07",
      subtotal: "9997",
      iva: "1554.6",
      total: "11551.6",
      proveedor_domicilio: "El Salto",
      Supplier: { razon_social: "GASOFIA", rfc: "GAS090608VB0" },
    }));
    mock.method(Tenant, "findByPk", async () => ({
      razon_social: "TRANSPORTES LIGEROS DE OCCIDENTE",
      rfc: "TNU150126V30",
      calle_fiscal: "Tlajomulco",
      colonia_fiscal: null,
      municipio_fiscal: null,
      estado_fiscal: null,
      cp_fiscal: null,
    }));
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [
      {
        id: "link-1",
        fuel_ticket_id: "tk1",
        createdAt: new Date("2026-12-01T00:00:00Z"),
      },
    ]);
    mock.method(FuelLoad, "findAll", async () => [
      {
        id: "c1",
        fuel_ticket_id: "tk1",
        trip_id: "v1",
        litros: "31.297",
        createdAt: new Date("2026-12-01T00:00:00Z"),
        FuelTicket: { folio: "925626" },
        Trip: {
          id: "v1",
          folio: "AH45-86",
          Driver: { nombre: "RAMON RIVERA TAVERA" },
          Truck: { numero_economico: "H45" },
        },
      },
      {
        id: "c2",
        fuel_ticket_id: "tk1",
        trip_id: "v2",
        litros: "10",
        createdAt: new Date("2026-12-01T01:00:00Z"),
        FuelTicket: { folio: "925626" },
        Trip: {
          id: "v2",
          folio: "AH45-87",
          Driver: { nombre: "LUIS PEREZ" },
          Truck: { numero_economico: "H46" },
        },
      },
    ]);
    mock.method(FuelProrationAssignment, "findAll", async () => [
      { trip_id: "v1", fuel_ticket_id: "tk1", costo_asignado: "929.52", km_recorridos: "0" },
      { trip_id: "v2", fuel_ticket_id: "tk1", costo_asignado: "400", km_recorridos: "15.25" },
    ]);

    const input = await loadGastosPdfInput("t1", "inv-1");

    assert.equal(input.lineas.length, 2);
    assert.equal(input.lineas[0]?.importe, 929.52);
    assert.equal(input.lineas[0]?.km, 0);
    assert.equal(input.lineas[0]?.operador, "RAMON RIVERA TAVERA");
    assert.equal(input.lineas[0]?.folioViaje, "AH45-86");
    assert.equal(input.lineas[1]?.importe, 400);
    assert.equal(input.lineas[1]?.km, 15.25);
    assert.equal(input.lineas[1]?.unidad, "H46");
    assert.equal(input.lineas[1]?.folioTicket, "925626");
  });

  it("responde 400 si la factura no tiene folio de gastos", async () => {
    mock.method(FuelSupplierInvoice, "findOne", async () => ({
      id: "inv-1",
      folio_gastos: null,
    }));
    mock.method(Tenant, "findByPk", async () => null);
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => []);
    mock.method(FuelLoad, "findAll", async () => []);
    mock.method(FuelProrationAssignment, "findAll", async () => []);

    await assert.rejects(
      () => loadGastosPdfInput("t1", "inv-1"),
      (err: Error & { status?: number }) => {
        assert.equal(err.message, "La factura todavía no está conciliada");
        assert.equal(err.status, 400);
        return true;
      },
    );
  });
});
