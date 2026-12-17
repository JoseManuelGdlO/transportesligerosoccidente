import { useEffect, useRef, useState } from "react";
import { useCatalogs } from "@/context/TloContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { fmtDate, fmtMXNDecimal, fmtNumber } from "@/lib/format";
import { totalesCoinciden } from "@/lib/fuelInvoiceConciliation";
import {
  conciliateFuelInvoice,
  createFuelInvoice,
  downloadFuelInvoiceGastosPdf,
  fetchEligibleFuelTickets,
  fetchFuelInvoice,
  fetchFuelInvoices,
  fetchSuppliers,
  setFuelInvoiceTickets,
  updateFuelInvoice,
  type FuelInvoiceDraftBody,
} from "@/lib/tloApi";
import type { FuelInvoiceDetail, FuelInvoiceListItem, FuelInvoiceTicketRow, Supplier } from "@/types/tlo";
import { toast } from "sonner";
import { TableBodySkeleton } from "@/components/tlo/PageLoading";

const SIN_PROVEEDOR = "__none__";

type DraftForm = {
  supplier_id: string;
  folio_proveedor: string;
  descripcion: string;
  fecha_emision: string;
  fecha_vencimiento: string;
  subtotal: number;
  iva: number;
  total: number;
  proveedor_domicilio: string;
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function emptyDraft(): DraftForm {
  return {
    supplier_id: "",
    folio_proveedor: "",
    descripcion: "DIESEL",
    fecha_emision: todayIso(),
    fecha_vencimiento: "",
    subtotal: 0,
    iva: 0,
    total: 0,
    proveedor_domicilio: "",
  };
}

function draftFromDetail(row: FuelInvoiceDetail): DraftForm {
  return {
    supplier_id: row.supplier_id,
    folio_proveedor: row.folio_proveedor,
    descripcion: row.descripcion || "DIESEL",
    fecha_emision: row.fecha_emision.slice(0, 10),
    fecha_vencimiento: row.fecha_vencimiento?.slice(0, 10) ?? "",
    subtotal: Number(row.subtotal) || 0,
    iva: Number(row.iva) || 0,
    total: Number(row.total) || 0,
    proveedor_domicilio: row.proveedor_domicilio ?? "",
  };
}

function toBody(form: DraftForm): FuelInvoiceDraftBody {
  return {
    supplier_id: form.supplier_id,
    folio_proveedor: form.folio_proveedor.trim(),
    descripcion: form.descripcion.trim() || "DIESEL",
    fecha_emision: form.fecha_emision,
    fecha_vencimiento: form.fecha_vencimiento.trim() || null,
    subtotal: Number(form.subtotal) || 0,
    iva: Number(form.iva) || 0,
    total: Number(form.total) || 0,
    proveedor_domicilio: form.proveedor_domicilio.trim() || null,
  };
}

function draftError(body: FuelInvoiceDraftBody): string | null {
  if (!body.supplier_id) return "Elige un proveedor";
  if (!body.folio_proveedor) return "El folio del proveedor es obligatorio";
  if (!body.fecha_emision) return "La fecha de emisión es obligatoria";
  if (!totalesCoinciden(body.subtotal, body.iva, body.total)) {
    return "El subtotal más el IVA debe ser igual al total";
  }
  return null;
}

function errorMessage(e: unknown, fallback: string): string {
  return e instanceof Error ? e.message : fallback;
}

type Props = { canCreate: boolean };

export function FuelInvoicesTab({ canCreate }: Props) {
  const { trucks } = useCatalogs(["trucks"]);
  const activeTrucks = trucks.filter((t) => t.estatus !== "baja");

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [invoices, setInvoices] = useState<FuelInvoiceListItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const detailRequestRef = useRef(0);
  const eligibleRequestRef = useRef(0);
  const [detail, setDetail] = useState<FuelInvoiceDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [eligible, setEligible] = useState<FuelInvoiceTicketRow[]>([]);
  const [loadingEligible, setLoadingEligible] = useState(false);
  const [createForm, setCreateForm] = useState<DraftForm>(emptyDraft);
  const [draft, setDraft] = useState<DraftForm>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);
  const [conciliating, setConciliating] = useState(false);

  const [truckId, setTruckId] = useState("all");
  const [folio, setFolio] = useState("");
  const [inicio, setInicio] = useState("");
  const [fin, setFin] = useState("");

  useEffect(() => {
    let active = true;
    void fetchSuppliers()
      .then((rows) => {
        if (active) setSuppliers(rows);
      })
      .catch((e) => {
        if (active) toast.error(errorMessage(e, "No se pudieron cargar los proveedores"));
      });
    return () => {
      active = false;
    };
  }, []);

  const loadList = async () => {
    setLoadingList(true);
    try {
      setInvoices(await fetchFuelInvoices());
    } catch (e) {
      toast.error(errorMessage(e, "No se pudieron cargar las facturas"));
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    void loadList();
  }, []);

  const loadEligible = async (invoiceId: string) => {
    const request = ++eligibleRequestRef.current;
    setLoadingEligible(true);
    try {
      const rows = await fetchEligibleFuelTickets(invoiceId, {
        truck_id: truckId !== "all" ? truckId : undefined,
        folio: folio.trim() || undefined,
        inicio: inicio || undefined,
        fin: fin || undefined,
      });
      if (request !== eligibleRequestRef.current || selectedIdRef.current !== invoiceId) return;
      setEligible(rows);
    } catch (e) {
      if (request !== eligibleRequestRef.current || selectedIdRef.current !== invoiceId) return;
      toast.error(errorMessage(e, "No se pudieron cargar los folios"));
    } finally {
      if (request === eligibleRequestRef.current) setLoadingEligible(false);
    }
  };

  const openInvoice = async (id: string) => {
    const request = ++detailRequestRef.current;
    eligibleRequestRef.current += 1;
    selectedIdRef.current = id;
    setSelectedId(id);
    setDetail(null);
    setEligible([]);
    setLoadingDetail(true);
    try {
      const row = await fetchFuelInvoice(id);
      if (request !== detailRequestRef.current || selectedIdRef.current !== id) return;
      setDetail(row);
      setDraft(draftFromDetail(row));
      setLoadingDetail(false);
      if (row.estatus === "borrador") await loadEligible(id);
    } catch (e) {
      if (request !== detailRequestRef.current || selectedIdRef.current !== id) return;
      toast.error(errorMessage(e, "No se pudo abrir la factura"));
      selectedIdRef.current = null;
      setSelectedId(null);
    } finally {
      if (request === detailRequestRef.current) setLoadingDetail(false);
    }
  };

  const closeDetail = () => {
    detailRequestRef.current += 1;
    eligibleRequestRef.current += 1;
    selectedIdRef.current = null;
    setSelectedId(null);
    setDetail(null);
    setEligible([]);
    void loadList();
  };

  const remember = (row: FuelInvoiceDetail) => {
    setDetail(row);
    setDraft(draftFromDetail(row));
    setInvoices((prev) => {
      const rest = prev.filter((item) => item.id !== row.id);
      return [row, ...rest];
    });
  };

  const saveNew = async () => {
    const body = toBody(createForm);
    const problem = draftError(body);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      const created = await createFuelInvoice(body);
      toast.success("Factura registrada");
      setCreateForm(emptyDraft());
      remember(created);
      selectedIdRef.current = created.id;
      setSelectedId(created.id);
      await loadEligible(created.id);
    } catch (e) {
      toast.error(errorMessage(e, "No se pudo crear la factura"));
    } finally {
      setSaving(false);
    }
  };

  const saveHeader = async () => {
    if (!detail) return;
    const body = toBody(draft);
    const problem = draftError(body);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      const next = await updateFuelInvoice(detail.id, body);
      toast.success("Factura actualizada");
      remember(next);
      if (next.estatus === "borrador") await loadEligible(next.id);
    } catch (e) {
      toast.error(errorMessage(e, "No se pudo guardar la factura"));
    } finally {
      setSaving(false);
    }
  };

  const addTicket = async (ticketId: string) => {
    if (!detail || !canCreate) return;
    setBusyTicketId(ticketId);
    try {
      const ids = detail.seleccionados.map((row) => row.fuel_ticket_id);
      const next = await setFuelInvoiceTickets(detail.id, [...ids, ticketId]);
      remember(next);
      await loadEligible(detail.id);
    } catch (e) {
      toast.error(errorMessage(e, "No se pudo agregar el folio"));
    } finally {
      setBusyTicketId(null);
    }
  };

  const removeTicket = async (ticketId: string) => {
    if (!detail || !canCreate) return;
    setBusyTicketId(ticketId);
    try {
      const ids = detail.seleccionados
        .map((row) => row.fuel_ticket_id)
        .filter((id) => id !== ticketId);
      const next = await setFuelInvoiceTickets(detail.id, ids);
      remember(next);
      await loadEligible(detail.id);
    } catch (e) {
      toast.error(errorMessage(e, "No se pudo quitar el folio"));
    } finally {
      setBusyTicketId(null);
    }
  };

  const conciliar = async () => {
    if (!detail || !detail.cuadre.puedeConciliar || !canCreate) return;
    setConciliating(true);
    try {
      const next = await conciliateFuelInvoice(detail.id);
      remember(next);
      setEligible([]);
      toast.success("Factura conciliada");
      try {
        await downloadFuelInvoiceGastosPdf(next.id, next.folio_gastos ?? "");
      } catch (e) {
        toast.error(errorMessage(e, "No se pudo descargar el PDF"));
      }
    } catch (e) {
      toast.error(errorMessage(e, "No se pudo conciliar la factura"));
    } finally {
      setConciliating(false);
    }
  };

  const downloadPdf = async () => {
    if (!detail) return;
    try {
      await downloadFuelInvoiceGastosPdf(detail.id, detail.folio_gastos ?? "");
    } catch (e) {
      toast.error(errorMessage(e, "No se pudo descargar el PDF"));
    }
  };

  const fields = (
    <InvoiceFields
      form={draft}
      suppliers={suppliers}
      disabled={saving}
      onChange={setDraft}
    />
  );

  if (selectedId) {
    const borrador = detail?.estatus === "borrador";
    const editable = Boolean(borrador && canCreate);
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={closeDetail}>
            Volver
          </Button>
          {detail?.estatus === "conciliada" && (
            <Button variant="outline" size="sm" onClick={() => void downloadPdf()}>
              Descargar Factura Ticket Gastos
            </Button>
          )}
        </div>

        {loadingDetail || !detail ? (
          <Card className="p-4 text-sm text-muted-foreground">Cargando factura…</Card>
        ) : (
          <>
            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">Factura {detail.folio_proveedor}</h3>
                <Badge variant={detail.estatus === "conciliada" ? "secondary" : "outline"}>
                  {detail.estatus === "conciliada" ? "Conciliada" : "Borrador"}
                </Badge>
                {detail.folio_gastos && (
                  <span className="text-sm text-muted-foreground">Folio de gastos {detail.folio_gastos}</span>
                )}
              </div>
              {editable ? (
                <>
                  {fields}
                  <Button onClick={() => void saveHeader()} disabled={saving}>
                    {saving ? "Guardando…" : "Guardar"}
                  </Button>
                </>
              ) : (
                <InvoiceSummary detail={detail} />
              )}
            </Card>

            {borrador && (
              <Card className="p-4 space-y-3">
                <div className="flex flex-wrap gap-3 items-end">
                  <div className="space-y-1 min-w-[160px]">
                    <Label className="text-xs text-muted-foreground">Unidad</Label>
                    <Select value={truckId} onValueChange={setTruckId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Todas" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas las unidades</SelectItem>
                        {activeTrucks.map((truck) => (
                          <SelectItem key={truck.id} value={truck.id}>
                            {truck.numero_economico} — {truck.placas}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Folio</Label>
                    <Input value={folio} onChange={(e) => setFolio(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Desde</Label>
                    <Input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Hasta</Label>
                    <Input type="date" value={fin} onChange={(e) => setFin(e.target.value)} />
                  </div>
                  <Button variant="secondary" onClick={() => void loadEligible(detail.id)} disabled={loadingEligible}>
                    Buscar
                  </Button>
                </div>
                <TicketTable
                  rows={eligible}
                  loading={loadingEligible}
                  empty="Sin folios elegibles"
                  actionLabel="Agregar"
                  busyId={busyTicketId}
                  actionsDisabled={conciliating}
                  onAction={editable ? (id) => void addTicket(id) : undefined}
                />
              </Card>
            )}

            <Card className="overflow-hidden">
              <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-semibold">Seleccionados</h3>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <p>
                    <span className="text-muted-foreground">Total </span>
                    <span className="font-semibold text-destructive">
                      {fmtMXNDecimal(detail.cuadre.totalSeleccionado)}
                    </span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">Restante </span>
                    <span className="font-semibold text-success">{fmtMXNDecimal(detail.cuadre.restante)}</span>
                  </p>
                  {borrador && (
                    <Button
                      disabled={!detail.cuadre.puedeConciliar || !canCreate || conciliating || busyTicketId != null}
                      onClick={() => void conciliar()}
                    >
                      {conciliating ? "Conciliando…" : "Conciliar"}
                    </Button>
                  )}
                </div>
              </div>
              <TicketTable
                rows={detail.seleccionados}
                loading={false}
                empty="Esta factura no tiene folios"
                actionLabel="Quitar"
                busyId={busyTicketId}
                actionsDisabled={conciliating}
                onAction={editable ? (id) => void removeTicket(id) : undefined}
              />
            </Card>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="bg-secondary/50">
              <TableHead>Folio proveedor</TableHead>
              <TableHead>Proveedor</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Estatus</TableHead>
              <TableHead>Folio de gastos</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loadingList ? (
              <TableBodySkeleton cols={5} />
            ) : invoices.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                  Sin facturas
                </TableCell>
              </TableRow>
            ) : (
              invoices.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Button
                      variant="link"
                      className="px-0 h-auto font-mono"
                      onClick={() => void openInvoice(row.id)}
                    >
                      {row.folio_proveedor}
                    </Button>
                  </TableCell>
                  <TableCell>{row.proveedor_nombre || "—"}</TableCell>
                  <TableCell className="text-right">{fmtMXNDecimal(row.total)}</TableCell>
                  <TableCell>
                    <Badge variant={row.estatus === "conciliada" ? "secondary" : "outline"}>
                      {row.estatus === "conciliada" ? "Conciliada" : "Borrador"}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono">{row.folio_gastos ?? "—"}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>

      {canCreate && (
        <Card className="p-4 space-y-3">
          <h3 className="font-semibold">Nueva factura</h3>
          <InvoiceFields
            form={createForm}
            suppliers={suppliers}
            disabled={saving}
            onChange={setCreateForm}
          />
          <Button onClick={() => void saveNew()} disabled={saving}>
            {saving ? "Guardando…" : "Crear factura"}
          </Button>
        </Card>
      )}
    </div>
  );
}

function InvoiceFields({
  form,
  suppliers,
  disabled,
  onChange,
}: {
  form: DraftForm;
  suppliers: Supplier[];
  disabled: boolean;
  onChange: (next: DraftForm) => void;
}) {
  const set = (patch: Partial<DraftForm>) => onChange({ ...form, ...patch });
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="col-span-2 space-y-1">
        <Label>Proveedor</Label>
        <Select
          value={form.supplier_id || SIN_PROVEEDOR}
          onValueChange={(value) => set({ supplier_id: value === SIN_PROVEEDOR ? "" : value })}
          disabled={disabled}
        >
          <SelectTrigger>
            <SelectValue placeholder="Selecciona un proveedor" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SIN_PROVEEDOR}>Selecciona un proveedor</SelectItem>
            {suppliers.map((supplier) => (
              <SelectItem key={supplier.id} value={supplier.id}>
                {supplier.razon_social}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label>Folio del proveedor</Label>
        <Input
          value={form.folio_proveedor}
          disabled={disabled}
          onChange={(e) => set({ folio_proveedor: e.target.value })}
        />
      </div>
      <div className="space-y-1">
        <Label>Descripción</Label>
        <Input
          value={form.descripcion}
          disabled={disabled}
          onChange={(e) => set({ descripcion: e.target.value })}
        />
      </div>
      <div className="space-y-1">
        <Label>Fecha de emisión</Label>
        <Input
          type="date"
          value={form.fecha_emision}
          disabled={disabled}
          onChange={(e) => set({ fecha_emision: e.target.value })}
        />
      </div>
      <div className="space-y-1">
        <Label>Vencimiento</Label>
        <Input
          type="date"
          value={form.fecha_vencimiento}
          disabled={disabled}
          onChange={(e) => set({ fecha_vencimiento: e.target.value })}
        />
      </div>
      <MoneyField label="Subtotal" value={form.subtotal} disabled={disabled} onChange={(subtotal) => set({ subtotal })} />
      <MoneyField label="IVA" value={form.iva} disabled={disabled} onChange={(iva) => set({ iva })} />
      <MoneyField label="Total" value={form.total} disabled={disabled} onChange={(total) => set({ total })} />
      <div className="col-span-2 space-y-1">
        <Label>Domicilio</Label>
        <Input
          value={form.proveedor_domicilio}
          disabled={disabled}
          onChange={(e) => set({ proveedor_domicilio: e.target.value })}
        />
      </div>
    </div>
  );
}

function MoneyField({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Input
        type="number"
        step="0.01"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
      />
    </div>
  );
}

function InvoiceSummary({ detail }: { detail: FuelInvoiceDetail }) {
  return (
    <div className="grid grid-cols-2 gap-3 text-sm">
      <SummaryItem label="Proveedor" value={detail.proveedor_nombre || "—"} />
      <SummaryItem label="Folio del proveedor" value={detail.folio_proveedor} />
      <SummaryItem label="Descripción" value={detail.descripcion} />
      <SummaryItem label="Fecha de emisión" value={fmtDate(detail.fecha_emision)} />
      <SummaryItem label="Vencimiento" value={detail.fecha_vencimiento ? fmtDate(detail.fecha_vencimiento) : "—"} />
      <SummaryItem label="Subtotal" value={fmtMXNDecimal(detail.subtotal)} />
      <SummaryItem label="IVA" value={fmtMXNDecimal(detail.iva)} />
      <SummaryItem label="Total" value={fmtMXNDecimal(detail.total)} />
      <div className="col-span-2">
        <p className="text-xs text-muted-foreground">Domicilio</p>
        <p>{detail.proveedor_domicilio || "—"}</p>
      </div>
    </div>
  );
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p>{value}</p>
    </div>
  );
}

function TicketTable({
  rows,
  loading,
  empty,
  actionLabel,
  busyId,
  actionsDisabled = false,
  onAction,
}: {
  rows: FuelInvoiceTicketRow[];
  loading: boolean;
  empty: string;
  actionLabel: string;
  busyId: string | null;
  actionsDisabled?: boolean;
  onAction?: (fuelTicketId: string) => void;
}) {
  const cols = onAction ? 8 : 7;
  return (
    <Table>
      <TableHeader>
        <TableRow className="bg-secondary/50">
          <TableHead>Folio</TableHead>
          <TableHead>Unidad</TableHead>
          <TableHead>Proveedor</TableHead>
          <TableHead>Fecha</TableHead>
          <TableHead>Descripción</TableHead>
          <TableHead className="text-right">Litros</TableHead>
          <TableHead className="text-right">Importe</TableHead>
          {onAction && <TableHead />}
        </TableRow>
      </TableHeader>
      <TableBody>
        {loading ? (
          <TableBodySkeleton cols={cols} />
        ) : rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={cols} className="text-center text-muted-foreground py-8">
              {empty}
            </TableCell>
          </TableRow>
        ) : (
          rows.map((row) => (
            <TableRow key={row.fuel_ticket_id}>
              <TableCell className="font-mono">{row.folio ?? "—"}</TableCell>
              <TableCell>{row.unidad || "—"}</TableCell>
              <TableCell>{row.proveedor || "—"}</TableCell>
              <TableCell className="whitespace-nowrap">{fmtDate(row.fecha)}</TableCell>
              <TableCell>{row.descripcion}</TableCell>
              <TableCell className="text-right">{fmtNumber(row.litros, 2)}</TableCell>
              <TableCell className="text-right">{fmtMXNDecimal(row.importe)}</TableCell>
              {onAction && (
                <TableCell className="text-right">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyId != null || actionsDisabled}
                    onClick={() => onAction(row.fuel_ticket_id)}
                  >
                    {actionLabel}
                  </Button>
                </TableCell>
              )}
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}
