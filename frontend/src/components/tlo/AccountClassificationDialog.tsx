import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  createAccountClassValue,
  createAccountClassVariable,
  deleteAccountClassValue,
  deleteAccountClassVariable,
  fetchAccountClassifications,
  patchAccountClassValue,
  patchAccountClassVariable,
} from "@/lib/tloApi";
import type { AccountClassValue, AccountClassVariable } from "@/types/tlo";
import { toast } from "sonner";

function ordenar(rows: AccountClassVariable[]): AccountClassVariable[] {
  return [...rows].sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
}

export function AccountClassificationDialog({
  open,
  onOpenChange,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}) {
  const [variables, setVariables] = useState<AccountClassVariable[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nombreVariable, setNombreVariable] = useState("");
  const [draftNombre, setDraftNombre] = useState("");
  const [nombreValor, setNombreValor] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [editandoValor, setEditandoValor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selected = variables.find((variable) => variable.id === selectedId) ?? null;

  const recargar = async (preferId?: string) => {
    const rows = ordenar(await fetchAccountClassifications());
    setVariables(rows);
    setSelectedId((prev) => {
      const id = preferId ?? prev;
      return rows.some((row) => row.id === id) ? id : (rows[0]?.id ?? null);
    });
    onChanged();
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetchAccountClassifications()
      .then((rows) => {
        if (cancelled) return;
        const ordered = ordenar(rows);
        setVariables(ordered);
        setSelectedId(ordered[0]?.id ?? null);
      })
      .catch((e) => {
        if (!cancelled) toast.error(e instanceof Error ? e.message : "No se pudo cargar la clasificación");
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    setDraftNombre(selected?.nombre ?? "");
    setNombreValor("");
    setDescripcion("");
    setEditandoValor(null);
  }, [selected?.id, selected?.nombre]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar la clasificación");
    } finally {
      setBusy(false);
    }
  };

  const guardarValor = () => {
    if (!selected) return;
    const nombre = nombreValor.trim();
    if (!nombre) {
      toast.error("El valor es requerido");
      return;
    }
    void run(async () => {
      if (editandoValor) {
        await patchAccountClassValue(editandoValor, {
          nombre,
          descripcion: descripcion.trim() || null,
        });
      } else {
        await createAccountClassValue(selected.id, {
          nombre,
          descripcion: descripcion.trim() || null,
        });
      }
      setNombreValor("");
      setDescripcion("");
      setEditandoValor(null);
      await recargar(selected.id);
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Clasificación</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-[220px_1fr]">
          <div className="space-y-3">
            <div className="space-y-2">
              <Label>Nueva variable</Label>
              <Input
                value={nombreVariable}
                onChange={(e) => setNombreVariable(e.target.value)}
                placeholder="Cuenta bancaria"
              />
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => {
                  const nombre = nombreVariable.trim();
                  if (!nombre) {
                    toast.error("El nombre es requerido");
                    return;
                  }
                  void run(async () => {
                    const creada = await createAccountClassVariable(nombre);
                    setNombreVariable("");
                    await recargar(creada.id);
                  });
                }}
              >
                Agregar
              </Button>
            </div>
            <div className="space-y-1">
              {variables.length === 0 ? (
                <p className="text-sm text-muted-foreground">Todavía no hay variables.</p>
              ) : (
                variables.map((variable) => (
                  <button
                    key={variable.id}
                    type="button"
                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm ${
                      variable.id === selectedId ? "bg-accent" : "hover:bg-accent/60"
                    }`}
                    onClick={() => setSelectedId(variable.id)}
                  >
                    <span className="min-w-0 truncate">{variable.nombre}</span>
                    {variable.estatus === "inactivo" ? (
                      <span className="ml-2 shrink-0 text-xs text-muted-foreground">inactiva</span>
                    ) : null}
                  </button>
                ))
              )}
            </div>
          </div>
          <div className="space-y-3">
            {selected ? (
              <>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <Label>Variable</Label>
                    <Input value={draftNombre} onChange={(e) => setDraftNombre(e.target.value)} />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await patchAccountClassVariable(selected.id, { nombre: draftNombre });
                        await recargar(selected.id);
                      })
                    }
                  >
                    Renombrar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await patchAccountClassVariable(selected.id, {
                          estatus: selected.estatus === "inactivo" ? "activo" : "inactivo",
                        });
                        await recargar(selected.id);
                      })
                    }
                  >
                    {selected.estatus === "inactivo" ? "Activar" : "Desactivar"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await deleteAccountClassVariable(selected.id);
                        await recargar();
                      })
                    }
                  >
                    Eliminar
                  </Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <div>
                    <Label>Valor</Label>
                    <Input value={nombreValor} onChange={(e) => setNombreValor(e.target.value)} placeholder="BBVA" />
                  </div>
                  <div>
                    <Label>Descripción</Label>
                    <Input
                      value={descripcion}
                      onChange={(e) => setDescripcion(e.target.value)}
                      placeholder="Para quien administra el catálogo"
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" disabled={busy} onClick={guardarValor}>
                      {editandoValor ? "Guardar" : "Agregar"}
                    </Button>
                    {editandoValor ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditandoValor(null);
                          setNombreValor("");
                          setDescripcion("");
                        }}
                      >
                        Cancelar
                      </Button>
                    ) : null}
                  </div>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Valor</TableHead>
                      <TableHead>Descripción</TableHead>
                      <TableHead className="w-[220px]" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selected.valores.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={3} className="text-muted-foreground">
                          Esta variable todavía no tiene valores.
                        </TableCell>
                      </TableRow>
                    ) : (
                      [...selected.valores]
                        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }))
                        .map((valor) => (
                          <ValorRow
                            key={valor.id}
                            valor={valor}
                            busy={busy}
                            onEdit={() => {
                              setEditandoValor(valor.id);
                              setNombreValor(valor.nombre);
                              setDescripcion(valor.descripcion ?? "");
                            }}
                            onToggle={() =>
                              void run(async () => {
                                await patchAccountClassValue(valor.id, {
                                  estatus: valor.estatus === "inactivo" ? "activo" : "inactivo",
                                });
                                await recargar(selected.id);
                              })
                            }
                            onDelete={() =>
                              void run(async () => {
                                await deleteAccountClassValue(valor.id);
                                await recargar(selected.id);
                              })
                            }
                          />
                        ))
                    )}
                  </TableBody>
                </Table>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Crea una variable para definir sus valores.</p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ValorRow({
  valor,
  busy,
  onEdit,
  onToggle,
  onDelete,
}: {
  valor: AccountClassValue;
  busy: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  return (
    <TableRow>
      <TableCell>
        {valor.nombre}
        {valor.estatus === "inactivo" ? (
          <span className="ml-2 text-xs text-muted-foreground">inactivo</span>
        ) : null}
      </TableCell>
      <TableCell className="text-muted-foreground">{valor.descripcion || "—"}</TableCell>
      <TableCell>
        <div className="flex flex-wrap justify-end gap-1">
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onEdit}>
            Editar
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onToggle}>
            {valor.estatus === "inactivo" ? "Activar" : "Desactivar"}
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onDelete}>
            Eliminar
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}
