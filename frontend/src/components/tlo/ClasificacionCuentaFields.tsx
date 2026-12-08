import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { AccountClassVariable, AccountClassification } from "@/types/tlo";

const SIN_VALOR = "__none__";

export function seleccionClasificacion(
  catalogo: AccountClassVariable[],
  asignadas: AccountClassification[] | undefined,
): Record<string, string> {
  const activas = new Set(
    catalogo.filter((variable) => variable.estatus !== "inactivo").map((variable) => variable.id),
  );
  const seleccion: Record<string, string> = {};
  for (const row of asignadas ?? []) {
    if (activas.has(row.variable_id)) seleccion[row.variable_id] = row.valor_id;
  }
  return seleccion;
}

export function clasificacionesParaGuardar(
  catalogo: AccountClassVariable[],
  seleccion: Record<string, string>,
): { variable_id: string; valor_id: string | null }[] {
  return catalogo
    .filter((variable) => variable.estatus !== "inactivo")
    .map((variable) => ({
      variable_id: variable.id,
      valor_id: seleccion[variable.id] || null,
    }));
}

function nombreValor(nombre: string, estatus: string): string {
  return estatus === "inactivo" ? `${nombre} (inactivo)` : nombre;
}

export function ClasificacionCuentaFields({
  catalogo,
  seleccion,
  onChange,
  asignadas,
  editable,
}: {
  catalogo: AccountClassVariable[];
  seleccion: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  asignadas: AccountClassification[];
  editable: boolean;
}) {
  const activas = catalogo
    .filter((variable) => variable.estatus !== "inactivo")
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
  const inactivas = asignadas.filter((row) => row.variable_estatus === "inactivo");
  const lectura = editable ? inactivas : asignadas;

  if (!editable && lectura.length === 0) return null;
  if (editable && activas.length === 0 && inactivas.length === 0) return null;

  return (
    <div className="space-y-3">
      {editable
        ? activas.map((variable) => {
            const actual = seleccion[variable.id] ?? "";
            const opciones = variable.valores
              .filter((valor) => valor.estatus !== "inactivo" || valor.id === actual)
              .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
            return (
              <div key={variable.id}>
                <Label>{variable.nombre}</Label>
                <Select
                  value={actual || SIN_VALOR}
                  onValueChange={(value) =>
                    onChange({ ...seleccion, [variable.id]: value === SIN_VALOR ? "" : value })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Sin valor" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SIN_VALOR}>Sin valor</SelectItem>
                    {opciones.map((valor) => (
                      <SelectItem key={valor.id} value={valor.id}>
                        {nombreValor(valor.nombre, valor.estatus)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            );
          })
        : null}
      {lectura.length > 0 ? (
        <div className="space-y-1 text-sm">
          {lectura.map((row) => (
            <p key={`${row.variable_id}:${row.valor_id}`} className="text-muted-foreground">
              {row.variable_estatus === "inactivo"
                ? `Variable inactiva: ${row.variable_nombre} = ${row.valor_nombre}`
                : `${row.variable_nombre}: ${nombreValor(row.valor_nombre, row.valor_estatus)}`}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
