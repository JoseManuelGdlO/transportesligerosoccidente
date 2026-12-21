import { useEffect, useRef, useState } from "react";
import { useCatalogs } from "@/context/TloContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { fmtDate, fmtMXNDecimal, fmtMXNSat, fmtNumber } from "@/lib/format";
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

function sameDraft(a: DraftForm, b: DraftForm): boolean {
  return (
    a.supplier_id === b.supplier_id &&
    a.folio_proveedor === b.folio_proveedor &&
    a.descripcion === b.descripcion &&
    a.fecha_emision === b.fecha_emision &&
    a.fecha_vencimiento === b.fecha_vencimiento &&
    a.subtotal === b.subtotal &&
    a.iva === b.iva &&
    a.total === b.total &&
    a.proveedor_domicilio === b.proveedor_domicilio
  );
}

type TicketFilters = {
  truckId: string;
  folio: string;
  inicio: string;
  fin: string;
};

const EMPTY_TICKET_FILTERS: TicketFilters = {
  truckId: "all",
  folio: "",
  inicio: "",
  fin: "",
};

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
  if (body.subtotal < 0 || body.iva < 0 || body.total < 0) {
    return "El subtotal, el IVA y el total no pueden ser negativos";
  }
  if (!totalesCoinciden(body.subtotal, body.iva, body.total)) {
    return "El subtotal más el IVA debe ser igual al total";
  }
  return null;
}

function errorMessage(e: unknown, fallback: string): string {
  return e instanceof Error ? e.message : fallback;
}

// Radix desmonta TabsContent al salir de Facturas. La cadena vive aquí para que
// la instancia nueva espere el PUT que la instancia muerta ya envió.
const invoiceWriteChains = new Map<string, Promise<void>>();

function enqueueInvoiceWrite(invoiceId: string, task: () => Promise<void>): Promise<void> {
  const previous = invoiceWriteChains.get(invoiceId) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(task).catch(() => undefined);
  invoiceWriteChains.set(invoiceId, run);
  return run;
}

const invoiceListListeners = new Set<() => void>();

function requestInvoiceListRefresh(): void {
  for (const listener of invoiceListListeners) listener();
}

