import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { UniqueConstraintError } from "sequelize";
import {
  AccountDocument,
  AccountDocumentPayment,
  FuelProrationAssignment,
  FuelSupplierInvoice,
  FuelSupplierInvoiceTicket,
  FuelTicket,
  Supplier,
  sequelize,
} from "../models";
import {
  conciliateFuelInvoice,
  createFuelInvoice,
  fuelInvoiceAccounts,
  getFuelInvoice,
  setFuelInvoiceTickets,
  updateFuelInvoice,
  type FuelInvoiceDraftInput,
} from "./fuelInvoiceService";

const tx = { LOCK: { UPDATE: "UPDATE" } };

afterEach(() => mock.restoreAll());

function borrador(over: Partial<FuelInvoiceDraftInput> = {}): FuelInvoiceDraftInput {
  return {
    supplier_id: "sup-1",
    folio_proveedor: "R-100",
    descripcion: "DIESEL",
    fecha_emision: "2026-06-01",
    fecha_vencimiento: null,
    subtotal: 862.07,
    iva: 137.93,
    total: 1000,
    proveedor_domicilio: null,
    ...over,
  };
}

function factura(over: Record<string, unknown> = {}) {
  const row: Record<string, unknown> = {
    id: "inv-1",
    tenant_id: "t1",
    estatus: "borrador",
    supplier_id: "sup-1",
    folio_proveedor: "R-100",
    descripcion: "DIESEL",
    fecha_emision: "2026-06-01",
    fecha_vencimiento: null,
    subtotal: "862.07",
    iva: "137.93",
    total: "1000.00",
    proveedor_domicilio: null,
    folio_gastos: null,
    account_document_id: null,
    Supplier: { razon_social: "PEMEX" },
    ...over,
  };
  row.update = mock.fn(async (data: Record<string, unknown>) => {
    Object.assign(row, data);
  });
  return row;
}

function ticketDe(over: Record<string, unknown> = {}) {
  return {
    id: "tk-1",
    folio: "501",
    fecha: "2026-06-01",
    importe_total: "1000.00",
    supplier_id: "sup-1",
    prorrateo_confirmado_at: new Date(),
    Truck: { numero_economico: "12" },
    Supplier: { razon_social: "PEMEX" },
    fuelLoads: [{ litros: "40" }],
    ...over,
  };
}

function mockTx() {
  return mock.method(sequelize, "transaction", async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx));
}

function spyCuenta() {
  return mock.method(
    fuelInvoiceAccounts,
    "createDocument",
    (async () => ({ id: "acc-1" })) as unknown as typeof fuelInvoiceAccounts.createDocument,
  );
}

async function exigeMensaje(run: () => Promise<unknown>, message: string): Promise<void> {
  await assert.rejects(run, (err: unknown) => {
    assert.ok(err instanceof Error);
    assert.equal(err.message, message);
    return true;
  });
}

function dondeEstatus(query: unknown): unknown {
  const where = (query as { where?: { estatus?: unknown } } | undefined)?.where;
  return where?.estatus;
}

