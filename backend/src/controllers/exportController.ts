import type { Request, Response } from "express";
import { asyncHandler } from "../utils/asyncHandler";
import { buildWorkbookBuffer, parseWorkbookExportBody } from "../services/exportWorkbook";

export const postWorkbookExport = asyncHandler(async (req: Request, res: Response) => {
  let parsed;
  try {
    parsed = parseWorkbookExportBody(req.body);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Revisa el archivo y las hojas del Excel",
    });
    return;
  }
  const buffer = await buildWorkbookBuffer(parsed.sheets);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${parsed.filename}"`);
  res.send(buffer);
});
