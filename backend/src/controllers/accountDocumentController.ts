import { z } from "zod";
import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import * as accountDocumentService from "../services/accountDocumentService";
import { listCobranzaReport } from "../services/cobranzaReport";
import type { AccountPaymentDto } from "../services/accountDocumentService";
import {
  cancelledComplementsForDocument,
  complementSnapshot,
  documentoRequiereComplemento,
  paymentComplementUuids,
} from "../services/paymentComplement/paymentComplementService";
import { sumConceptos, summarizeConceptos } from "../types/documentConcepto";

const tid = (req: Request) => req.user!.tenantId;

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const conceptoLineSchema = z.object({
  descripcion: z.string().min(1).max(512),
  precio: z.number().min(0),
});

const categoriaSchema = z.enum(["casetas", "refacciones", "hospedaje", "comidas", "otros"]);

const createSchema = z
  .object({
    tipo: z.enum(["cxc", "cxp"]),
    client_id: z.string().uuid().optional().nullable(),
    supplier_id: z.string().uuid().optional().nullable(),
    entidad_nombre: z.string().optional(),
    folio: z.string().min(1),
    concepto: z.string().min(1).optional(),
    conceptos: z.array(conceptoLineSchema).min(1).optional(),
    fecha_emision: dateOnly,
    fecha_ingreso_cobranza: dateOnly.optional().nullable(),
    plazo_credito_dias: z.number().int().nonnegative().optional().nullable(),
    fecha_vencimiento: dateOnly.optional().nullable(),
    monto_original: z.number().positive().optional(),
    categoria: categoriaSchema.optional().nullable(),
    unidad: z.string().trim().max(64).optional().nullable(),
    clasificaciones: z
      .array(
        z.object({
          variable_id: z.string().uuid(),
          valor_id: z.string().uuid().nullable(),
        }),
      )
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.conceptos?.length) return;
    if (!data.concepto?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Concepto requerido", path: ["concepto"] });
    }
    if (data.monto_original == null || !(data.monto_original > 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Monto requerido",
        path: ["monto_original"],
      });
    }
  });

const patchSchema = z.object({
  folio: z.string().min(1).optional(),
  concepto: z.string().min(1).optional(),
  conceptos: z.array(conceptoLineSchema).min(1).optional(),
  fecha_emision: dateOnly.optional(),
  fecha_ingreso_cobranza: dateOnly.optional().nullable(),
  plazo_credito_dias: z.number().int().nonnegative().optional().nullable(),
  fecha_vencimiento: dateOnly.optional().nullable(),
  monto_original: z.number().positive().optional(),
  client_id: z.string().uuid().optional().nullable(),
  supplier_id: z.string().uuid().optional().nullable(),
  entidad_nombre: z.string().optional(),
  clasificaciones: z
    .array(
      z.object({
        variable_id: z.string().uuid(),
        valor_id: z.string().uuid().nullable(),
      }),
    )
    .optional(),
});

const paymentSchema = z.object({
  monto: z.number().positive(),
  fecha: dateOnly,
  nota: z.string().optional(),
  sin_timbrar: z.boolean().optional(),
});

export const listAccountDocuments = asyncHandler(async (req: Request, res: Response) => {
  const tipo = req.query.tipo === "cxc" || req.query.tipo === "cxp" ? req.query.tipo : undefined;
  const estatus =
    req.query.estatus === "abierta" ||
    req.query.estatus === "pagada" ||
    req.query.estatus === "cancelada"
      ? req.query.estatus
      : undefined;
  const bucket =
    req.query.bucket === "corriente" ||
    req.query.bucket === "1-30" ||
    req.query.bucket === "31-60" ||
    req.query.bucket === "90+"
      ? req.query.bucket
      : undefined;
  const rows = await accountDocumentService.listDocuments(tid(req), {
    tipo,
    estatus,
    bucket,
    q: typeof req.query.q === "string" ? req.query.q : undefined,
    desde: typeof req.query.desde === "string" ? req.query.desde : undefined,
    hasta: typeof req.query.hasta === "string" ? req.query.hasta : undefined,
  });
  res.json(rows);
});