describe("conciliateFuelInvoice", () => {
  afterEach(() => mock.restoreAll());

  it("rechaza cuando el verde no está en cero", async () => {
    mock.method(FuelSupplierInvoice, "findOne", async () => ({
      id: "inv-1",
      tenant_id: "t1",
      estatus: "borrador",
      supplier_id: "sup-1",
      folio_proveedor: "R-100",
      total: "1000.00",
      subtotal: "862.07",
      iva: "137.93",
      descripcion: "DIESEL",
    }));
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [{ fuel_ticket_id: "tk-1" }]);
    mock.method(FuelTicket, "findAll", async () => [
      {
        id: "tk-1",
        folio: "501",
        importe_total: "400.00",
        supplier_id: "sup-1",
        prorrateo_confirmado_at: new Date(),
      },
    ]);
    await assert.rejects(
      () => conciliateFuelInvoice("t1", "inv-1"),
      /El verde todavía tiene saldo/,
    );
  });

  it("concilia en cero, cancela la cuenta abierta sin abonos y no liga fuel_ticket_id", async () => {
    const invoice = factura();
    const docUpdate = mock.fn(async (
      _values: { estatus: string },
      _options?: { transaction?: unknown },
    ) => {});
    const doc = { id: "doc-ticket", estatus: "abierta", fuel_ticket_id: "tk-1", update: docUpdate };
    mockTx();
    mock.method(FuelSupplierInvoice, "findOne", async () => invoice);
    mock.method(FuelSupplierInvoice, "findAll", async () => []);
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [{ fuel_ticket_id: "tk-1" }]);
    const findTickets = mock.method(FuelTicket, "findAll", async () => [ticketDe()]);
    mock.method(FuelProrationAssignment, "findAll", async () => [
      { litros_asignados: "40", costo_asignado: "1000.00" },
    ]);
    const findDoc = mock.method(AccountDocument, "findOne", async () => doc);
    const findPagos = mock.method(AccountDocumentPayment, "findAll", async () => []);
    const createDocument = spyCuenta();

    const detail = await conciliateFuelInvoice("t1", "inv-1");

    assert.equal(createDocument.mock.callCount(), 1);
    const [tenantId, input, transaction] = createDocument.mock.calls[0].arguments;
    assert.equal(tenantId, "t1");
    assert.equal(input.tipo, "cxp");
    assert.equal(input.origen, "combustible");
    assert.equal(Object.hasOwn(input, "fuel_ticket_id"), false);
    assert.equal(input.fuel_supplier_invoice_id, "inv-1");
    assert.equal(input.folio, "R-100");
    assert.equal(input.supplier_id, "sup-1");
    assert.equal(input.monto_original, 1000);
    assert.equal(transaction, tx);
    assert.equal(invoice.estatus, "conciliada");
    assert.equal(detail.estatus, "conciliada");
    assert.equal(detail.account_document_id, "acc-1");
    assert.equal(docUpdate.mock.callCount(), 1);
    const [valoresCancelacion, opcionesCancelacion] = docUpdate.mock.calls[0].arguments;
    assert.deepEqual(valoresCancelacion, { estatus: "cancelada" });
    assert.equal(opcionesCancelacion?.transaction, tx);
    const docQuery = findDoc.mock.calls[0].arguments[0] as {
      lock?: string;
      where?: { origen?: string; fuel_ticket_id?: string; estatus?: unknown };
    };
    assert.equal(docQuery.lock, "UPDATE");
    assert.equal(docQuery.where?.origen, "combustible");
    assert.equal(docQuery.where?.fuel_ticket_id, "tk-1");
    assert.notEqual(docQuery.where?.estatus, "abierta");
    const ticketQuery = findTickets.mock.calls
      .map((call) => call.arguments[0] as { lock?: string; transaction?: unknown })
      .find((query) => query.transaction === tx);
    assert.equal(ticketQuery?.lock, "UPDATE");
    const payQuery = findPagos.mock.calls[0].arguments[0] as {
      lock?: string;
      where?: { document_id?: string };
    };
    assert.equal(payQuery.lock, "UPDATE");
    assert.equal(payQuery.where?.document_id, "doc-ticket");
  });

  it("rechaza un folio de otro proveedor y no crea la cuenta", async () => {
    const docUpdate = mock.fn(async () => {});
    mockTx();
    mock.method(FuelSupplierInvoice, "findOne", async () => factura());
    mock.method(FuelSupplierInvoice, "findAll", async () => []);
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [{ fuel_ticket_id: "tk-1" }]);
    mock.method(FuelTicket, "findAll", async () => [ticketDe({ supplier_id: "sup-2" })]);
    mock.method(FuelProrationAssignment, "findAll", async () => [
      { litros_asignados: "40", costo_asignado: "1000.00" },
    ]);
    mock.method(AccountDocument, "findOne", async () => ({
      id: "doc-ticket",
      estatus: "abierta",
      update: docUpdate,
    }));
    mock.method(AccountDocumentPayment, "findAll", async () => []);
    const createDocument = spyCuenta();

    await exigeMensaje(
      () => conciliateFuelInvoice("t1", "inv-1"),
      "El folio 501 no es de este proveedor.",
    );
    assert.equal(createDocument.mock.callCount(), 0);
    assert.equal(docUpdate.mock.callCount(), 0);
  });

  it("rechaza cuando los viajes no suman el importe", async () => {
    mockTx();
    mock.method(FuelSupplierInvoice, "findOne", async () => factura());
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [{ fuel_ticket_id: "tk-1" }]);
    mock.method(FuelTicket, "findAll", async () => [ticketDe()]);
    mock.method(FuelProrationAssignment, "findAll", async () => [
      { litros_asignados: "40", costo_asignado: "250.00" },
    ]);
    const createDocument = spyCuenta();

    await exigeMensaje(
      () => conciliateFuelInvoice("t1", "inv-1"),
      "Los viajes del folio 501 no suman su importe.",
    );
    assert.equal(createDocument.mock.callCount(), 0);
  });

  it("rechaza conciliar un folio con cuenta pagada y no crea la de la factura", async () => {
    const docUpdate = mock.fn(async () => {});
    mockTx();
    mock.method(FuelSupplierInvoice, "findOne", async () => factura());
    mock.method(FuelSupplierInvoice, "findAll", async () => []);
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [{ fuel_ticket_id: "tk-1" }]);
    mock.method(FuelTicket, "findAll", async () => [ticketDe()]);
    mock.method(FuelProrationAssignment, "findAll", async () => [
      { litros_asignados: "40", costo_asignado: "1000.00" },
    ]);
    const findDoc = mock.method(AccountDocument, "findOne", async (query: unknown) => {
      if (dondeEstatus(query) === "abierta") return null;
      return { id: "doc-ticket", estatus: "pagada", fuel_ticket_id: "tk-1", update: docUpdate };
    });
    const findPagos = mock.method(AccountDocumentPayment, "findAll", async () => []);
    const createDocument = spyCuenta();

    await exigeMensaje(
      () => conciliateFuelInvoice("t1", "inv-1"),
      "El folio 501 ya tiene una cuenta por pagar con abonos.",
    );
    assert.equal(createDocument.mock.callCount(), 0);
    assert.equal(docUpdate.mock.callCount(), 0);
    assert.equal(findDoc.mock.callCount(), 1);
    assert.equal(
      (findPagos.mock.calls[0].arguments[0] as { lock?: string }).lock,
      "UPDATE",
    );
  });

  it("rechaza conciliar un folio abierto que ya tiene abonos", async () => {
    const docUpdate = mock.fn(async () => {});
    mockTx();
    mock.method(FuelSupplierInvoice, "findOne", async () => factura());
    mock.method(FuelSupplierInvoice, "findAll", async () => []);
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [{ fuel_ticket_id: "tk-1" }]);
    mock.method(FuelTicket, "findAll", async () => [ticketDe()]);
    mock.method(FuelProrationAssignment, "findAll", async () => [
      { litros_asignados: "40", costo_asignado: "1000.00" },
    ]);
    mock.method(AccountDocument, "findOne", async () => ({
      id: "doc-ticket",
      estatus: "abierta",
      fuel_ticket_id: "tk-1",
      update: docUpdate,
    }));
    const findPagos = mock.method(AccountDocumentPayment, "findAll", async () => [{ id: "pay-1" }]);
    const createDocument = spyCuenta();

    await exigeMensaje(
      () => conciliateFuelInvoice("t1", "inv-1"),
      "El folio 501 ya tiene una cuenta por pagar con abonos.",
    );
    assert.equal(createDocument.mock.callCount(), 0);
    assert.equal(docUpdate.mock.callCount(), 0);
    assert.equal(findPagos.mock.callCount(), 1);
    assert.equal(
      (findPagos.mock.calls[0].arguments[0] as { lock?: string; where?: { document_id?: string } }).lock,
      "UPDATE",
    );
    assert.equal(
      (findPagos.mock.calls[0].arguments[0] as { where?: { document_id?: string } }).where?.document_id,
      "doc-ticket",
    );
  });

  it("rechaza conciliar dos veces", async () => {
    mock.method(FuelSupplierInvoice, "findOne", async () => factura({ estatus: "conciliada" }));
    const transaction = mock.method(sequelize, "transaction", async () => {
      throw new Error("no debe abrir transacción");
    });
    const createDocument = spyCuenta();

    await exigeMensaje(
      () => conciliateFuelInvoice("t1", "inv-1"),
      "La factura ya está conciliada.",
    );
    assert.equal(createDocument.mock.callCount(), 0);
    assert.equal(transaction.mock.callCount(), 0);
  });

  it("rechaza si la factura se concilia antes de tomar el candado", async () => {
    let lecturas = 0;
    mockTx();
    mock.method(FuelSupplierInvoice, "findOne", async () => {
      lecturas += 1;
      return factura({ estatus: lecturas === 1 ? "borrador" : "conciliada" });
    });
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [{ fuel_ticket_id: "tk-1" }]);
    mock.method(FuelTicket, "findAll", async () => [ticketDe()]);
    const createDocument = spyCuenta();

    await exigeMensaje(
      () => conciliateFuelInvoice("t1", "inv-1"),
      "La factura ya está conciliada.",
    );
    assert.equal(createDocument.mock.callCount(), 0);
    assert.ok(lecturas >= 2);
  });

  it("rechaza si un folio ligado ya no tiene ticket", async () => {
    mock.method(FuelSupplierInvoice, "findOne", async () => factura());
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [
      { fuel_ticket_id: "tk-1" },
      { fuel_ticket_id: "tk-ausente" },
    ]);
    mock.method(FuelTicket, "findAll", async () => [ticketDe()]);
    const transaction = mock.method(sequelize, "transaction", async () => {
      throw new Error("no debe abrir transacción");
    });
    const createDocument = spyCuenta();

    await exigeMensaje(() => conciliateFuelInvoice("t1", "inv-1"), "Ticket no encontrado");
    assert.equal(createDocument.mock.callCount(), 0);
    assert.equal(transaction.mock.callCount(), 0);
  });

  it("si el folio de gastos choca, incrementa desde el que falló", async () => {
    const invoice = factura();
    const folios: string[] = [];
    invoice.update = mock.fn(async (data: { folio_gastos?: string }) => {
      if (data.folio_gastos) folios.push(data.folio_gastos);
      if (folios.length < 3) throw new UniqueConstraintError({ message: "dup" });
      Object.assign(invoice, data);
    });
    mockTx();
    mock.method(FuelSupplierInvoice, "findOne", async () => invoice);
    mock.method(FuelSupplierInvoice, "findAll", async () => []);
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [{ fuel_ticket_id: "tk-1" }]);
    mock.method(FuelTicket, "findAll", async () => [ticketDe()]);
    mock.method(FuelProrationAssignment, "findAll", async () => [
      { litros_asignados: "40", costo_asignado: "1000.00" },
    ]);
    mock.method(AccountDocument, "findOne", async () => ({
      id: "doc-ticket",
      estatus: "abierta",
      update: mock.fn(async () => {}),
    }));
    mock.method(AccountDocumentPayment, "findAll", async () => []);
    const createDocument = spyCuenta();

    await conciliateFuelInvoice("t1", "inv-1");

    assert.deepEqual(folios, ["A-1", "A-2", "A-3"]);
    assert.equal(invoice.estatus, "conciliada");
    assert.equal(createDocument.mock.callCount(), 1);
  });

  it("si el folio de gastos choca otra vez, no deja la conciliación hecha", async () => {
    const invoice = factura();
    const folios: string[] = [];
    invoice.update = mock.fn(async (data: { folio_gastos?: string }) => {
      if (data.folio_gastos) folios.push(data.folio_gastos);
      throw new UniqueConstraintError({ message: "dup" });
    });
    mockTx();
    mock.method(FuelSupplierInvoice, "findOne", async () => invoice);
    mock.method(FuelSupplierInvoice, "findAll", async () => []);
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [{ fuel_ticket_id: "tk-1" }]);
    mock.method(FuelTicket, "findAll", async () => [ticketDe()]);
    mock.method(FuelProrationAssignment, "findAll", async () => [
      { litros_asignados: "40", costo_asignado: "1000.00" },
    ]);
    mock.method(AccountDocument, "findOne", async () => ({
      id: "doc-ticket",
      estatus: "abierta",
      update: mock.fn(async () => {}),
    }));
    mock.method(AccountDocumentPayment, "findAll", async () => []);
    spyCuenta();

    await assert.rejects(() => conciliateFuelInvoice("t1", "inv-1"), UniqueConstraintError);
    assert.deepEqual(folios, ["A-1", "A-2", "A-3"]);
    assert.equal(invoice.estatus, "borrador");
  });
});

