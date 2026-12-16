const MX_OFFSET = "-06:00";

/** Día civil en América/México (sin horario de verano desde 2022). */
export function mxDay(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function mxStart(day: string): Date {
  return new Date(`${day}T00:00:00${MX_OFFSET}`);
}

export function mxEnd(day: string): Date {
  // Sin milisegundos: un DATETIME de MySQL redondea .999 al día siguiente.
  return new Date(`${day}T23:59:59${MX_OFFSET}`);
}

/** Días inclusivos entre dos fechas YYYY-MM-DD. */
export function inclusiveDaySpan(inicio: string, fin: string): number {
  const start = Date.parse(`${inicio}T00:00:00Z`);
  const end = Date.parse(`${fin}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return Number.POSITIVE_INFINITY;
  return Math.round((end - start) / 86_400_000) + 1;
}

/** Días inclusivos `YYYY-MM-DD`, como máximo 31. */
export function eachDay(inicio: string, fin: string): string[] {
  const days: string[] = [];
  let cursor = inicio;
  for (let i = 0; i < 31 && cursor <= fin; i++) {
    days.push(cursor);
    const [y, m, d] = cursor.split("-").map(Number);
    cursor = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  }
  return days;
}
