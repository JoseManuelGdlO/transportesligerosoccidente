import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { upsertSupplierApi } from "@/lib/tloApi";
import type { Supplier } from "@/types/tlo";
import { toast } from "sonner";

const SAT_RFC = /^[A-Z&Ñ]{3,4}[0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])[A-Z0-9]{2}[0-9A]$/;

const emptyForm = (): Supplier => ({
  id: "",
  razon_social: "",
  estatus: "activo",
});

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (supplier: Supplier) => void;
};

export function SupplierCreateDialog({ open, onOpenChange, onCreated }: Props) {
  const [form, setForm] = useState<Supplier>(emptyForm);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setForm(emptyForm());
  }, [open]);

  const save = async () => {
    if (!form.razon_social.trim()) {
      toast.error("La razón social es requerida");
      return;
    }
    const rfc = (form.rfc ?? "").trim().toUpperCase();
    if (!rfc) {
      toast.error("El RFC es obligatorio");
      return;
    }
    if (!SAT_RFC.test(rfc)) {
      toast.error("El RFC no cumple el formato SAT");
      return;
    }
    setSaving(true);
    try {
      const created = await upsertSupplierApi({ ...form, razon_social: form.razon_social.trim(), rfc });
      toast.success("Proveedor registrado");
      onCreated(created);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nuevo proveedor</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Razón social</Label>
            <Input
              value={form.razon_social}
              onChange={(e) => setForm({ ...form, razon_social: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>RFC *</Label>
              <Input
                value={form.rfc ?? ""}
                onChange={(e) => setForm({ ...form, rfc: e.target.value.toUpperCase() })}
                placeholder="XAXX010101000"
              />
            </div>
            <div>
              <Label>Días de crédito</Label>
              <Input
                type="number"
                min={0}
                value={form.dias_credito ?? ""}
                placeholder="No especificado"
                onChange={(e) =>
                  setForm({
                    ...form,
                    dias_credito: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
            </div>
            <div>
              <Label>Contacto</Label>
              <Input
                value={form.contacto ?? ""}
                onChange={(e) => setForm({ ...form, contacto: e.target.value })}
              />
            </div>
            <div>
              <Label>Teléfono</Label>
              <Input
                value={form.telefono ?? ""}
                onChange={(e) => setForm({ ...form, telefono: e.target.value })}
              />
            </div>
            <div>
              <Label>Email</Label>
              <Input
                value={form.email ?? ""}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div>
              <Label>Estatus</Label>
              <Select
                value={form.estatus ?? "activo"}
                onValueChange={(v) => setForm({ ...form, estatus: v as "activo" | "inactivo" })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="activo">Activo</SelectItem>
                  <SelectItem value="inactivo">Inactivo</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label>Observaciones</Label>
            <Textarea
              value={form.observaciones ?? ""}
              onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? "Guardando…" : "Guardar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