describe("altas y edición de la factura", () => {
  it("rechaza montos con más de 6 decimales", async () => {
    const createDocument = spyCuenta();
    await exigeMensaje(
      () =>
        createFuelInvoice(
          "t1",
          borrador({ subtotal: 182595.85, iva: 29215.3360001, total: 211811.1860001 }),
        ),
      "Los montos aceptan hasta 6 decimales",
    );
    assert.equal(createDocument.mock.callCount(), 0);
  });

  it("rechaza el alta si el subtotal más el IVA no es el total", async () => {
    const createDocument = spyCuenta();
    await exigeMensaje(
      () => createFuelInvoice("t1", borrador({ subtotal: 10, iva: 1, total: 20 })),
      "El subtotal más el IVA debe ser igual al total",
    );
    assert.equal(createDocument.mock.callCount(), 0);
  });

  it("rechaza la edición si el subtotal más el IVA no es el total", async () => {
    const transaction = mock.method(sequelize, "transaction", async () => {
      throw new Error("no debe abrir transacción");
    });
    const createDocument = spyCuenta();
    await exigeMensaje(
      () => updateFuelInvoice("t1", "inv-1", borrador({ subtotal: 10, iva: 1, total: 20 })),
      "El subtotal más el IVA debe ser igual al total",
    );
    assert.equal(transaction.mock.callCount(), 0);
    assert.equal(createDocument.mock.callCount(), 0);
  });

  it("no guarda el encabezado si la factura ya está conciliada", async () => {
    const invoice = factura({ estatus: "conciliada" });
    mockTx();
    mock.method(Supplier, "findOne", async () => ({ id: "sup-1" }));
    mock.method(FuelSupplierInvoice, "findOne", async (query: unknown) => {
      const id = (query as { where?: { id?: unknown } } | undefined)?.where?.id;
      return typeof id === "string" ? invoice : null;
    });
    const createDocument = spyCuenta();

    await exigeMensaje(
      () => updateFuelInvoice("t1", "inv-1", borrador()),
      "La factura ya está conciliada.",
    );
    assert.equal((invoice.update as ReturnType<typeof mock.fn>).mock.callCount(), 0);
    assert.equal(createDocument.mock.callCount(), 0);
  });

  it("rechaza cambiar de proveedor si los folios ligados son de otro", async () => {
    const invoice = factura();
    mockTx();
    mock.method(Supplier, "findOne", async () => ({ id: "sup-2" }));
    mock.method(FuelSupplierInvoice, "findOne", async (query: unknown) => {
      const id = (query as { where?: { id?: unknown } } | undefined)?.where?.id;
      return typeof id === "string" ? invoice : null;
    });
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [
      { fuel_ticket_id: "tk-1", invoice_id: "inv-1" },
    ]);
    mock.method(FuelTicket, "findAll", async () => [ticketDe({ supplier_id: "sup-1" })]);
    mock.method(AccountDocument, "findAll", async () => []);
    const createDocument = spyCuenta();

    await exigeMensaje(
      () => updateFuelInvoice("t1", "inv-1", borrador({ supplier_id: "sup-2" })),
      "El folio 501 no es de este proveedor.",
    );
    assert.equal((invoice.update as ReturnType<typeof mock.fn>).mock.callCount(), 0);
    assert.equal(createDocument.mock.callCount(), 0);
  });
});