function subscribeInvoiceListRefresh(listener: () => void): () => void {
  invoiceListListeners.add(listener);
  return () => {
    invoiceListListeners.delete(listener);
  };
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
  const headerSaveGen = useRef(0);
  const ticketMutationGen = useRef(0);
  const conciliateGen = useRef(0);
  const listRequestRef = useRef(0);
  const mountedRef = useRef(false);
  const loadListRef = useRef<() => Promise<void>>(async () => {});
  const detailRef = useRef<FuelInvoiceDetail | null>(null);
  const draftRef = useRef(draft);
  const filtersInvoiceId = useRef<string | null>(null);

  const [truckId, setTruckId] = useState("all");
  const [folio, setFolio] = useState("");
  const [inicio, setInicio] = useState("");
  const [fin, setFin] = useState("");
  draftRef.current = draft;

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
    const request = ++listRequestRef.current;
    setLoadingList(true);
    try {
      const rows = await fetchFuelInvoices();
      if (request !== listRequestRef.current) return;
      setInvoices(rows);
    } catch (e) {
      if (request !== listRequestRef.current) return;
      toast.error(errorMessage(e, "No se pudieron cargar las facturas"));
    } finally {
      if (request === listRequestRef.current) setLoadingList(false);
    }
  };
  loadListRef.current = loadList;

  useEffect(() => {
    mountedRef.current = true;
    const refreshIfListed = () => {
      if (selectedIdRef.current !== null) return;
      void loadListRef.current();
    };
    const unsubscribe = subscribeInvoiceListRefresh(refreshIfListed);
    refreshIfListed();
    return () => {
      mountedRef.current = false;
      unsubscribe();
    };
  }, []);

  const loadEligible = async (invoiceId: string, filters?: TicketFilters) => {
    const request = ++eligibleRequestRef.current;
    const current = filters ?? { truckId, folio, inicio, fin };
    setLoadingEligible(true);
    try {
      const rows = await fetchEligibleFuelTickets(invoiceId, {
        truck_id: current.truckId !== "all" ? current.truckId : undefined,
        folio: current.folio.trim() || undefined,
        inicio: current.inicio || undefined,
        fin: current.fin || undefined,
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

  const abandonInvoiceMutations = () => {
    headerSaveGen.current += 1;
    ticketMutationGen.current += 1;
    conciliateGen.current += 1;
    setSaving(false);
    setBusyTicketId(null);
    setConciliating(false);
  };

  const resetSearchFilters = () => {
    setTruckId(EMPTY_TICKET_FILTERS.truckId);
    setFolio(EMPTY_TICKET_FILTERS.folio);
    setInicio(EMPTY_TICKET_FILTERS.inicio);
    setFin(EMPTY_TICKET_FILTERS.fin);
  };

  const openInvoice = (id: string) => {
    const request = ++detailRequestRef.current;
    eligibleRequestRef.current += 1;
    const differentInvoice = filtersInvoiceId.current !== id;
    abandonInvoiceMutations();
    selectedIdRef.current = id;
    if (differentInvoice) {
      filtersInvoiceId.current = id;
      resetSearchFilters();
    }
    setSelectedId(id);
    detailRef.current = null;
    setDetail(null);
    setEligible([]);
    setLoadingDetail(true);
    return enqueueInvoiceWrite(id, async () => {
      if (request !== detailRequestRef.current || selectedIdRef.current !== id) return;
      try {
        const row = await fetchFuelInvoice(id);
        if (request !== detailRequestRef.current || selectedIdRef.current !== id) return;
        const nextDraft = draftFromDetail(row);
        detailRef.current = row;
        draftRef.current = nextDraft;
        setDetail(row);
        setDraft(nextDraft);
        setLoadingDetail(false);
        if (row.estatus === "borrador") {
          await loadEligible(id, differentInvoice ? EMPTY_TICKET_FILTERS : undefined);
        }
      } catch (e) {
        if (request !== detailRequestRef.current || selectedIdRef.current !== id) return;
        toast.error(errorMessage(e, "No se pudo abrir la factura"));
        selectedIdRef.current = null;
        detailRef.current = null;
        setSelectedId(null);
      } finally {
        if (request === detailRequestRef.current) setLoadingDetail(false);
      }
    });
  };

  const closeDetail = () => {
    detailRequestRef.current += 1;
    eligibleRequestRef.current += 1;
    abandonInvoiceMutations();
    selectedIdRef.current = null;
    detailRef.current = null;
    setSelectedId(null);
    setDetail(null);
    setEligible([]);
    void loadList();
  };

  const remember = (row: FuelInvoiceDetail, keepDirtyHeader = false) => {
    const headerDirty =
      detailRef.current != null && !sameDraft(draftRef.current, draftFromDetail(detailRef.current));
    const preserve = keepDirtyHeader && headerDirty;
    detailRef.current = row;
    if (!preserve) {
      const nextDraft = draftFromDetail(row);
      draftRef.current = nextDraft;
      setDraft(nextDraft);
    }
    setDetail(row);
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
    const generation = ++headerSaveGen.current;
    setSaving(true);
    try {
      const created = await createFuelInvoice(body);
      if (headerSaveGen.current !== generation || selectedIdRef.current !== null) return;
      toast.success("Factura registrada");
      setCreateForm(emptyDraft());
      filtersInvoiceId.current = created.id;
      resetSearchFilters();
      remember(created);
      selectedIdRef.current = created.id;
      setSelectedId(created.id);
      await loadEligible(created.id, EMPTY_TICKET_FILTERS);
    } catch (e) {
      if (headerSaveGen.current !== generation || selectedIdRef.current !== null) return;
      toast.error(errorMessage(e, "No se pudo crear la factura"));
    } finally {
      if (headerSaveGen.current === generation) setSaving(false);
    }
  };

  const saveHeader = () => {
    const invoiceId = detailRef.current?.id;
    if (!invoiceId) return;
    const view = detailRequestRef.current;
    return enqueueInvoiceWrite(invoiceId, async () => {
      const current = detailRef.current;
      if (!current || current.id !== invoiceId || detailRequestRef.current !== view || selectedIdRef.current !== invoiceId) return;
      if (current.estatus !== "borrador") return;
      const body = toBody(draftRef.current);
      const problem = draftError(body);
      if (problem) {
        toast.error(problem);
        return;
      }
      const generation = ++headerSaveGen.current;
      setSaving(true);
      try {
        const next = await updateFuelInvoice(invoiceId, body);
        if (headerSaveGen.current !== generation || selectedIdRef.current !== invoiceId) return;
        toast.success("Factura actualizada");
        remember(next);
        if (next.estatus === "borrador") await loadEligible(invoiceId);
      } catch (e) {
        if (headerSaveGen.current !== generation || selectedIdRef.current !== invoiceId) return;
        toast.error(errorMessage(e, "No se pudo guardar la factura"));
      } finally {
        if (headerSaveGen.current === generation) setSaving(false);
      }
    });
  };

  const addTicket = (ticketId: string) => {
    if (!canCreate) return;
    const invoiceId = detailRef.current?.id;
    if (!invoiceId) return;
    const view = detailRequestRef.current;
    const eligibleAtClick = eligibleRequestRef.current;
    const filtersAtClick = { truckId, folio, inicio, fin };
    return enqueueInvoiceWrite(invoiceId, async () => {
      const current = detailRef.current;
      if (!current || current.id !== invoiceId || detailRequestRef.current !== view || selectedIdRef.current !== invoiceId) return;
      if (current.estatus !== "borrador") return;
      if (current.seleccionados.some((row) => row.fuel_ticket_id === ticketId)) return;
      const ids = current.seleccionados.map((row) => row.fuel_ticket_id);
      const generation = ++ticketMutationGen.current;
      setBusyTicketId(ticketId);
      try {
        const next = await setFuelInvoiceTickets(invoiceId, [...ids, ticketId]);
        if (ticketMutationGen.current !== generation || selectedIdRef.current !== invoiceId) return;
        remember(next, true);
        if (eligibleRequestRef.current === eligibleAtClick) await loadEligible(invoiceId, filtersAtClick);
      } catch (e) {
        if (ticketMutationGen.current !== generation || selectedIdRef.current !== invoiceId) return;
        toast.error(errorMessage(e, "No se pudo agregar el folio"));
      } finally {
        if (ticketMutationGen.current === generation) {
          setBusyTicketId((busy) => (busy === ticketId ? null : busy));
        }
      }
    });
  };

  const removeTicket = (ticketId: string) => {
    if (!canCreate) return;
    const invoiceId = detailRef.current?.id;
    if (!invoiceId) return;
    const view = detailRequestRef.current;
    const eligibleAtClick = eligibleRequestRef.current;
    const filtersAtClick = { truckId, folio, inicio, fin };
    return enqueueInvoiceWrite(invoiceId, async () => {
      const current = detailRef.current;
      if (!current || current.id !== invoiceId || detailRequestRef.current !== view || selectedIdRef.current !== invoiceId) return;
      if (current.estatus !== "borrador") return;
      if (!current.seleccionados.some((row) => row.fuel_ticket_id === ticketId)) return;
      const ids = current.seleccionados
        .map((row) => row.fuel_ticket_id)
        .filter((ticket) => ticket !== ticketId);
      const generation = ++ticketMutationGen.current;
      setBusyTicketId(ticketId);
      try {
        const next = await setFuelInvoiceTickets(invoiceId, ids);
        if (ticketMutationGen.current !== generation || selectedIdRef.current !== invoiceId) return;
        remember(next, true);
        if (eligibleRequestRef.current === eligibleAtClick) await loadEligible(invoiceId, filtersAtClick);
      } catch (e) {
        if (ticketMutationGen.current !== generation || selectedIdRef.current !== invoiceId) return;
        toast.error(errorMessage(e, "No se pudo quitar el folio"));
      } finally {
        if (ticketMutationGen.current === generation) {
          setBusyTicketId((busy) => (busy === ticketId ? null : busy));
        }
      }
    });
  };

  const conciliar = () => {
    if (!canCreate) return;
    const invoiceId = detailRef.current?.id;
    if (!invoiceId) return;
    const view = detailRequestRef.current;
    return enqueueInvoiceWrite(invoiceId, async () => {
      const current = detailRef.current;
      if (!current || current.id !== invoiceId || detailRequestRef.current !== view || selectedIdRef.current !== invoiceId) return;
      if (!current.cuadre.puedeConciliar) return;
      if (!sameDraft(draftRef.current, draftFromDetail(current))) return;
      const generation = ++conciliateGen.current;
      setConciliating(true);
      try {
        const next = await conciliateFuelInvoice(invoiceId);
        const stillCurrent = conciliateGen.current === generation && selectedIdRef.current === invoiceId;
        if (!stillCurrent || !mountedRef.current) requestInvoiceListRefresh();
        if (!stillCurrent) return;
        remember(next);
        setEligible([]);
        toast.success("Factura conciliada");
        try {
          if (conciliateGen.current !== generation || selectedIdRef.current !== invoiceId) return;
          await downloadFuelInvoiceGastosPdf(next.id, next.folio_gastos ?? "");
        } catch (e) {
          if (conciliateGen.current !== generation || selectedIdRef.current !== invoiceId) return;
          toast.error(errorMessage(e, "No se pudo descargar el PDF"));
        }
      } catch (e) {
        if (conciliateGen.current !== generation || selectedIdRef.current !== invoiceId) return;
        toast.error(errorMessage(e, "No se pudo conciliar la factura"));
      } finally {
        if (conciliateGen.current === generation) setConciliating(false);
      }
    });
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
    const headerDirty = detail != null && !sameDraft(draft, draftFromDetail(detail));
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
                  <Button onClick={() => void saveHeader()} disabled={saving || busyTicketId != null}>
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
                  actionsDisabled={conciliating || saving}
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
                      {fmtMXNSat(detail.cuadre.totalSeleccionado)}
                    </span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">Restante </span>
                    <span className="font-semibold text-success">{fmtMXNSat(detail.cuadre.restante)}</span>
                  </p>
                  {borrador && (
                    <Button
                      disabled={
                        !detail.cuadre.puedeConciliar ||
                        !canCreate ||
                        conciliating ||
                        busyTicketId != null ||
                        headerDirty
                      }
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
                actionsDisabled={conciliating || saving}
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
                <TableRow
                  key={row.id}
                  className="cursor-pointer"
                  onClick={() => void openInvoice(row.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      void openInvoice(row.id);
                    }
                  }}
                  tabIndex={0}
                >
                  <TableCell className="font-mono text-primary">{row.folio_proveedor}</TableCell>
                  <TableCell>{row.proveedor_nombre || "—"}</TableCell>
                  <TableCell className="text-right">{fmtMXNSat(row.total)}</TableCell>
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

const MONEY_INPUT = /^-?\d*\.?\d{0,6}$/;

function moneyDraft(raw: string): { keep: boolean; inProgress: boolean; amount: number | null } {
  if (raw === "") return { keep: true, inProgress: false, amount: 0 };
  if (!MONEY_INPUT.test(raw)) return { keep: false, inProgress: false, amount: null };
  if (raw === "-" || raw === "." || raw === "-." || raw.endsWith(".")) {
    const prefix = raw.endsWith(".") ? raw.slice(0, -1) : "";
    const parsed = prefix === "" || prefix === "-" ? null : Number(prefix);
    return {
      keep: true,
      inProgress: true,
      amount: parsed != null && Number.isFinite(parsed) ? parsed : null,
    };
  }
  const amount = Number(raw);
  if (!Number.isFinite(amount)) return { keep: false, inProgress: false, amount: null };
  return { keep: true, inProgress: false, amount };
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
  const [text, setText] = useState<string | null>(null);
  const emitted = useRef(value);

  useEffect(() => {
    if (value === emitted.current) return;
    emitted.current = value;
    setText(null);
  }, [value]);

  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Input
        inputMode="decimal"
        value={text ?? String(value)}
        disabled={disabled}
        onBlur={() => setText(null)}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === "") {
            setText(null);
            emitted.current = 0;
            onChange(0);
            return;
          }
          const draft = moneyDraft(raw);
          if (!draft.keep) return;
          const showText = draft.inProgress || (draft.amount != null && raw !== String(draft.amount));
          setText(showText ? raw : null);
          if (draft.amount == null) return;
          emitted.current = draft.amount;
          onChange(draft.amount);
        }}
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
      <SummaryItem label="Subtotal" value={fmtMXNSat(detail.subtotal)} />
      <SummaryItem label="IVA" value={fmtMXNSat(detail.iva)} />
      <SummaryItem label="Total" value={fmtMXNSat(detail.total)} />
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
