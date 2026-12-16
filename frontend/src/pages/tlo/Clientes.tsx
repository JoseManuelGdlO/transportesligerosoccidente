import { useCallback, useEffect, useMemo, useState } from "react";
import { useCatalogs } from "@/context/TloContext";
import { ClientFormFields } from "@/components/tlo/ClientFormFields";
import { ClientUbicacionDialog, emptyClientUbicacionForm } from "@/components/tlo/ClientUbicacionDialog";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, Pencil, Search, Trash2 } from "lucide-react";
import type { Client, ClientUbicacion } from "@/types/tlo";
import { sublocationLabel } from "@/lib/groupClientUbicaciones";
import { deleteClientUbicacion, fetchClientUbicaciones } from "@/lib/tloApi";
import { hasApiConfigured } from "@/lib/api";
import {
  CLIENT_FORM_DOMICILIO_REQUIRED_TOAST,
  CLIENT_FORM_REQUIRED_TOAST,
  hasFormErrors,
  validateClientForm,
  type ClientFormErrors,
} from "@/lib/validateClientForm";
import { toast } from "sonner";
import { TableBodySkeleton } from "@/components/tlo/PageLoading";

const empty: Client = {
  id: "",
  razon_social: "",
  rfc: "",
  contacto: "",
  telefono: "",
  pais: "MEX",
  estatus: "activo",
};

