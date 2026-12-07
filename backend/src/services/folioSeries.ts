function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Patrón LIKE del prefijo. Escapa `%` y `_` para que no actúen como comodines. */
export function folioLikePattern(prefix: string): string {
  const escaped = prefix.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
  return `${escaped}-%`;
}

function sequenceOf(prefix: string, folio: string): number | null {
  const match = folio.trim().match(new RegExp(`^${escapeRegex(prefix)}-(\\d+)$`));
  if (!match) return null;
  return parseInt(match[1], 10);
}

/** Siguiente folio `prefijo-N` a partir de todos los folios de esa serie. */
export function nextSequenceFolio(prefix: string, folios: string[]): string {
  const stamp = prefix.trim();
  let maxSeq = 0;
  for (const folio of folios) {
    const seq = sequenceOf(stamp, folio);
    if (seq != null && seq > maxSeq) maxSeq = seq;
  }
  return `${stamp}-${maxSeq + 1}`;
}

/**
 * Sello de la chequera del camión.
 * Si lo renombraron, gana la serie que ya tienen la mayoría de sus viajes.
 * Sin viajes, el sello es el número económico del alta.
 */
export function inferFolioPrefix(numeroEconomico: string, foliosOnTruck: string[]): string {
  const eco = numeroEconomico.trim();
  const counts = new Map<string, number>();
  for (const folio of foliosOnTruck) {
    const match = folio.trim().match(/^(.+)-(\d+)$/);
    if (!match?.[1]) continue;
    counts.set(match[1], (counts.get(match[1]) ?? 0) + 1);
  }
  if (counts.size === 0) return eco;
  let best = eco;
  let bestCount = counts.get(eco) ?? 0;
  for (const [prefix, count] of counts) {
    if (count > bestCount) {
      best = prefix;
      bestCount = count;
    }
  }
  return best;
}

export function truckFolioPrefix(truck: {
  prefijo_folio?: string | null;
  numero_economico?: string | null;
}): string {
  const stamp = (truck.prefijo_folio ?? "").trim();
  if (stamp) return stamp;
  return (truck.numero_economico ?? "").trim() || "VIAJE";
}
