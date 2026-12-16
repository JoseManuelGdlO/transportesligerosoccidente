import { z } from "zod";
import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { weekDashboard } from "../services/dashboardService";
import { inclusiveDaySpan } from "../utils/mxDay";

const tid = (req: Request) => req.user!.tenantId;

const querySchema = z.object({
  inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const getWeekDashboard = asyncHandler(async (req: Request, res: Response) => {
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Indica inicio y fin (YYYY-MM-DD)" });
    return;
  }
  if (parsed.data.fin < parsed.data.inicio) {
    res.status(400).json({ error: "El fin de la semana no puede ser anterior al inicio" });
    return;
  }
  if (inclusiveDaySpan(parsed.data.inicio, parsed.data.fin) > 31) {
    res.status(400).json({ error: "El rango no puede pasar de 31 días" });
    return;
  }
  res.json(await weekDashboard(tid(req), parsed.data.inicio, parsed.data.fin));
});