export default function Clientes() {
  const { clients, upsertClient, clientsReady } = useCatalogs(["clients"]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Client>(empty);
  const [fieldErrors, setFieldErrors] = useState<ClientFormErrors>({});
  const [saving, setSaving] = useState(false);
  const [ubicaciones, setUbicaciones] = useState<ClientUbicacion[]>([]);
  const [ubicOpen, setUbicOpen] = useState(false);
  const [ubicInitialValues, setUbicInitialValues] = useState<
    Partial<Omit<ClientUbicacion, "id" | "client_id">>
  >({});
  const [editingUbicId, setEditingUbicId] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((c) =>
      [c.razon_social, c.rfc, c.contacto, c.alias]
        .filter((v): v is string => Boolean(v && v.trim()))
        .some((v) => v.toLowerCase().includes(q)),
    );
  }, [clients, search]);

  const loadUbicaciones = useCallback(async (clientId: string) => {
    try {
      const rows = await fetchClientUbicaciones(clientId);
      setUbicaciones(rows);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al cargar ubicaciones");
    }
  }, []);

  useEffect(() => {
    if (form.id) void loadUbicaciones(form.id);
    else setUbicaciones([]);
  }, [form.id, loadUbicaciones]);

  const clearClientFieldError = (field: keyof ClientFormErrors) => {
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleClientDialogOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) setFieldErrors({});
  };

  const openClientDialog = (client?: Client) => {
    setFieldErrors({});
    if (client) setForm(client);
    else setForm({ ...empty, id: "" });
    setOpen(true);
  };

  const save = async () => {
    const isEditing = !!form.id;
    const errors = validateClientForm(form, { requireDomicilio: isEditing });
    setFieldErrors(errors);
    if (hasFormErrors(errors)) {
      toast.error(
        errors.pais || errors.estado || errors.cp
          ? CLIENT_FORM_DOMICILIO_REQUIRED_TOAST
          : CLIENT_FORM_REQUIRED_TOAST,
      );
      return;
    }
    setSaving(true);
    try {
      await upsertClient(form);
      toast.success(form.id ? "Cliente actualizado" : "Cliente registrado");
      setOpen(false);
      setFieldErrors({});
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al guardar cliente");
    } finally {
      setSaving(false);
    }
  };

  const openUbicDialog = (row?: ClientUbicacion) => {
    if (row) {
      setEditingUbicId(row.id);
      setUbicInitialValues({
        nombre: row.nombre,
        rfc: row.rfc,
        razon_social: row.razon_social,
        tipo: row.tipo,
        calle: row.calle,
        numero_exterior: row.numero_exterior,
        numero_interior: row.numero_interior,
        colonia: row.colonia,
        localidad: row.localidad,
        municipio: row.municipio,
        estado: row.estado,
        cp: row.cp,
        pais: row.pais ?? "MEX",
        estatus: row.estatus ?? "activo",
      });
    } else {
      setEditingUbicId(null);
      setUbicInitialValues(emptyClientUbicacionForm());
    }
    setUbicOpen(true);
  };

  const removeUbicacion = async (id: string) => {
    if (!form.id) return;
    try {
      await deleteClientUbicacion(form.id, id);
      toast.success("Ubicación eliminada");
      await loadUbicaciones(form.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al eliminar");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex-1 min-w-[200px]">
          <Label htmlFor="clientes-buscar" className="sr-only">
            Buscar clientes
          </Label>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="clientes-buscar"
              placeholder="Buscar por razón social, alias, RFC o contacto…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
              aria-label="Buscar clientes"
            />
          </div>
          <p className="text-sm text-muted-foreground mt-2">
            {search.trim()
              ? `${filteredClients.length} de ${clients.length} clientes`
              : `${clients.length} clientes registrados`}
          </p>
        </div>
        <Button
          onClick={() => openClientDialog()}
          className="bg-primary text-primary-foreground hover:bg-primary-glow"
        >
          <Plus className="h-4 w-4 mr-2" /> Nuevo cliente
        </Button>
      </div>
      <Card className="tlo-shadow-md overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="bg-secondary/50">
              <TableHead>Razón social</TableHead>
              <TableHead>Alias</TableHead>
              <TableHead>RFC</TableHead>
              <TableHead>CP</TableHead>
              <TableHead>Estatus</TableHead>
              <TableHead>Contacto</TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {hasApiConfigured() && !clientsReady ? (
              <TableBodySkeleton cols={7} />
            ) : filteredClients.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                  {search.trim() ? "Ningún cliente coincide con el filtro" : "Sin clientes registrados"}
                </TableCell>
              </TableRow>
            ) : null}
            {filteredClients.map((c) => (
              <TableRow key={c.id} className="hover:bg-muted/30">
                <TableCell className="font-medium">{c.razon_social}</TableCell>
                <TableCell>{c.alias?.trim() || "—"}</TableCell>
                <TableCell className="font-mono text-sm">{c.rfc}</TableCell>
                <TableCell className="font-mono text-sm">{c.cp || "—"}</TableCell>
                <TableCell className="capitalize">{c.estatus ?? "activo"}</TableCell>
                <TableCell>{c.contacto}</TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="sm" onClick={() => openClientDialog(c)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Dialog open={open} onOpenChange={handleClientDialogOpenChange}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form.id ? "Editar cliente" : "Nuevo cliente"}</DialogTitle>
          </DialogHeader>
          <Tabs defaultValue="datos">
            <TabsList>
              <TabsTrigger value="datos">Datos</TabsTrigger>
              <TabsTrigger value="ubicaciones" disabled={!form.id}>
                Ubicaciones
              </TabsTrigger>
            </TabsList>
            <TabsContent value="datos" className="pt-4">
              <ClientFormFields
                form={form}
                isEditing={!!form.id}
                onChange={(patch) => setForm({ ...form, ...patch })}
                fieldErrors={fieldErrors}
                onClearError={clearClientFieldError}
              />
            </TabsContent>
            <TabsContent value="ubicaciones" className="space-y-3 pt-4">
              {!form.id ? (
                <p className="text-sm text-muted-foreground">Guarda el cliente para administrar ubicaciones.</p>
              ) : (
                <>
                  <div className="flex justify-end">
                    <Button size="sm" onClick={() => openUbicDialog()}>
                      <Plus className="h-4 w-4 mr-1" /> Nueva ubicación
                    </Button>
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Nombre</TableHead>
                        <TableHead>Domicilio</TableHead>
                        <TableHead>RFC</TableHead>
                        <TableHead>Razón social</TableHead>
                        <TableHead>Tipo</TableHead>
                        <TableHead>CP</TableHead>
                        <TableHead></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ubicaciones.map((u) => (
                        <TableRow key={u.id}>
                          <TableCell>{u.nombre}</TableCell>
                          <TableCell>{sublocationLabel(u)}</TableCell>
                          <TableCell className="font-mono text-sm">{u.rfc || "—"}</TableCell>
                          <TableCell>{u.razon_social || "—"}</TableCell>
                          <TableCell>{u.tipo}</TableCell>
                          <TableCell className="font-mono text-sm">{u.cp || "—"}</TableCell>
                          <TableCell className="text-right space-x-1">
                            <Button variant="ghost" size="sm" onClick={() => openUbicDialog(u)}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => void removeUbicacion(u.id)}>
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </>
              )}
            </TabsContent>
          </Tabs>
          <DialogFooter>
            <Button variant="outline" onClick={() => handleClientDialogOpenChange(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button
              onClick={() => void save()}
              disabled={saving}
              className="bg-primary text-primary-foreground hover:bg-primary-glow"
            >
              {saving ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {form.id ? (
        <ClientUbicacionDialog
          open={ubicOpen}
          onOpenChange={setUbicOpen}
          clientId={form.id}
          initialValues={ubicInitialValues}
          editingId={editingUbicId}
          onSaved={() => void loadUbicaciones(form.id)}
        />
      ) : null}
    </div>
  );
}
