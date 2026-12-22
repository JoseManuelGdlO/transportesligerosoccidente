import { apiFetch } from "@/lib/api";

export type CellKind = "text" | "money" | "number" | "integer" | "percent";

export type TableColumn = {
  key: string;
  header: string;
  kind?: CellKind;
  width?: number;
  /** Por defecto se suman dinero, números y enteros. `margen` recalcula utilidad / ingreso. */
  total?: "sum" | "none" | "margen";
};

export type CellValue = string | number | null | undefined;

export type TableSheet = {
  type: "table";
  name: string;
  title: string;
  subtitle?: string;
  columns: TableColumn[];
  rows: ReadonlyArray<Record<string, CellValue>>;
  totals?: boolean | { label?: string; values: Record<string, CellValue> };
};

export type PairRow = {
  label: string;
  value: CellValue;
  kind: CellKind;
};

export type PairsSheet = {
  type: "pairs";
  name: string;
  title: string;
  subtitle?: string;
  rows: readonly PairRow[];
};

export type WorkbookSheet = TableSheet | PairsSheet;

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function readExportError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error) return body.error;
  } catch {
    /* el cuerpo no era JSON */
  }
  return "No se pudo exportar el Excel";
}

export async function downloadWorkbook(filename: string, sheets: WorkbookSheet[]): Promise<void> {
  if (sheets.length === 0) throw new Error("No hay hojas para exportar");
  const xlsxName = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  const res = await apiFetch("/exports/xlsx", {
    method: "POST",
    body: JSON.stringify({ filename: xlsxName, sheets }),
  });
  if (!res.ok) throw new Error(await readExportError(res));
  const blob = await res.blob();
  triggerBlobDownload(blob, xlsxName);
}
