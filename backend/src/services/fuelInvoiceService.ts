import { randomUUID } from "node:crypto";
import { Op, UniqueConstraintError, type Transaction } from "sequelize";
import {
  AccountDocument,
  AccountDocumentPayment,
  FuelLoad,
  FuelProrationAssignment,
  FuelSupplierInvoice,
  FuelSupplierInvoiceTicket,
  FuelTicket,
  Supplier,
  Truck,
  sequelize,
} from "../models";
import { createDocument } from "./accountDocumentService";

// Objeto propio: el export de createDocument es un getter no configurable y el test no puede reemplazarlo.
export const fuelInvoiceAccounts = {
  createDocument,
};
import { cabeEn6Decimales, roundMoney, roundMoney6 } from "./calc";
import {
  cuadreFactura,
  costosDeViajesCoinciden,
  siguienteFolioGastos,
  totalesCoinciden,
  type ConciliacionCuadre,
} from "./fuelInvoiceConciliation";
import { mensajeFolioEnFactura } from "./fuelInvoiceTicketGuard";

export type FuelInvoiceDraftInput = {
  supplier_id: string;
  folio_proveedor: string;
  descripcion: string;
  fecha_emision: string;
  fecha_vencimiento: string | null;
  subtotal: number;
  iva: number;
  total: number;
  proveedor_domicilio: string | null;
};

export type FuelInvoiceTicketRow = {
  fuel_ticket_id: string;
  folio: string | null;
  unidad: string;
  proveedor: string;
  fecha: string;
  descripcion: string;
  litros: number;
  importe: number;
};

export type FuelInvoiceDetail = {
  id: string;
  estatus: "borrador" | "conciliada";
  supplier_id: string;
  proveedor_nombre: string;
  folio_proveedor: string;
  folio_gastos: string | null;
  descripcion: string;
  fecha_emision: string;
  fecha_vencimiento: string | null;
  subtotal: number;
  iva: number;
  total: number;
  proveedor_domicilio: string | null;
  account_document_id: string | null;
  cuadre: ConciliacionCuadre;
  seleccionados: FuelInvoiceTicketRow[];
};

export type FuelInvoiceListItem = Omit<FuelInvoiceDetail, "seleccionados" | "cuadre"> & {
  estatus: "borrador" | "conciliada";
};

export type FuelInvoiceTicketFilters = {
  truck_id?: string;
  folio?: string;
  inicio?: string;
  fin?: string;
};

type TicketConRefs = FuelTicket & {
  Truck?: { numero_economico?: string | null } | null;
  Supplier?: { razon_social?: string | null } | null;
  fuelLoads?: { litros: string }[] | null;
};

function httpError(message: string, status: number): Error {
  return Object.assign(new Error(message), { status });
}

function folioVisible(folio: string | null | undefined): string {
  const limpio = folio?.trim();
  return limpio ? limpio : "sin folio";
}

/** `%texto%` con `\`, `%` y `_` literales. Sin esto, LIKE los toma como comodines. */
function patronFolioContiene(texto: string): string {
  const escaped = texto.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
  return `%${escaped}%`;
}

function esUnico(err: unknown): boolean {
  if (err instanceof UniqueConstraintError) return true;
  if (!err || typeof err !== "object") return false;
  const name = "name" in err ? String(err.name) : "";
  const parent = "parent" in err ? (err.parent as { code?: string } | undefined) : undefined;
  return name === "SequelizeUniqueConstraintError" || parent?.code === "ER_DUP_ENTRY";
}

function assertMontos(input: FuelInvoiceDraftInput): void {
  if (![input.subtotal, input.iva, input.total].every(cabeEn6Decimales)) {
    throw httpError("Los montos aceptan hasta 6 decimales", 400);
  }
  if (!totalesCoinciden(input.subtotal, input.iva, input.total)) {
    throw httpError("El subtotal más el IVA debe ser igual al total", 400);
  }
  if (!(roundMoney6(input.total) > 0)) {
    throw httpError("El monto debe ser mayor a 0", 400);
  }
}

