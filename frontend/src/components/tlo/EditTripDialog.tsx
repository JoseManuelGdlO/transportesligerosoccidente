import { useCallback, useEffect, useMemo, useState } from "react";
import { useTlo } from "@/context/TloContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  TripParadasEditor,
  normalizeParadaEtiqueta,
  paradasToTripStops,
  tripStopsToParadas,
  type ParadaDraft,
} from "@/components/tlo/TripParadasEditor";
import { TripFormSection } from "@/components/tlo/TripFormSection";
import { ClientCombobox } from "@/components/tlo/ClientCombobox";
import { RouteCombobox } from "@/components/tlo/RouteCombobox";
import { hasApiConfigured } from "@/lib/api";
import { fetchRoutes, fetchTruckOdometerResets, fetchTripSequence, fetchOpenTrips, patchTrip } from "@/lib/tloApi";
import { filterTripsInSameEpoch, findApplicableReset } from "@/lib/odometerEpoch";
import {
  previewKmFinalCascade,
  previewKmInicialCascade,
  tripBeforeLastError,
  type KmFinalCascadePreview,
  type KmInicialCascadePreview,
} from "@/lib/tripOdometer";
import type { ModalidadCobro, RouteCatalog, Trip, TripType, TruckOdometerReset } from "@/types/tlo";
import { llevaTarifa, parseModalidadCobro, permiteTimbrar } from "@/lib/modalidadCobro";
import { ModalidadCobroSelect } from "@/components/tlo/ModalidadCobroSelect";
import {
  assertNoOpenTripConflictLocal,
  openTripByDriverId,
  openTripByTruckId,
  tripIsClosed,
  tripTieneCartaTimbrada,
} from "@/lib/tripStatus";
import { isoToDatetimeLocalValue } from "@/lib/format";
import { useAuth } from "@/context/AuthContext";
import { toast } from "sonner";

const KM_ADMIN_ONLY_MESSAGE = "Solo los administradores pueden modificar el kilometraje";

type TripForm = {
  truck_id: string;
  driver_id: string;
  client_id: string;
  num_factura: string;
  fecha_salida: string;
  km_inicial: number;
  tarifa: number;
  viaticos_entregados: number;
  tipo_viaje: TripType;
  modalidad_cobro: ModalidadCobro;
  comision_override: number;
  km_final: number;
  fecha_llegada: string;
  notas: string;
};

type CascadeConfirmState = {
  next: KmFinalCascadePreview | null;
  prev: KmInicialCascadePreview | null;
};

function cascadeConfirmTitle(state: CascadeConfirmState): string {
  if (state.next && state.prev) return "¿Ajustar kilometraje de viajes adyacentes?";
  if (state.prev) return "¿Ajustar kilometraje del viaje anterior?";
  return "¿Ajustar kilometraje del viaje siguiente?";
}

function cascadeConfirmMessage(state: CascadeConfirmState): string {
  return [state.prev?.message, state.next?.message].filter(Boolean).join("\n\n");
}

const emptyParadas = (): ParadaDraft[] => [{ etiqueta: "" }, { etiqueta: "" }];

function tripToForm(trip: Trip): TripForm {
  return {
    truck_id: trip.truck_id,
    driver_id: trip.driver_id,
    client_id: trip.client_id,
    num_factura: trip.num_factura ?? "",
    fecha_salida: isoToDatetimeLocalValue(trip.fecha_salida),
    km_inicial: trip.km_inicial,
    tarifa: trip.tarifa,
    viaticos_entregados: trip.viaticos_entregados,
    tipo_viaje: trip.tipo_viaje ?? "local",
    modalidad_cobro: parseModalidadCobro(trip.modalidad_cobro),
    comision_override: trip.comision_override ?? 0,
    km_final: trip.km_final ?? trip.km_inicial,
    fecha_llegada: isoToDatetimeLocalValue(trip.fecha_llegada),
    notas: trip.notas ?? "",
  };
}

function tripToParadas(trip: Trip): ParadaDraft[] {
  if (trip.paradas && trip.paradas.length >= 2) {
    return tripStopsToParadas(trip.paradas);
  }
  return [
    { etiqueta: normalizeParadaEtiqueta(trip.origen) },
    { etiqueta: normalizeParadaEtiqueta(trip.destino) },
  ];
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trip: Trip;
  onSaved: (trip: Trip) => void;
};

