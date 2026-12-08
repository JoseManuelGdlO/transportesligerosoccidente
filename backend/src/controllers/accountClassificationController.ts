import { z } from "zod";
import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import * as classification from "../services/accountClassificationService";

const tid = (req: Request) => req.user!.tenantId;

const estatusSchema = z.enum(["activo", "inactivo"]);

const variableBody = z.object({
  nombre: z.string().min(1).max(120),
  estatus: estatusSchema.optional(),
});

const valueBody = z.object({
  nombre: z.string().min(1).max(120),
  descripcion: z.string().max(255).optional().nullable(),
  estatus: estatusSchema.optional(),
});

export const listClassifications = asyncHandler(async (req: Request, res: Response) => {
  const rows = await classification.listCatalog(tid(req));
  res.json(rows);
});

export const postVariable = asyncHandler(async (req: Request, res: Response) => {
  const parsed = variableBody.pick({ nombre: true }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const row = await classification.createVariable(tid(req), parsed.data.nombre);
  res.status(201).json(row);
});

export const patchVariable = asyncHandler(async (req: Request, res: Response) => {
  const parsed = variableBody.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const row = await classification.updateVariable(tid(req), req.params.id, parsed.data);
  res.json(row);
});

export const deleteVariable = asyncHandler(async (req: Request, res: Response) => {
  await classification.deleteVariable(tid(req), req.params.id);
  res.status(204).send();
});

export const postValue = asyncHandler(async (req: Request, res: Response) => {
  const parsed = valueBody.pick({ nombre: true, descripcion: true }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const row = await classification.createValue(tid(req), req.params.id, parsed.data);
  res.status(201).json(row);
});

export const patchValue = asyncHandler(async (req: Request, res: Response) => {
  const parsed = valueBody.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const row = await classification.updateValue(tid(req), req.params.id, parsed.data);
  res.json(row);
});

export const deleteValue = asyncHandler(async (req: Request, res: Response) => {
  await classification.deleteValue(tid(req), req.params.id);
  res.status(204).send();
});