function camposBorrador(input: FuelInvoiceDraftInput) {
  const folio = input.folio_proveedor.trim();
  if (!folio) throw httpError("El folio del proveedor es obligatorio", 400);
  return {
    supplier_id: input.supplier_id,
    folio_proveedor: folio,
    descripcion: input.descripcion.trim() || "DIESEL",
    fecha_emision: input.fecha_emision,
    fecha_vencimiento: input.fecha_vencimiento?.trim() || null,
    subtotal: String(roundMoney6(input.subtotal)),
    iva: String(roundMoney6(input.iva)),
    total: String(roundMoney6(input.total)),
    proveedor_domicilio: input.proveedor_domicilio?.trim() || null,
  };
}

function unicos(ids: string[]): string[] {
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const id of ids) {
    if (vistos.has(id)) continue;
    vistos.add(id);
    salida.push(id);
  }
  return salida;
}

function tieneCargaConLitros(ticket: TicketConRefs): boolean {
  return (ticket.fuelLoads ?? []).some((carga) => Number(carga.litros) > 0);
}

function filaDeTicket(ticket: FuelTicket, descripcion: string): FuelInvoiceTicketRow {
  const refs = ticket as TicketConRefs;
  const litros = roundMoney(
    (refs.fuelLoads ?? []).reduce((sum, carga) => sum + Number(carga.litros), 0),
  );
  return {
    fuel_ticket_id: ticket.id,
    folio: ticket.folio ?? null,
    unidad: refs.Truck?.numero_economico ?? "",
    proveedor: refs.Supplier?.razon_social ?? "",
    fecha: ticket.fecha,
    descripcion,
    litros,
    importe: roundMoney(Number(ticket.importe_total)),
  };
}

function encabezado(invoice: FuelSupplierInvoice): FuelInvoiceListItem {
  return {
    id: invoice.id,
    estatus: invoice.estatus,
    supplier_id: invoice.supplier_id,
    proveedor_nombre: invoice.Supplier?.razon_social ?? "",
    folio_proveedor: invoice.folio_proveedor,
    folio_gastos: invoice.folio_gastos ?? null,
    descripcion: invoice.descripcion,
    fecha_emision: invoice.fecha_emision,
    fecha_vencimiento: invoice.fecha_vencimiento ?? null,
    subtotal: roundMoney6(Number(invoice.subtotal)),
    iva: roundMoney6(Number(invoice.iva)),
    total: roundMoney6(Number(invoice.total)),
    proveedor_domicilio: invoice.proveedor_domicilio ?? null,
    account_document_id: invoice.account_document_id ?? null,
  };
}

const incluyeTicket = [
  { model: Truck, attributes: ["numero_economico"] },
  { model: Supplier, attributes: ["razon_social"] },
  { model: FuelLoad, as: "fuelLoads", attributes: ["litros"] },
];

async function exigirProveedor(tenantId: string, supplierId: string): Promise<void> {
  const supplier = await Supplier.findOne({ where: { id: supplierId, tenant_id: tenantId } });
  if (!supplier) throw httpError("Proveedor no encontrado", 404);
}

async function exigirFolioLibre(tenantId: string, folio: string, excludeId?: string): Promise<void> {
  const where: Record<string, unknown> = { tenant_id: tenantId, folio_proveedor: folio };
  if (excludeId) where.id = { [Op.ne]: excludeId };
  const existing = await FuelSupplierInvoice.findOne({ where: where as never });
  if (existing) throw httpError("Conflicto: registro duplicado", 409);
}

async function facturaConProveedor(tenantId: string, id: string): Promise<FuelSupplierInvoice> {
  const invoice = await FuelSupplierInvoice.findOne({
    where: { id, tenant_id: tenantId },
    include: [{ model: Supplier, attributes: ["razon_social"] }],
  });
  if (!invoice) throw httpError("Factura no encontrada", 404);
  return invoice;
}

async function filasPorIds(
  tenantId: string,
  ids: string[],
  descripcion: string,
): Promise<FuelInvoiceTicketRow[]> {
  if (!ids.length) return [];
  const tickets = await FuelTicket.findAll({
    where: { tenant_id: tenantId, id: { [Op.in]: ids } },
    include: incluyeTicket,
  });
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const rows: FuelInvoiceTicketRow[] = [];
  for (const id of ids) {
    const ticket = byId.get(id);
    if (!ticket) throw httpError("Ticket no encontrado", 404);
    rows.push(filaDeTicket(ticket, descripcion));
  }
  return rows;
}

