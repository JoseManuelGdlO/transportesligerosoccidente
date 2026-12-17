import { z } from "zod";
import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import {
  conciliateFuelInvoice,
  createFuelInvoice,
  getFuelInvoice,
  listEligibleFuelTickets,
  listFuelInvoices,
  setFuelInvoiceTickets,
  updateFuelInvoice,
} from "../services/fuelInvoiceService";
import { loadGastosPdfInput, renderGastosPdf } from "../services/fuelInvoiceGastosPdf";

const tid = (req: Request) => req.user!.tenantId;

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const draftSchema = z.object({
  supplier_id: z.string().uuid(),
  folio_proveedor: z.string().min(1),
  descripcion: z.string().default("DIESEL"),
  fecha_emision: fecha,
  fecha_vencimiento: fecha.nullable(),
  subtotal: z.number().nonnegative(),
  iva: z.number().nonnegative(),
  total: z.number().nonnegative(),
  proveedor_domicilio: z.string().nullable(),
});

const ticketsSchema = z.object({
  ticket_ids: z.array(z.string()),
});

const eligibleSchema = z.object({
  truck_id: z.string().optional(),
  folio: z.string().optional(),
  inicio: fecha.optional(),
  fin: fecha.optional(),
});

function consultaTexto(valor: unknown): string | undefined {
  const crudo = Array.isArray(valor) ? valor[0] : valor;
  if (typeof crudo !== "string" || crudo === "") return undefined;
  return crudo;
}

export const list = asyncHandler(async (req: Request, res: Response) => {
  res.json(await listFuelInvoices(tid(req)));
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  const parsed = draftSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const row = await createFuelInvoice(tid(req), parsed.data);
  res.status(201).json(row);
});

export const get = asyncHandler(async (req: Request, res: Response) => {
  res.json(await getFuelInvoice(tid(req), String(req.params.id)));
});

export const patch = asyncHandler(async (req: Request, res: Response) => {
  const parsed = draftSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const row = await updateFuelInvoice(tid(req), String(req.params.id), parsed.data);
  res.json(row);
});

export const eligible = asyncHandler(async (req: Request, res: Response) => {
  const parsed = eligibleSchema.safeParse({
    truck_id: consultaTexto(req.query.truck_id),
    folio: consultaTexto(req.query.folio),
    inicio: consultaTexto(req.query.inicio),
    fin: consultaTexto(req.query.fin),
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const rows = await listEligibleFuelTickets(tid(req), String(req.params.id), parsed.data);
  res.json(rows);
});

export const setTickets = asyncHandler(async (req: Request, res: Response) => {
  const parsed = ticketsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const row = await setFuelInvoiceTickets(tid(req), String(req.params.id), parsed.data.ticket_ids);
  res.json(row);
});

export const conciliar = asyncHandler(async (req: Request, res: Response) => {
  res.json(await conciliateFuelInvoice(tid(req), String(req.params.id)));
});

export const pdf = asyncHandler(async (req: Request, res: Response) => {
  const input = await loadGastosPdfInput(tid(req), String(req.params.id));
  const buffer = await renderGastosPdf(input);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="factura-ticket-gastos-${input.folioGastos}.pdf"`);
  res.send(buffer);
});