export function EditTripDialog({ open, onOpenChange, trip, onSaved }: Props) {
  const { trucks, drivers, clients, trips, replaceTrip } = useTlo();
  const { user } = useAuth();
  const apiMode = hasApiConfigured();
  const isClosed = tripIsClosed(trip);
  const canEditKm = user?.role === "admin";
  const paradasLocked = tripTieneCartaTimbrada(trip);

  const [form, setForm] = useState<TripForm>(() => tripToForm(trip));
  const [paradas, setParadas] = useState<ParadaDraft[]>(() => tripToParadas(trip));
  const [selectedRouteId, setSelectedRouteId] = useState<string>("__custom__");
  const [catalogRoutes, setCatalogRoutes] = useState<RouteCatalog[]>([]);
  const [saving, setSaving] = useState(false);
  const [cascadePreview, setCascadePreview] = useState<CascadeConfirmState | null>(null);
  const [cascadeBlockMessage, setCascadeBlockMessage] = useState<string | null>(null);
  const [beforeLastMessage, setBeforeLastMessage] = useState<string | null>(null);
  const [odometerResets, setOdometerResets] = useState<TruckOdometerReset[]>([]);
  const [sequenceTrips, setSequenceTrips] = useState<Trip[]>([]);
  const [openTrips, setOpenTrips] = useState<Trip[]>([]);

  const kmTrips = apiMode ? sequenceTrips : trips;
  const busyTrips = apiMode ? openTrips : trips;
  const openByTruck = useMemo(() => openTripByTruckId(busyTrips, trip.id), [busyTrips, trip.id]);
  const openByDriver = useMemo(() => openTripByDriverId(busyTrips, trip.id), [busyTrips, trip.id]);

  const loadRoutes = useCallback(async (clientId: string) => {
    if (!apiMode || !clientId) {
      setCatalogRoutes([]);
      return;
    }
    try {
      const rows = await fetchRoutes({ client_id: clientId, all: true });
      setCatalogRoutes(rows.filter((r) => r.estatus === "activo"));
    } catch {
      setCatalogRoutes([]);
    }
  }, [apiMode]);

  useEffect(() => {
    if (!open || !apiMode) return;
    const ids = [...new Set([trip.truck_id, form.truck_id].filter(Boolean))];
    let cancelled = false;
    void Promise.all([
      Promise.all(ids.map((id) => fetchTripSequence(id))),
      fetchOpenTrips(),
    ])
      .then(([groups, openRows]) => {
        if (cancelled) return;
        setSequenceTrips(groups.flat());
        setOpenTrips(openRows);
      })
      .catch((e) => {
        if (cancelled) return;
        setSequenceTrips([]);
        setOpenTrips([]);
        toast.error(e instanceof Error ? e.message : "No se pudo cargar el kilometraje de la unidad");
      });
    return () => {
      cancelled = true;
    };
  }, [open, apiMode, trip.truck_id, form.truck_id]);

  useEffect(() => {
    if (!open) return;
    setForm(tripToForm(trip));
    setParadas(tripToParadas(trip));
    setSelectedRouteId(trip.route_id ?? "__custom__");
    setCascadePreview(null);
    setCascadeBlockMessage(null);
    setBeforeLastMessage(null);
  }, [open, trip]);

  useEffect(() => {
    if (!open || !apiMode || !canEditKm) {
      setOdometerResets([]);
      return;
    }
    let cancelled = false;
    void fetchTruckOdometerResets(trip.truck_id)
      .then((rows) => {
        if (!cancelled) setOdometerResets(rows);
      })
      .catch(() => {
        if (!cancelled) setOdometerResets([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, apiMode, canEditKm, trip.truck_id]);

  useEffect(() => {
    if (open && form.client_id) void loadRoutes(form.client_id);
    else if (!open) setCatalogRoutes([]);
  }, [open, form.client_id, loadRoutes]);

  const applyRoute = (routeId: string) => {
    setSelectedRouteId(routeId);
    // Carta timbrada: solo se corrige el vínculo al catálogo. Las paradas ya van en el XML.
    if (paradasLocked || routeId === "__custom__") return;
    const r = catalogRoutes.find((x) => x.id === routeId);
    if (!r) return;
    setParadas(
      r.paradas.map((p) => ({
        etiqueta: normalizeParadaEtiqueta(p.etiqueta),
        client_ubicacion_id: p.client_ubicacion_id,
      })),
    );
    if (r.tipo_viaje) setForm((f) => ({ ...f, tipo_viaje: r.tipo_viaje! }));
  };

  const persist = async (confirmedCascade: CascadeConfirmState | null = null) => {
    if (form.modalidad_cobro === "sin_cobro" && !(form.comision_override > 0)) {
      toast.error("Captura la comisión del operador");
      return;
    }
    if (form.modalidad_cobro === "efectivo" && !(form.tarifa > 0)) {
      toast.error("La tarifa debe ser mayor a 0");
      return;
    }
    const validParadas = paradas.filter((p) => p.etiqueta.trim());
    const stops = paradasLocked ? undefined : paradasToTripStops(validParadas);
    const patch: Record<string, unknown> = {
      truck_id: form.truck_id,
      driver_id: form.driver_id,
      client_id: form.client_id,
      fecha_salida: new Date(form.fecha_salida).toISOString(),
      km_inicial: +form.km_inicial,
      tarifa: llevaTarifa(form.modalidad_cobro) ? +form.tarifa : 0,
      viaticos_entregados: +form.viaticos_entregados,
      tipo_viaje: form.tipo_viaje,
      modalidad_cobro: form.modalidad_cobro,
      comision_override:
        form.modalidad_cobro === "sin_cobro"
          ? +form.comision_override
          : form.modalidad_cobro === "sin_comision"
            ? null
            : undefined,
      num_factura: permiteTimbrar(form.modalidad_cobro) ? form.num_factura.trim() || undefined : "",
      notas: form.notas.trim() || null,
      route_id: selectedRouteId !== "__custom__" ? selectedRouteId : null,
    };
    if (stops) {
      patch.paradas = stops;
    }
    if (isClosed) {
      patch.km_final = +form.km_final;
      patch.fecha_llegada = new Date(form.fecha_llegada).toISOString();
    }

    setSaving(true);
    try {
      if (!apiMode) {
        const truckChanging = form.truck_id !== trip.truck_id;
        const driverChanging = form.driver_id !== trip.driver_id;
        if (truckChanging || driverChanging) {
          assertNoOpenTripConflictLocal(
            trips,
            { truck_id: form.truck_id, driver_id: form.driver_id, excludeTripId: trip.id },
            { trucks, drivers },
          );
        }
      }
      if (apiMode) {
        const updated = await patchTrip(trip.id, patch);
        onSaved(updated);
        if (confirmedCascade?.next) {
          replaceTrip({
            ...confirmedCascade.next.nextTrip,
            km_inicial: +form.km_final,
          });
        }
        if (confirmedCascade?.prev) {
          replaceTrip({
            ...confirmedCascade.prev.prevTrip,
            km_final: +form.km_inicial,
          });
        }
        toast.success("Viaje actualizado");
        setCascadePreview(null);
        onOpenChange(false);
        return;
      }
      const mergedStops = stops ?? (trip.paradas && trip.paradas.length >= 2 ? trip.paradas : paradasToTripStops(validParadas));
      const updated: Trip = {
        ...trip,
        truck_id: form.truck_id,
        driver_id: form.driver_id,
        client_id: form.client_id,
        origen: mergedStops[0].etiqueta,
        destino: mergedStops[mergedStops.length - 1].etiqueta,
        paradas: mergedStops,
        route_id: selectedRouteId !== "__custom__" ? selectedRouteId : undefined,
        fecha_salida: new Date(form.fecha_salida).toISOString(),
        km_inicial: +form.km_inicial,
        tarifa: llevaTarifa(form.modalidad_cobro) ? +form.tarifa : 0,
        viaticos_entregados: +form.viaticos_entregados,
        tipo_viaje: form.tipo_viaje,
        modalidad_cobro: form.modalidad_cobro,
        comision_override:
          form.modalidad_cobro === "sin_cobro"
            ? +form.comision_override
            : form.modalidad_cobro === "sin_comision"
              ? null
              : trip.comision_override,
        num_factura: permiteTimbrar(form.modalidad_cobro) ? form.num_factura.trim() || undefined : undefined,
        notas: form.notas.trim() || undefined,
        ...(isClosed
          ? {
              km_final: +form.km_final,
              fecha_llegada: new Date(form.fecha_llegada).toISOString(),
            }
          : {}),
      };
      onSaved(updated);
      if (confirmedCascade?.next) {
        replaceTrip({
          ...confirmedCascade.next.nextTrip,
          km_inicial: +form.km_final,
        });
      }
      if (confirmedCascade?.prev) {
        replaceTrip({
          ...confirmedCascade.prev.prevTrip,
          km_final: +form.km_inicial,
        });
      }
      toast.success("Viaje actualizado (demo)");
      setCascadePreview(null);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar el viaje");
    } finally {
      setSaving(false);
    }
  };

  const submit = async () => {
    if (!form.truck_id || !form.driver_id || !form.client_id) {
      toast.error("Selecciona camión, operador y cliente");
      return;
    }
    const validParadas = paradas.filter((p) => p.etiqueta.trim());
    if (!paradasLocked && validParadas.length < 2) {
      toast.error("Indica al menos 2 paradas en la ruta");
      return;
    }
    if (isClosed) {
      if (!form.fecha_llegada.trim()) {
        toast.error("Captura la fecha y hora de llegada");
        return;
      }
      if (+form.km_final <= +form.km_inicial) {
        toast.error("El km final debe ser mayor al inicial");
        return;
      }
    }

    const fechaSalidaIso = new Date(form.fecha_salida).toISOString();
    let kmCatalog = kmTrips;
    if (apiMode) {
      try {
        kmCatalog = (
          await Promise.all(
            [...new Set([trip.truck_id, form.truck_id].filter(Boolean))].map((id) => fetchTripSequence(id)),
          )
        ).flat();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo validar el kilometraje");
        return;
      }
    }
    const beforeLast = tripBeforeLastError(kmCatalog, {
      truckId: form.truck_id,
      fechaSalida: fechaSalidaIso,
      excludeTripId: trip.id,
      folio: trip.folio,
    });
    if (beforeLast) {
      setBeforeLastMessage(beforeLast);
      return;
    }

    const kmInicialChanged = +form.km_inicial !== trip.km_inicial;
    const kmFinalChanged =
      isClosed && trip.km_final != null && +form.km_final !== trip.km_final;
    if (!canEditKm && (kmInicialChanged || kmFinalChanged)) {
      setCascadeBlockMessage(KM_ADMIN_ONLY_MESSAGE);
      return;
    }

    // Misma regla que el backend: cascada solo si la unidad no cambia.
    const truckChangingSubmit = form.truck_id !== trip.truck_id;
    let nextPreview: KmFinalCascadePreview | null = null;
    let prevPreview: KmInicialCascadePreview | null = null;
    const bypassKmContinuity =
      isClosed && findApplicableReset(odometerResets, fechaSalidaIso) != null;
    const epochTrips = filterTripsInSameEpoch(
      kmCatalog.filter((t) => t.truck_id === trip.truck_id),
      odometerResets,
      fechaSalidaIso,
    );

    if (!truckChangingSubmit && !bypassKmContinuity) {
      if (kmInicialChanged) {
        const { preview, error } = previewKmInicialCascade(trip, epochTrips, +form.km_inicial, {
          truckId: trip.truck_id,
          fechaSalida: fechaSalidaIso,
        });
        if (error) {
          setCascadeBlockMessage(error);
          return;
        }
        prevPreview = preview;
      }
      if (kmFinalChanged) {
        const { preview, error } = previewKmFinalCascade(trip, epochTrips, +form.km_final, {
          truckId: trip.truck_id,
          fechaSalida: fechaSalidaIso,
        });
        if (error) {
          setCascadeBlockMessage(error);
          return;
        }
        nextPreview = preview;
      }
    }

    if (nextPreview || prevPreview) {
      setCascadePreview({ next: nextPreview, prev: prevPreview });
      return;
    }

    await persist(null);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto gap-0 p-0">
          <DialogHeader className="px-6 pt-6 pb-4 border-b">
            <DialogTitle>Editar viaje {trip.folio}</DialogTitle>
            <DialogDescription>
              Actualiza asignación, ruta, condiciones económicas y notas del viaje.
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 py-4 space-y-4">
            <TripFormSection title="Asignación" description="Camión, operador y cliente del viaje">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Camión</Label>
                  <Select value={form.truck_id} onValueChange={(v) => setForm({ ...form, truck_id: v })}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccionar..." />
                    </SelectTrigger>
                    <SelectContent>
                      {trucks
                        .filter((t) => t.estatus === "activo")
                        .map((t) => {
                          const busy = openByTruck.get(t.id);
                          return (
                            <SelectItem key={t.id} value={t.id} disabled={Boolean(busy)}>
                              {t.numero_economico} · {t.placas}
                              {busy ? ` (en curso — ${busy.folio})` : ""}
                            </SelectItem>
                          );
                        })}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Operador</Label>
                  <Select value={form.driver_id} onValueChange={(v) => setForm({ ...form, driver_id: v })}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccionar..." />
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const active = drivers.filter((d) => d.estatus === "activo");
                        const current = drivers.find((d) => d.id === form.driver_id);
                        const showInactiveCurrent =
                          form.driver_id &&
                          (!current || current.estatus !== "activo");
                        return (
                          <>
                            {showInactiveCurrent ? (
                              <SelectItem value={form.driver_id} disabled>
                                {trip.driver_nombre?.trim() || current?.nombre || "Operador"} (dado de baja)
                              </SelectItem>
                            ) : null}
                            {active.map((d) => {
                              const busy = openByDriver.get(d.id);
                              return (
                                <SelectItem key={d.id} value={d.id} disabled={Boolean(busy)}>
                                  {d.nombre}
                                  {busy ? ` (en curso — ${busy.folio})` : ""}
                                </SelectItem>
                              );
                            })}
                          </>
                        );
                      })()}
                    </SelectContent>
                  </Select>
                </div>
                <div className="sm:col-span-2 space-y-1.5">
                  <Label>Cliente</Label>
                  <ClientCombobox
                    clients={clients}
                    value={form.client_id}
                    onChange={(v) => {
                      setForm({ ...form, client_id: v });
                      if (paradasLocked) return;
                      setSelectedRouteId("__custom__");
                      if (v !== trip.client_id) setParadas(emptyParadas());
                    }}
                    placeholder="Seleccionar..."
                  />
                </div>
              </div>
            </TripFormSection>

            <TripFormSection title="Ruta" description="Catálogo o paradas personalizadas">
              <div className="space-y-3">
                {form.client_id && apiMode && (
                  <div className="space-y-1.5">
                    <Label>Ruta del catálogo</Label>
                    <RouteCombobox routes={catalogRoutes} value={selectedRouteId} onChange={applyRoute} />
                  </div>
                )}
                {paradasLocked && (
                  <p className="text-xs text-muted-foreground rounded-md border border-warning/40 bg-warning/10 px-3 py-2">
                    La carta porte está timbrada: las paradas quedan como se timbraron. Sí puedes corregir la ruta del catálogo.
                  </p>
                )}
                <TripParadasEditor
                  paradas={paradas}
                  disabled={paradasLocked}
                  onChange={(p) => {
                    setParadas(p);
                    setSelectedRouteId("__custom__");
                  }}
                />
              </div>
            </TripFormSection>

            <TripFormSection title="Operación y tarifas" description="Salida, kilometraje y condiciones económicas">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Fecha y hora salida</Label>
                  <Input
                    type="datetime-local"
                    value={form.fecha_salida}
                    onChange={(e) => setForm({ ...form, fecha_salida: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Kilometraje inicial</Label>
                  <Input
                    type="number"
                    value={form.km_inicial}
                    onChange={(e) => setForm({ ...form, km_inicial: +e.target.value })}
                  />
                  {isClosed && findApplicableReset(odometerResets, new Date(form.fecha_salida).toISOString()) ? (
                    <p className="text-xs text-muted-foreground">
                      Este viaje está en la escala nueva: puedes corregir el kilometraje sin que tenga que empatar con
                      el viaje anterior.
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label>Modalidad de cobro</Label>
                  <ModalidadCobroSelect
                    value={form.modalidad_cobro}
                    onChange={(v) =>
                      setForm({
                        ...form,
                        modalidad_cobro: v as ModalidadCobro,
                        num_factura: v === "factura" ? form.num_factura : "",
                      })
                    }
                  />
                </div>
                {llevaTarifa(form.modalidad_cobro) ? (
                  <div className="space-y-1.5">
                    <Label>Tarifa pactada (MXN)</Label>
                    <Input
                      type="number"
                      value={form.tarifa}
                      onChange={(e) => setForm({ ...form, tarifa: +e.target.value })}
                    />
                  </div>
                ) : form.modalidad_cobro === "sin_cobro" ? (
                  <div className="space-y-1.5">
                    <Label>Comisión del operador (MXN)</Label>
                    <Input
                      type="number"
                      value={form.comision_override}
                      onChange={(e) => setForm({ ...form, comision_override: +e.target.value })}
                    />
                  </div>
                ) : null}
                <div className="space-y-1.5">
                  <Label>Tipo de viaje</Label>
                  <Select
                    value={form.tipo_viaje}
                    onValueChange={(v) => setForm({ ...form, tipo_viaje: v as TripType })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="local">Local</SelectItem>
                      <SelectItem value="foraneo">Foráneo</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Viáticos entregados</Label>
                  <Input
                    type="number"
                    value={form.viaticos_entregados}
                    onChange={(e) => setForm({ ...form, viaticos_entregados: +e.target.value })}
                  />
                </div>
                {permiteTimbrar(form.modalidad_cobro) ? (
                  <div className="space-y-1.5">
                    <Label>Número de factura</Label>
                    <Input
                      value={form.num_factura}
                      onChange={(e) => setForm({ ...form, num_factura: e.target.value })}
                      placeholder="F-8826 (opcional)"
                    />
                  </div>
                ) : null}
              </div>
            </TripFormSection>

            {isClosed && (
              <TripFormSection title="Datos de cierre" description="Kilometraje y llegada al cerrar el viaje">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Kilometraje final</Label>
                    <Input
                      type="number"
                      value={form.km_final}
                      onChange={(e) => setForm({ ...form, km_final: +e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Fecha y hora de llegada</Label>
                    <Input
                      type="datetime-local"
                      value={form.fecha_llegada}
                      onChange={(e) => setForm({ ...form, fecha_llegada: e.target.value })}
                    />
                  </div>
                </div>
              </TripFormSection>
            )}

            <TripFormSection title="Notas" description="Observaciones internas (no aparecen en PDF)">
              <Textarea
                value={form.notas}
                onChange={(e) => setForm({ ...form, notas: e.target.value })}
                placeholder="Ej. cliente pidió entrega en andén 3, revisar sello…"
                rows={3}
                maxLength={5000}
              />
            </TripFormSection>
          </div>

          <DialogFooter className="px-6 py-4 border-t bg-muted/30 sm:justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button
              onClick={() => void submit()}
              disabled={saving}
              className="bg-primary text-primary-foreground hover:bg-primary-glow"
            >
              Guardar cambios
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={cascadePreview !== null}
        onOpenChange={(o) => {
          if (!o && !saving) setCascadePreview(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {cascadePreview ? cascadeConfirmTitle(cascadePreview) : "¿Ajustar kilometraje?"}
            </AlertDialogTitle>
            <AlertDialogDescription className="whitespace-pre-line">
              {cascadePreview ? cascadeConfirmMessage(cascadePreview) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancelar</AlertDialogCancel>
            <Button
              disabled={saving}
              className="bg-primary text-primary-foreground hover:bg-primary-glow"
              onClick={() => {
                if (!cascadePreview) return;
                void persist(cascadePreview);
              }}
            >
              Continuar
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={cascadeBlockMessage !== null}
        onOpenChange={(o) => {
          if (!o) setCascadeBlockMessage(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {cascadeBlockMessage === KM_ADMIN_ONLY_MESSAGE
                ? "Kilometraje restringido"
                : "No se puede aplicar este kilometraje"}
            </AlertDialogTitle>
            <AlertDialogDescription>{cascadeBlockMessage}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Entendido</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={beforeLastMessage !== null}
        onOpenChange={(o) => {
          if (!o) setBeforeLastMessage(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Fecha anterior al último viaje</AlertDialogTitle>
            <AlertDialogDescription>{beforeLastMessage}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Entendido</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
