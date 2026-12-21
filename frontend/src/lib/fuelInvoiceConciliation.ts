function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function roundMoney6(n: number): number {
  return Number(n.toFixed(6));
}

export type ConciliacionCuadre = {
  totalSeleccionado: number;
  restante: number;
  puedeConciliar: boolean;
};

export function cuadreFactura(totalFactura: number, importes: number[]): ConciliacionCuadre {
  const totalSeleccionado = roundMoney6(importes.reduce((sum, importe) => sum + roundMoney6(importe), 0));
  const total = roundMoney6(totalFactura);
  const restante = roundMoney6(total - totalSeleccionado);
  return {
    totalSeleccionado,
    restante,
    puedeConciliar: importes.length > 0 && restante === 0 && totalSeleccionado === total,
  };
}

export function totalesCoinciden(subtotal: number, iva: number, total: number): boolean {
  return roundMoney6(roundMoney6(subtotal) + roundMoney6(iva)) === roundMoney6(total);
}

export function costosDeViajesCoinciden(importeTicket: number, costos: number[]): boolean {
  const suma = roundMoney(costos.reduce((sum, costo) => sum + roundMoney(costo), 0));
  return suma === roundMoney(importeTicket);
}

export function siguienteFolioGastos(foliosExistentes: string[]): string {
  let max = 0;
  for (const folio of foliosExistentes) {
    const match = /^A-(\d+)$/.exec(folio);
    if (!match) continue;
    max = Math.max(max, Number(match[1]));
  }
  return `A-${max + 1}`;
}