describe("setFuelInvoiceTickets", () => {
  function preparar(opts: { estatus?: string; ticket?: Record<string, unknown>; docs?: unknown[] }) {
    const invoice = factura({ estatus: opts.estatus ?? "borrador" });
    mockTx();
    mock.method(FuelSupplierInvoice, "findOne", async () => invoice);
    mock.method(FuelTicket, "findAll", async () => [opts.ticket ?? ticketDe()]);
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => []);
    mock.method(AccountDocument, "findAll", async () => opts.docs ?? []);
    const destroy = mock.method(FuelSupplierInvoiceTicket, "destroy", async () => 0);
    const createDocument = spyCuenta();
    return { invoice, destroy, createDocument };
  }

  it("rechaza un folio sin prorratear", async () => {
    const { destroy, createDocument } = preparar({
      ticket: ticketDe({ prorrateo_confirmado_at: null, fuelLoads: [{ litros: "0" }] }),
    });
    await exigeMensaje(
      () => setFuelInvoiceTickets("t1", "inv-1", ["tk-1"]),
      "El folio 501 no está prorrateado y asignado a un viaje.",
    );
    assert.equal(destroy.mock.callCount(), 0);
    assert.equal(createDocument.mock.callCount(), 0);
  });

  it("rechaza seleccionar un folio con cuenta pagada", async () => {
    const { destroy, createDocument } = preparar({
      docs: [{ fuel_ticket_id: "tk-1", estatus: "pagada", payments: [] }],
    });
    await exigeMensaje(
      () => setFuelInvoiceTickets("t1", "inv-1", ["tk-1"]),
      "El folio 501 ya tiene una cuenta por pagar con abonos.",
    );
    assert.equal(destroy.mock.callCount(), 0);
    assert.equal(createDocument.mock.callCount(), 0);
  });

  it("rechaza seleccionar un folio abierto con abonos", async () => {
    const { destroy, createDocument } = preparar({
      docs: [{ fuel_ticket_id: "tk-1", estatus: "abierta", payments: [{ id: "pay-1" }] }],
    });
    await exigeMensaje(
      () => setFuelInvoiceTickets("t1", "inv-1", ["tk-1"]),
      "El folio 501 ya tiene una cuenta por pagar con abonos.",
    );
    assert.equal(destroy.mock.callCount(), 0);
    assert.equal(createDocument.mock.callCount(), 0);
  });

  it("no reemplaza ligas si la factura ya está conciliada", async () => {
    const { destroy, createDocument } = preparar({ estatus: "conciliada" });
    await exigeMensaje(
      () => setFuelInvoiceTickets("t1", "inv-1", ["tk-1"]),
      "La factura ya está conciliada.",
    );
    assert.equal(destroy.mock.callCount(), 0);
    assert.equal(createDocument.mock.callCount(), 0);
  });
});

describe("getFuelInvoice", () => {
  it("rechaza el detalle si una liga apunta a un ticket que ya no está", async () => {
    mock.method(FuelSupplierInvoice, "findOne", async () => factura());
    mock.method(FuelSupplierInvoiceTicket, "findAll", async () => [{ fuel_ticket_id: "tk-ausente" }]);
    mock.method(FuelTicket, "findAll", async () => []);
    await exigeMensaje(() => getFuelInvoice("t1", "inv-1"), "Ticket no encontrado");
  });
});