async function ticketsDeFactura(
  tenantId: string,
  invoiceId: string,
  transaction?: Transaction,
): Promise<FuelTicket[]> {
  const links = await FuelSupplierInvoiceTicket.findAll({
    where: { tenant_id: tenantId, invoice_id: invoiceId },
    transaction,
  });
  const ids = links.map((link) => link.fuel_ticket_id);
  if (!ids.length) return [];
  const tickets = await FuelTicket.findAll({
    where: { tenant_id: tenantId, id: { [Op.in]: ids } },
    transaction,
    // El cuadre interno usa importe_total y supplier_id. El candado espera a que ese UPDATE confirme.
    ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
  });
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const ordered: FuelTicket[] = [];
  for (const id of ids) {
    const ticket = byId.get(id);
    if (!ticket) throw httpError("Ticket no encontrado", 404);
    ordered.push(ticket);
  }
  return ordered;
}

function cuadreDe(invoice: { total: string }, tickets: { importe_total: string }[]): ConciliacionCuadre {
  return cuadreFactura(
    Number(invoice.total),
    tickets.map((ticket) => Number(ticket.importe_total)),
  );
}

function rechazarVerde(cuadre: ConciliacionCuadre): void {
  if (!cuadre.puedeConciliar) {
    throw httpError("El verde todavía tiene saldo. No se puede conciliar.", 400);
  }
}

function rechazarProveedorDistinto(supplierId: string, tickets: FuelTicket[]): void {
  for (const ticket of tickets) {
    if (ticket.supplier_id !== supplierId) {
      throw httpError(`El folio ${folioVisible(ticket.folio)} no es de este proveedor.`, 400);
    }
  }
}

async function exigirElegibles(
  tenantId: string,
  invoice: FuelSupplierInvoice,
  ticketIds: string[],
  transaction?: Transaction,
): Promise<void> {
  const tickets = await FuelTicket.findAll({
    where: { tenant_id: tenantId, id: { [Op.in]: ticketIds } },
    include: [{ model: FuelLoad, as: "fuelLoads", attributes: ["litros"] }],
    transaction,
  });
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const links = await FuelSupplierInvoiceTicket.findAll({
    where: { tenant_id: tenantId, fuel_ticket_id: { [Op.in]: ticketIds } },
    include: [{ model: FuelSupplierInvoice, attributes: ["folio_proveedor", "estatus"] }],
    transaction,
  });
  const linkByTicket = new Map(links.map((link) => [link.fuel_ticket_id, link]));
  const docs = await AccountDocument.findAll({
    where: {
      tenant_id: tenantId,
      fuel_ticket_id: { [Op.in]: ticketIds },
      origen: "combustible",
      estatus: { [Op.ne]: "cancelada" },
    },
    include: [{ model: AccountDocumentPayment, as: "payments", attributes: ["id"] }],
    transaction,
  });
  const docsByTicket = new Map<string, AccountDocument[]>();
  for (const doc of docs) {
    if (!doc.fuel_ticket_id) continue;
    const list = docsByTicket.get(doc.fuel_ticket_id) ?? [];
    list.push(doc);
    docsByTicket.set(doc.fuel_ticket_id, list);
  }

  for (const ticketId of ticketIds) {
    const ticket = byId.get(ticketId);
    if (!ticket) throw httpError("Ticket no encontrado", 404);
    const folio = folioVisible(ticket.folio);
    if (ticket.supplier_id !== invoice.supplier_id) {
      throw httpError(`El folio ${folio} no es de este proveedor.`, 400);
    }
    const refs = ticket as TicketConRefs;
    if (!ticket.prorrateo_confirmado_at || !tieneCargaConLitros(refs)) {
      throw httpError(`El folio ${folio} no está prorrateado y asignado a un viaje.`, 400);
    }
    const link = linkByTicket.get(ticket.id);
    if (link && link.invoice_id !== invoice.id) {
      const otra = link.FuelSupplierInvoice;
      throw httpError(
        mensajeFolioEnFactura({
          folio: ticket.folio,
          folioProveedor: otra?.folio_proveedor ?? "",
          estatus: otra?.estatus === "conciliada" ? "conciliada" : "borrador",
        }),
        400,
      );
    }
    const cuentas = docsByTicket.get(ticket.id) ?? [];
    const pagadaOConAbonos = cuentas.some(
      (doc) => doc.estatus === "pagada" || (doc.payments?.length ?? 0) > 0,
    );
    if (pagadaOConAbonos) {
      throw httpError(`El folio ${folio} ya tiene una cuenta por pagar con abonos.`, 400);
    }
  }
}