export const getCobranzaReport = asyncHandler(async (req: Request, res: Response) => {
  const tipo = req.query.tipo === "cxp" ? "cxp" : req.query.tipo === "cxc" ? "cxc" : null;
  if (!tipo) {
    res.status(400).json({ error: "Tipo inválido" });
    return;
  }
  const rows = await listCobranzaReport(tid(req), tipo);
  res.json(rows);
});

export const getAging = asyncHandler(async (req: Request, res: Response) => {
  const tipo = req.query.tipo === "cxp" ? "cxp" : "cxc";
  const summary = await accountDocumentService.getAgingSummary(tid(req), tipo);
  res.json(summary);
});

async function paymentsWithComplementUuid(
  tenantId: string,
  payments: AccountPaymentDto[] | undefined,
): Promise<AccountPaymentDto[]> {
  const rows = payments ?? [];
  const ids = [...new Set(rows.flatMap((payment) => (payment.cfdi_pago_id ? [payment.cfdi_pago_id] : [])))];
  if (!ids.length) return rows;
  const uuids = await paymentComplementUuids(tenantId, ids);
  return rows.map((payment) => {
    const uuid = payment.cfdi_pago_id ? uuids.get(payment.cfdi_pago_id) : undefined;
    return uuid ? { ...payment, uuid } : payment;
  });
}

export const getAccountDocument = asyncHandler(async (req: Request, res: Response) => {
  const row = await accountDocumentService.getDocument(tid(req), req.params.id);
  const payments = await paymentsWithComplementUuid(tid(req), row.payments);
  const snap = await complementSnapshot(tid(req), row.id);
  const base = { ...row, payments };
  const complementosCancelados = await cancelledComplementsForDocument(tid(req), row.id);
  const withCancelled = { ...base, complementos_cancelados: complementosCancelados };
  if (
    snap &&
    documentoRequiereComplemento(
      { metodoPago: snap.metodoPago },
      {
        tipo: row.tipo,
        origen: row.origen,
        estatus: row.estatus,
        client_id: row.client_id ?? null,
      },
    )
  ) {
    res.json({
      ...withCancelled,
      complemento_disponible: true,
      metodo_pago: "PPD",
      moneda: snap.moneda,
      saldo_sat: snap.saldoSat,
      siguiente_parcialidad: snap.siguienteParcialidad,
    });
    return;
  }
  res.json(withCancelled);
});

export const createAccountDocument = asyncHandler(async (req: Request, res: Response) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const row = await accountDocumentService.createDocument(tid(req), {
    ...parsed.data,
    concepto: parsed.data.conceptos?.length
      ? summarizeConceptos(parsed.data.conceptos)
      : parsed.data.concepto!.trim(),
    monto_original: parsed.data.conceptos?.length
      ? sumConceptos(parsed.data.conceptos)
      : parsed.data.monto_original!,
    origen: "manual",
  });
  res.status(201).json(row);
});

export const patchAccountDocument = asyncHandler(async (req: Request, res: Response) => {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const row = await accountDocumentService.updateDocument(tid(req), req.params.id, parsed.data);
  res.json(row);
});

export const postPayment = asyncHandler(async (req: Request, res: Response) => {
  const parsed = paymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const row = await accountDocumentService.addPayment(
    tid(req),
    req.params.id,
    parsed.data,
    req.user?.id,
  );
  res.status(201).json(row);
});

export const postCancel = asyncHandler(async (req: Request, res: Response) => {
  const row = await accountDocumentService.cancelDocument(tid(req), req.params.id);
  res.json(row);
});

const cobranzaMasivaSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(200),
  fecha_ingreso_cobranza: dateOnly,
});

export const postCobranzaMasiva = asyncHandler(async (req: Request, res: Response) => {
  const parsed = cobranzaMasivaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const result = await accountDocumentService.assignFechaCobranza(
    tid(req),
    parsed.data.ids,
    parsed.data.fecha_ingreso_cobranza,
  );
  res.json(result);
});

export const postBackfill = asyncHandler(async (req: Request, res: Response) => {
  const result = await accountDocumentService.backfillTenant(tid(req));
  res.json(result);
});
