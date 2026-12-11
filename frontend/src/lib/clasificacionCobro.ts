export type ModoClasificacionCobro = "todas" | "cada";

/** Valores que coinciden en todas las facturas. Un vacío o una diferencia no se propone. */
export function seleccionComun(filas: Record<string, string>[]): Record<string, string> {
  if (filas.length === 0) return {};
  const ids = new Set(filas.flatMap((fila) => Object.keys(fila)));
  const comun: Record<string, string> = {};
  for (const id of ids) {
    const valor = filas[0]?.[id] ?? "";
    if (!valor) continue;
    if (filas.every((fila) => (fila[id] ?? "") === valor)) comun[id] = valor;
  }
  return comun;
}

/**
 * En "todas", solo las variables que el usuario tocó reemplazan lo que ya trae la factura.
 * "Sin valor" en una variable tocada la limpia. En "cada", manda la selección de esa factura.
 */
export function clasesParaFila(input: {
  modo: ModoClasificacionCobro;
  comunes: Record<string, string>;
  tocadas: readonly string[];
  propias: Record<string, string>;
}): Record<string, string> {
  if (input.modo === "cada") return { ...input.propias };
  const next = { ...input.propias };
  for (const id of input.tocadas) {
    const valor = input.comunes[id]?.trim() ?? "";
    if (valor) next[id] = valor;
    else delete next[id];
  }
  return next;
}

export function clasesCambiaron(
  antes: Record<string, string>,
  despues: Record<string, string>,
): boolean {
  const ids = new Set([...Object.keys(antes), ...Object.keys(despues)]);
  for (const id of ids) {
    if ((antes[id] ?? "") !== (despues[id] ?? "")) return true;
  }
  return false;
}

/** Lo que se muestra en el formulario compartido: coincidencias, pisadas por lo que el usuario eligió. */
export function seleccionCompartidaVisible(
  filas: Record<string, string>[],
  comunes: Record<string, string>,
  tocadas: readonly string[],
): Record<string, string> {
  const next = seleccionComun(filas);
  for (const id of tocadas) {
    const valor = comunes[id]?.trim() ?? "";
    if (valor) next[id] = valor;
    else delete next[id];
  }
  return next;
}