async function assertCostosDeViajes(
  tenantId: string,
  tickets: FuelTicket[],
  transaction: Transaction,
): Promise<void> {
  for (const ticket of tickets) {
    const assignments = await FuelProrationAssignment.findAll({
      where: { tenant_id: tenantId, fuel_ticket_id: ticket.id },
      transaction,
    });
    const costos = assignments
      .filter((row) => Number(row.litros_asignados) > 0)
      .map((row) => Number(row.costo_asignado));
    if (!costosDeViajesCoinciden(Number(ticket.importe_total), costos)) {
      throw httpError(`Los viajes del folio ${folioVisible(ticket.folio)} no suman su importe.`, 400);
    }
  }
}

async function foliosGastosExistentes(
  tenantId: string,
  transaction: Transaction,
): Promise<string[]> {
  const rows = await FuelSupplierInvoice.findAll({
    where: { tenant_id: tenantId, folio_gastos: { [Op.ne]: null } },
    attributes: ["folio_gastos"],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  return rows.flatMap((row) => (row.folio_gastos ? [row.folio_gastos] : []));
}

async function folioGastosSiguiente(tenantId: string, transaction: Transaction): Promise<string> {
  return siguienteFolioGastos(await foliosGastosExistentes(tenantId, transaction));
}

async function cancelarCuentasAbiertasSinAbonos(
  tenantId: string,
  tickets: FuelTicket[],
  transaction: Transaction,
): Promise<void> {
  for (const ticket of tickets) {
    const doc = await AccountDocument.findOne({
      where: {
        tenant_id: tenantId,
        fuel_ticket_id: ticket.id,
        origen: "combustible",
        estatus: { [Op.ne]: "cancelada" },
      },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!doc) continue;
    const pagos = await AccountDocumentPayment.findAll({
      where: { tenant_id: tenantId, document_id: doc.id },
      attributes: ["id"],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (doc.estatus !== "abierta" || pagos.length > 0) {
      throw httpError(
        `El folio ${folioVisible(ticket.folio)} ya tiene una cuenta por pagar con abonos.`,
        400,
      );
    }
    await doc.update({ estatus: "cancelada" }, { transaction });
  }
}

async function marcarConciliada(
  invoice: FuelSupplierInvoice,
  tenantId: string,
  accountDocumentId: string,
  folioGastos: string,
  transaction: Transaction,
): Promise<void> {
  const data = (folio: string) => ({
    estatus: "conciliada" as const,
    folio_gastos: folio,
    account_document_id: accountDocumentId,
    conciliada_at: new Date(),
  });
  const guardar = (folio: string) => invoice.update(data(folio), { transaction });
  try {
    await guardar(folioGastos);
    return;
  } catch (err) {
    if (!esUnico(err)) throw err;
  }
  const segundo = siguienteFolioGastos([folioGastos]);
  try {
    await guardar(segundo);
    return;
  } catch (err) {
    if (!esUnico(err)) throw err;
  }
  const tomados = await foliosGastosExistentes(tenantId, transaction);
  const tercero = siguienteFolioGastos([...tomados, folioGastos, segundo]);
  await guardar(tercero);
}

export async function createFuelInvoice(
  tenantId: string,
  input: FuelInvoiceDraftInput,
): Promise<FuelInvoiceDetail> {
  assertMontos(input);
  await exigirProveedor(tenantId, input.supplier_id);
  const fields = camposBorrador(input);
  await exigirFolioLibre(tenantId, fields.folio_proveedor);
  try {
    const row = await FuelSupplierInvoice.create({
      id: randomUUID(),
      tenant_id: tenantId,
      ...fields,
      estatus: "borrador",
    });
    return getFuelInvoice(tenantId, row.id);
  } catch (err) {
    if (esUnico(err)) throw httpError("Conflicto: registro duplicado", 409);
    throw err;
  }
}

export async function updateFuelInvoice(
  tenantId: string,
  id: string,
  input: FuelInvoiceDraftInput,
): Promise<FuelInvoiceDetail> {
  assertMontos(input);
  await exigirProveedor(tenantId, input.supplier_id);
  const fields = camposBorrador(input);
  await exigirFolioLibre(tenantId, fields.folio_proveedor, id);

  await sequelize.transaction(async (transaction) => {
    const invoice = await FuelSupplierInvoice.findOne({
      where: { id, tenant_id: tenantId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!invoice) throw httpError("Factura no encontrada", 404);
    if (invoice.estatus !== "borrador") throw httpError("La factura ya está conciliada.", 400);
    if (fields.supplier_id !== invoice.supplier_id) {
      const links = await FuelSupplierInvoiceTicket.findAll({
        where: { tenant_id: tenantId, invoice_id: id },
        transaction,
      });
      if (links.length) {
        await exigirElegibles(
          tenantId,
          { id: invoice.id, supplier_id: fields.supplier_id } as FuelSupplierInvoice,
          links.map((link) => link.fuel_ticket_id),
          transaction,
        );
      }
    }
    try {
      await invoice.update(fields, { transaction });
    } catch (err) {
      if (esUnico(err)) throw httpError("Conflicto: registro duplicado", 409);
      throw err;
    }
  });

  return getFuelInvoice(tenantId, id);
}

export async function getFuelInvoice(tenantId: string, id: string): Promise<FuelInvoiceDetail> {
  const invoice = await facturaConProveedor(tenantId, id);
  const links = await FuelSupplierInvoiceTicket.findAll({
    where: { tenant_id: tenantId, invoice_id: invoice.id },
  });
  const seleccionados = await filasPorIds(
    tenantId,
    links.map((link) => link.fuel_ticket_id),
    invoice.descripcion,
  );
  const cuadre = cuadreFactura(
    Number(invoice.total),
    seleccionados.map((row) => row.importe),
  );
  return { ...encabezado(invoice), cuadre, seleccionados };
}

export async function listFuelInvoices(tenantId: string): Promise<FuelInvoiceListItem[]> {
  const invoices = await FuelSupplierInvoice.findAll({
    where: { tenant_id: tenantId },
    include: [{ model: Supplier, attributes: ["razon_social"] }],
    order: [["fecha_emision", "DESC"]],
  });
  return invoices.map((invoice) => encabezado(invoice));
}

export async function listEligibleFuelTickets(
  tenantId: string,
  invoiceId: string,
  filters: FuelInvoiceTicketFilters,
): Promise<FuelInvoiceTicketRow[]> {
  const invoice = await facturaConProveedor(tenantId, invoiceId);
  const where: Record<string, unknown> = {
    tenant_id: tenantId,
    supplier_id: invoice.supplier_id,
    prorrateo_confirmado_at: { [Op.ne]: null },
  };
  if (filters.truck_id) where.truck_id = filters.truck_id;
  if (filters.folio?.trim()) where.folio = { [Op.like]: patronFolioContiene(filters.folio.trim()) };
  if (filters.inicio && filters.fin) {
    where.fecha = { [Op.between]: [filters.inicio, filters.fin] };
  } else if (filters.inicio) {
    where.fecha = { [Op.gte]: filters.inicio };
  } else if (filters.fin) {
    where.fecha = { [Op.lte]: filters.fin };
  }

  const tickets = await FuelTicket.findAll({
    where: where as never,
    include: incluyeTicket,
    order: [
      ["fecha", "DESC"],
      ["folio", "ASC"],
    ],
  });
  if (!tickets.length) return [];

  const ids = tickets.map((ticket) => ticket.id);
  const links = await FuelSupplierInvoiceTicket.findAll({
    where: { tenant_id: tenantId, fuel_ticket_id: { [Op.in]: ids } },
  });
  const ligados = new Set(links.map((link) => link.fuel_ticket_id));
  const docs = await AccountDocument.findAll({
    where: {
      tenant_id: tenantId,
      fuel_ticket_id: { [Op.in]: ids },
      origen: "combustible",
      estatus: { [Op.ne]: "cancelada" },
    },
    include: [{ model: AccountDocumentPayment, as: "payments", attributes: ["id"] }],
  });
  const bloqueados = new Set<string>();
  for (const doc of docs) {
    if (!doc.fuel_ticket_id) continue;
    if (doc.estatus === "pagada" || (doc.payments?.length ?? 0) > 0) {
      bloqueados.add(doc.fuel_ticket_id);
    }
  }

  const rows: FuelInvoiceTicketRow[] = [];
  for (const ticket of tickets) {
    if (ligados.has(ticket.id) || bloqueados.has(ticket.id)) continue;
    if (!tieneCargaConLitros(ticket as TicketConRefs)) continue;
    rows.push(filaDeTicket(ticket, invoice.descripcion));
  }
  return rows;
}

export async function setFuelInvoiceTickets(
  tenantId: string,
  invoiceId: string,
  ticketIds: string[],
): Promise<FuelInvoiceDetail> {
  const ids = unicos(ticketIds);

  await sequelize.transaction(async (transaction) => {
    const invoice = await FuelSupplierInvoice.findOne({
      where: { id: invoiceId, tenant_id: tenantId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!invoice) throw httpError("Factura no encontrada", 404);
    if (invoice.estatus !== "borrador") throw httpError("La factura ya está conciliada.", 400);
    if (ids.length) await exigirElegibles(tenantId, invoice, ids, transaction);

    await FuelSupplierInvoiceTicket.destroy({
      where: { tenant_id: tenantId, invoice_id: invoiceId },
      transaction,
    });
    if (!ids.length) return;
    await FuelSupplierInvoiceTicket.bulkCreate(
      ids.map((fuel_ticket_id) => ({
        id: randomUUID(),
        tenant_id: tenantId,
        invoice_id: invoiceId,
        fuel_ticket_id,
      })),
      { transaction },
    );
  });

  return getFuelInvoice(tenantId, invoiceId);
}

export async function conciliateFuelInvoice(tenantId: string, invoiceId: string): Promise<FuelInvoiceDetail> {
  const invoice = await FuelSupplierInvoice.findOne({
    where: { id: invoiceId, tenant_id: tenantId },
  });
  if (!invoice) throw httpError("Factura no encontrada", 404);
  if (invoice.estatus !== "borrador") throw httpError("La factura ya está conciliada.", 400);

  const seleccion = await ticketsDeFactura(tenantId, invoiceId);
  // El verde se rechaza antes de la transacción: no consulta asignaciones, abonos ni createDocument.
  rechazarVerde(cuadreDe(invoice, seleccion));

  await sequelize.transaction(async (transaction) => {
    const locked = await FuelSupplierInvoice.findOne({
      where: { id: invoiceId, tenant_id: tenantId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!locked) throw httpError("Factura no encontrada", 404);
    if (locked.estatus !== "borrador") throw httpError("La factura ya está conciliada.", 400);

    const tickets = await ticketsDeFactura(tenantId, invoiceId, transaction);
    rechazarVerde(cuadreDe(locked, tickets));
    rechazarProveedorDistinto(locked.supplier_id, tickets);
    await assertCostosDeViajes(tenantId, tickets, transaction);
    await cancelarCuentasAbiertasSinAbonos(tenantId, tickets, transaction);

    const folioGastos = await folioGastosSiguiente(tenantId, transaction);
    const dto = await fuelInvoiceAccounts.createDocument(
      tenantId,
      {
        tipo: "cxp",
        supplier_id: locked.supplier_id,
        folio: locked.folio_proveedor,
        concepto: `Combustible ${locked.descripcion} factura ${locked.folio_proveedor}`,
        fecha_emision: locked.fecha_emision,
        fecha_vencimiento: locked.fecha_vencimiento,
        plazo_credito_dias: null,
        monto_original: Number(locked.total),
        origen: "combustible",
        fuel_supplier_invoice_id: locked.id,
      },
      transaction,
    );
    await marcarConciliada(locked, tenantId, dto.id, folioGastos, transaction);
  });

  return getFuelInvoice(tenantId, invoiceId);
}
