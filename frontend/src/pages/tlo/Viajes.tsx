import { useMemo, useState, useEffect, useCallback, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useCatalogs } from "@/context/TloContext";
import { computeTrip, driverById, truckById, tripClientesLabel, tripClientIds, tripDriverNombre, tripFacturasLabel, tripFlete } from "@/lib/calc";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TripStatusesPicker, MarginBadge } from "@/components/tlo/StatusBadge";
import {
  TripParadasEditor,
  normalizeParadaEtiqueta,
  paradasToTripStops,
  type ParadaDraft,
} from "@/components/tlo/TripParadasEditor";
import { TripFormSection } from "@/components/tlo/TripFormSection";
import { ClientCombobox } from "@/components/tlo/ClientCombobox";
import { RouteCombobox } from "@/components/tlo/RouteCombobox";
import { Textarea } from "@/components/ui/textarea";
import { fmtMXN, fmtDateNumeric, fmtClockFromIso, fmtNumber, formatTripRoute, isoDay, startOfWeek, endOfWeek } from "@/lib/format";
import {
  fetchRoutes,
  fetchTruckLastKm,
  lastClosedKmFromTrips,
  fetchTripStatuses,
  fetchTripPage,
  fetchTripSequence,
  fetchOpenTrips,
  createTripStatus,
  updateTripStatus,
  deleteTripStatus,
} from "@/lib/tloApi";
import { hasApiConfigured } from "@/lib/api";
import { FEATURE_CARTA_PORTE } from "@/config/features";
import { tripBeforeLastError } from "@/lib/tripOdometer";
import { slicePage } from "@/lib/tableFilters";
import type { Driver, ModalidadCobro, RouteCatalog, Trip, TripStatusRef, TripType } from "@/types/tlo";
import { llevaTarifa, MODALIDAD_COBRO_LABEL, parseModalidadCobro, permiteTimbrar } from "@/lib/modalidadCobro";
import { ModalidadCobroSelect } from "@/components/tlo/ModalidadCobroSelect";
import {
  findStatusIdBySlug,
  tripHasStatusId,
  tripHasStatusSlug,
  tripIsClosed,
  tripIsLiquidated,
  tripIsProrated,
  tripIsTimbrado,
  TRIP_STATUS_COLOR_OPTIONS,
  SYSTEM_STATUS_CERRADO,
  SYSTEM_STATUS_EN_CURSO,
  assertNoOpenTripConflictLocal,
  openTripByTruckId,
  openTripByDriverId,
} from "@/lib/tripStatus";
import { useAuth } from "@/context/AuthContext";
import { Switch } from "@/components/ui/switch";
import {
  Plus,
  Search,
  Tags,
  Pencil,
  Trash2,
  SlidersHorizontal,
  ChevronDown,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { TableBodySkeleton } from "@/components/tlo/PageLoading";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

const emptyParadas = (): ParadaDraft[] => [{ etiqueta: "" }, { etiqueta: "" }];

type NewTripForm = {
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
  notas: string;
};

const defaultForm = (): NewTripForm => ({
  truck_id: "",
  driver_id: "",
  client_id: "",
  num_factura: "",
  fecha_salida: new Date().toISOString().slice(0, 16),
  km_inicial: 0,
  tarifa: 0,
  viaticos_entregados: 0,
  tipo_viaje: "local",
  modalidad_cobro: "factura",
  comision_override: 0,
  notas: "",
});

const emptyStatusForm = (): TripStatusRef => ({
  id: "",
  nombre: "",
  color: TRIP_STATUS_COLOR_OPTIONS[0].value,
  activo: true,
});

const MOCK_TRIP_STATUSES: TripStatusRef[] = [SYSTEM_STATUS_EN_CURSO, SYSTEM_STATUS_CERRADO];

const FILTER_TODOS = "todos";
/** Filtro por defecto: viajes en curso (slug hasta resolver el id del catálogo). */
const FILTER_EN_CURSO = "en_curso";
const FILTER_LIQUIDADO = "liquidado";
const FILTER_NO_LIQUIDADO = "no_liquidado";
const FILTER_PRORRATEADO = "prorrateado";
const FILTER_NO_PRORRATEADO = "no_prorrateado";
const FILTER_TIMBRADO = "timbrado";

const FILTERS_STORAGE_KEY = "tlo.viajes.filters";

type StoredFilters = {
  status?: string;
  driver?: string;
  truck?: string;
  client?: string;
  tipoViaje?: string;
  modalidadCobro?: string;
  fechaDesde?: string;
  fechaHasta?: string;
};

function loadStoredFilters(): StoredFilters {
  try {
    const raw = localStorage.getItem(FILTERS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredFilters) : {};
  } catch {
    return {};
  }
}

function tripMatchesStatusFilter(trip: Trip, filter: string): boolean {
  if (filter === FILTER_TODOS) return true;
  if (!filter || filter === FILTER_EN_CURSO) return tripHasStatusSlug(trip, "en_curso");
  if (filter === FILTER_LIQUIDADO) return tripIsLiquidated(trip);
  if (filter === FILTER_NO_LIQUIDADO) return !tripIsLiquidated(trip);
  if (filter === FILTER_PRORRATEADO) return tripIsProrated(trip);
  if (filter === FILTER_NO_PRORRATEADO) return !tripIsProrated(trip);
  if (filter === FILTER_TIMBRADO) return FEATURE_CARTA_PORTE && tripIsTimbrado(trip);
  return tripHasStatusId(trip, filter);
}

type SortColumn =
  | "folio"
  | "fecha"
  | "ruta"
  | "factura"
  | "operador"
  | "camion"
  | "tarifa"
  | "utilidad"
  | "margen"
  | "estado";

type SortDirection = "asc" | "desc";

type TripRow = { trip: Trip; fin: ReturnType<typeof computeTrip> };

function withServerFin(trip: Trip, drivers: Driver[]): TripRow["fin"] {
  const fin = computeTrip(trip, driverById(drivers, trip.driver_id));
  if (trip.utilidad == null && trip.margen_pct == null && trip.km_recorridos == null) return fin;
  return {
    ...fin,
    utilidad: trip.utilidad ?? fin.utilidad,
    margen_pct: trip.margen_pct ?? fin.margen_pct,
    km_recorridos: trip.km_recorridos ?? fin.km_recorridos,
  };
}

function tripStatusSortLabel(trip: Trip): string {
  return (trip.statuses ?? [])
    .map((s) => s.nombre)
    .sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }))
    .join(", ");
}

function compareSortValues(
  a: string | number | null,
  b: string | number | null,
  direction: SortDirection,
): number {
  const aNull = a === null;
  const bNull = b === null;
  if (aNull && bNull) return 0;
  if (aNull) return 1;
  if (bNull) return -1;

  let cmp: number;
  if (typeof a === "number" && typeof b === "number") {
    cmp = a - b;
  } else {
    cmp = String(a).localeCompare(String(b), "es", { numeric: true, sensitivity: "base" });
  }
  return direction === "asc" ? cmp : -cmp;
}

function getTripRowSortValue(
  row: TripRow,
  column: SortColumn,
  drivers: Parameters<typeof driverById>[0],
  trucks: Parameters<typeof truckById>[0],
): string | number | null {
  const { trip, fin } = row;
  switch (column) {
    case "folio":
      return trip.folio;
    case "fecha":
      return new Date(trip.fecha_salida).getTime();
    case "ruta":
      return formatTripRoute(trip);
    case "factura":
      return tripFacturasLabel(trip);
    case "operador": {
      const name = tripDriverNombre(trip, drivers);
      return name === "—" ? "" : name;
    }
    case "camion":
      return truckById(trucks, trip.truck_id)?.numero_economico ?? "";
    case "tarifa":
      return tripFlete(trip);
    case "utilidad":
      return tripIsClosed(trip) ? fin.utilidad : null;
    case "margen":
      return tripIsClosed(trip) ? fin.margen_pct : null;
    case "estado":
      return tripStatusSortLabel(trip);
    default:
      return "";
  }
}

function SortableTableHead({
  label,
  column,
  activeColumn,
  direction,
  onSort,
  className,
}: {
  label: string;
  column: SortColumn;
  activeColumn: SortColumn | null;
  direction: SortDirection;
  onSort: (column: SortColumn) => void;
  className?: string;
}) {
  const active = activeColumn === column;
  const Icon = active ? (direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  const alignRight = className?.includes("text-right");

  return (
    <TableHead className={className}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className={cn(
          "inline-flex items-center gap-1 font-medium hover:text-foreground",
          alignRight && "w-full justify-end",
        )}
      >
        {label}
        <Icon
          className={cn("h-3.5 w-3.5 shrink-0", !active && "text-muted-foreground opacity-60")}
        />
      </button>
    </TableHead>
  );
}

export default function Viajes() {
  const { trips, drivers, trucks, clients, createTrip, updateTrip } = useCatalogs([
    "trucks",
    "drivers",
    "clients",
  ]);
  const { hasPermission } = useAuth();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const apiMode = hasApiConfigured();
  const canManageStatuses = hasPermission("catalogos.editar");

  const [storedFilters] = useState<StoredFilters>(loadStoredFilters);
  const [tripStatuses, setTripStatuses] = useState<TripStatusRef[]>(MOCK_TRIP_STATUSES);
  const [statusesReady, setStatusesReady] = useState(!apiMode);
  const [filterStatus, setFilterStatus] = useState<string>(storedFilters.status ?? FILTER_EN_CURSO);
  const [filterDriver, setFilterDriver] = useState<string>(storedFilters.driver ?? FILTER_TODOS);
  const [filterTruck, setFilterTruck] = useState<string>(storedFilters.truck ?? FILTER_TODOS);
  const [filterClient, setFilterClient] = useState<string>(storedFilters.client ?? FILTER_TODOS);
  const [filterTipoViaje, setFilterTipoViaje] = useState<string>(
    storedFilters.tipoViaje ?? FILTER_TODOS,
  );
  const [filterModalidadCobro, setFilterModalidadCobro] = useState<string>(
    storedFilters.modalidadCobro ?? FILTER_TODOS,
  );
  const [filterFechaDesde, setFilterFechaDesde] = useState(storedFilters.fechaDesde ?? "");
  const [filterFechaHasta, setFilterFechaHasta] = useState(storedFilters.fechaHasta ?? "");
  const [search, setSearch] = useState("");
  const [sortColumn, setSortColumn] = useState<SortColumn | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [serverItems, setServerItems] = useState<Trip[]>([]);
  const [serverTotal, setServerTotal] = useState(0);
  const [listLoading, setListLoading] = useState(apiMode);
  const [listTick, setListTick] = useState(0);
  const [openTrips, setOpenTrips] = useState<Trip[]>([]);

  const toggleSort = useCallback((column: SortColumn) => {
    setSortColumn((prev) => {
      if (prev === column) {
        setSortDirection((d) => (d === "asc" ? "desc" : "asc"));
        return column;
      }
      setSortDirection("asc");
      return column;
    });
  }, []);

  const [open, setOpen] = useState(false);
  const [beforeLastMessage, setBeforeLastMessage] = useState<string | null>(null);
  const [statusesOpen, setStatusesOpen] = useState(false);
  const [manageStatusesOpen, setManageStatusesOpen] = useState(false);
  const [statusForm, setStatusForm] = useState<TripStatusRef>(emptyStatusForm);
  const [statusesLoading, setStatusesLoading] = useState(false);
  const [catalogRoutes, setCatalogRoutes] = useState<RouteCatalog[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string>("__custom__");
  const [paradas, setParadas] = useState<ParadaDraft[]>(emptyParadas);
  const [form, setForm] = useState<NewTripForm>(defaultForm);
  const [kmLoading, setKmLoading] = useState(false);

  const openSource = apiMode ? openTrips : trips;
  const openByTruck = useMemo(() => openTripByTruckId(openSource), [openSource]);
  const openByDriver = useMemo(() => openTripByDriverId(openSource), [openSource]);

  const loadTripStatuses = useCallback(async () => {
    if (apiMode) {
      setStatusesLoading(true);
      try {
        const rows = await fetchTripStatuses();
        setTripStatuses(rows);
      } catch {
        setTripStatuses(MOCK_TRIP_STATUSES);
      } finally {
        setStatusesLoading(false);
        setStatusesReady(true);
      }
    } else {
      setTripStatuses(MOCK_TRIP_STATUSES);
      setStatusesReady(true);
    }
  }, [apiMode]);

  useEffect(() => {
    void loadTripStatuses();
  }, [loadTripStatuses]);

  const activeStatuses = useMemo(
    () => tripStatuses.filter((s) => s.activo !== false),
    [tripStatuses],
  );

  const enCursoStatusId = useMemo(
    () => findStatusIdBySlug(activeStatuses, "en_curso"),
    [activeStatuses],
  );

  useEffect(() => {
    if (!statusesReady || !enCursoStatusId) return;
    if (
      filterStatus === FILTER_EN_CURSO ||
      filterStatus === SYSTEM_STATUS_EN_CURSO.id ||
      !filterStatus
    ) {
      setFilterStatus(enCursoStatusId);
      return;
    }
    if (
      filterStatus === FILTER_TODOS ||
      filterStatus === FILTER_LIQUIDADO ||
      filterStatus === FILTER_NO_LIQUIDADO ||
      filterStatus === FILTER_PRORRATEADO ||
      filterStatus === FILTER_NO_PRORRATEADO ||
      (filterStatus === FILTER_TIMBRADO && FEATURE_CARTA_PORTE)
    ) {
      return;
    }
    if (filterStatus === FILTER_TIMBRADO && !FEATURE_CARTA_PORTE) {
      setFilterStatus(enCursoStatusId);
      return;
    }
    const validIds = new Set(tripStatuses.map((s) => s.id));
    if (!validIds.has(filterStatus)) {
      setFilterStatus(enCursoStatusId);
    }
  }, [statusesReady, enCursoStatusId, filterStatus, tripStatuses]);

  const statusFilterSelectValue = useMemo(() => {
    if (filterStatus === FILTER_TODOS) return FILTER_TODOS;
    if (
      filterStatus === FILTER_LIQUIDADO ||
      filterStatus === FILTER_NO_LIQUIDADO ||
      filterStatus === FILTER_PRORRATEADO ||
      filterStatus === FILTER_NO_PRORRATEADO ||
      filterStatus === FILTER_TIMBRADO
    ) {
      return filterStatus;
    }
    if (filterStatus === FILTER_EN_CURSO || !filterStatus) {
      return enCursoStatusId ?? FILTER_EN_CURSO;
    }
    if (!activeStatuses.some((s) => s.id === filterStatus)) {
      return enCursoStatusId ?? FILTER_EN_CURSO;
    }
    return filterStatus;
  }, [filterStatus, activeStatuses, enCursoStatusId]);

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

  const openNewTripDialog = useCallback(() => {
    setParadas(emptyParadas());
    setSelectedRouteId("__custom__");
    setForm(defaultForm());
    setBeforeLastMessage(null);
    setOpen(true);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!open || !apiMode) return;
    let cancelled = false;
    void fetchOpenTrips()
      .then((rows) => {
        if (!cancelled) setOpenTrips(rows);
      })
      .catch((e) => {
        if (cancelled) return;
        setOpenTrips([]);
        toast.error(e instanceof Error ? e.message : "No se pudieron cargar los viajes abiertos");
      });
    return () => {
      cancelled = true;
    };
  }, [open, apiMode]);

  useEffect(() => {
    if (!apiMode) return;
    let cancelled = false;
    setListLoading(true);
    const status = !filterStatus || filterStatus === FILTER_EN_CURSO ? "en_curso" : filterStatus;
    void fetchTripPage({
      page,
      page_size: pageSize,
      q: debouncedSearch,
      status,
      driver_id: filterDriver,
      truck_id: filterTruck,
      client_id: filterClient,
      tipo_viaje: filterTipoViaje,
      modalidad_cobro: filterModalidadCobro,
      fecha_desde: filterFechaDesde,
      fecha_hasta: filterFechaHasta,
      sort: sortColumn ?? "fecha",
      dir: sortColumn ? sortDirection : "desc",
    })
      .then((result) => {
        if (cancelled) return;
        setServerItems(result.items);
        setServerTotal(result.total);
      })
      .catch((e) => {
        if (cancelled) return;
        setServerItems([]);
        setServerTotal(0);
        toast.error(e instanceof Error ? e.message : "No se pudo cargar viajes");
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    apiMode,
    page,
    pageSize,
    debouncedSearch,
    filterStatus,
    filterDriver,
    filterTruck,
    filterClient,
    filterTipoViaje,
    filterModalidadCobro,
    filterFechaDesde,
    filterFechaHasta,
    sortColumn,
    sortDirection,
    listTick,
  ]);

  useEffect(() => {
    if (params.get("nuevo")) {
      openNewTripDialog();
      params.delete("nuevo");
      setParams(params, { replace: true });
    }
  }, [params, setParams, openNewTripDialog]);

  useEffect(() => {
    if (form.client_id) void loadRoutes(form.client_id);
    else setCatalogRoutes([]);
  }, [form.client_id, loadRoutes]);

  // Ref para que el efecto de km no se re-ejecute (y pise ediciones manuales)
  // cuando la lista de viajes se refresca en segundo plano.
  const tripsRef = useRef(trips);
  tripsRef.current = trips;

  useEffect(() => {
    if (!form.truck_id) {
      setForm((f) => (f.km_inicial === 0 ? f : { ...f, km_inicial: 0 }));
      return;
    }
    let cancelled = false;
    setKmLoading(true);
    void (async () => {
      try {
        const km = apiMode
          ? await fetchTruckLastKm(form.truck_id)
          : lastClosedKmFromTrips(tripsRef.current, form.truck_id);
        if (!cancelled) {
          setForm((f) => ({ ...f, km_inicial: km ?? 0 }));
        }
      } catch (e) {
        if (!cancelled) {
          toast.error(
            e instanceof Error
              ? e.message
              : "No se pudo obtener el kilometraje anterior del camión",
          );
        }
      } finally {
        if (!cancelled) setKmLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [form.truck_id, apiMode]);

  const applyRoute = (routeId: string) => {
    setSelectedRouteId(routeId);
    if (routeId === "__custom__") return;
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

  const handleTripStatusesUpdated = useCallback(
    (updated: Trip) => {
      if (apiMode) {
        setServerItems((prev) => prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)));
        setListTick((n) => n + 1);
      } else {
        updateTrip(updated.id, { statuses: updated.statuses });
      }
    },
    [apiMode, updateTrip],
  );

  const [filtersOpen, setFiltersOpen] = useState(false);

  const applyFiltroHoy = useCallback(() => {
    const d = isoDay(new Date());
    setFilterFechaDesde(d);
    setFilterFechaHasta(d);
  }, []);

  const applyFiltroSemanaActual = useCallback(() => {
    const today = new Date();
    setFilterFechaDesde(isoDay(startOfWeek(today)));
    setFilterFechaHasta(isoDay(endOfWeek(today)));
  }, []);

  const activeFiltersCount = useMemo(() => {
    const defaultStatus = enCursoStatusId ?? FILTER_EN_CURSO;
    let count = 0;
    if (filterStatus !== FILTER_TODOS && filterStatus !== defaultStatus) count++;
    if (filterClient !== FILTER_TODOS) count++;
    if (filterTipoViaje !== FILTER_TODOS) count++;
    if (filterModalidadCobro !== FILTER_TODOS) count++;
    if (filterFechaDesde || filterFechaHasta) count++;
    if (filterDriver !== FILTER_TODOS) count++;
    if (filterTruck !== FILTER_TODOS) count++;
    return count;
  }, [
    filterStatus,
    filterClient,
    filterTipoViaje,
    filterModalidadCobro,
    filterFechaDesde,
    filterFechaHasta,
    filterDriver,
    filterTruck,
    enCursoStatusId,
  ]);
  const hasActiveFilters = activeFiltersCount > 0;

  useEffect(() => {
    const stored: StoredFilters = {
      status: filterStatus,
      driver: filterDriver,
      truck: filterTruck,
      client: filterClient,
      tipoViaje: filterTipoViaje,
      modalidadCobro: filterModalidadCobro,
      fechaDesde: filterFechaDesde,
      fechaHasta: filterFechaHasta,
    };
    try {
      localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(stored));
    } catch {
      // localStorage no disponible (p. ej. modo privado restringido)
    }
  }, [
    filterStatus,
    filterDriver,
    filterTruck,
    filterClient,
    filterTipoViaje,
    filterModalidadCobro,
    filterFechaDesde,
    filterFechaHasta,
  ]);

  const rows = useMemo(() => {
    if (apiMode) return [];
    return trips
      .filter((t) => tripMatchesStatusFilter(t, filterStatus))
      .filter((t) => filterClient === FILTER_TODOS || tripClientIds(t).includes(filterClient))
      .filter(
        (t) => filterTipoViaje === FILTER_TODOS || t.tipo_viaje === filterTipoViaje,
      )
      .filter(
        (t) =>
          filterModalidadCobro === FILTER_TODOS ||
          parseModalidadCobro(t.modalidad_cobro) === filterModalidadCobro,
      )
      .filter((t) => {
        if (!filterFechaDesde && !filterFechaHasta) return true;
        const day = isoDay(new Date(t.fecha_salida));
        if (filterFechaDesde && day < filterFechaDesde) return false;
        if (filterFechaHasta && day > filterFechaHasta) return false;
        return true;
      })
      .filter((t) => filterDriver === FILTER_TODOS || t.driver_id === filterDriver)
      .filter((t) => filterTruck === FILTER_TODOS || t.truck_id === filterTruck)
      .filter((t) => {
        if (!search.trim()) return true;
        const s = search.toLowerCase();
        const ruta = formatTripRoute(t).toLowerCase();
        const client = clients.find((c) => c.id === t.client_id);
        const haystack = [
          t.folio,
          t.origen,
          t.destino,
          ruta,
          t.client_nombre,
          client?.razon_social,
          client?.alias,
          tripClientesLabel(t, clients),
          tripFacturasLabel(t),
          ...tripClientIds(t).map((id) => clients.find((c) => c.id === id)?.alias),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(s);
      })
      .map((t) => ({ trip: t, fin: computeTrip(t, driverById(drivers, t.driver_id)) }));
  }, [
    trips,
    drivers,
    filterStatus,
    filterClient,
    filterTipoViaje,
    filterModalidadCobro,
    filterFechaDesde,
    filterFechaHasta,
    filterDriver,
    filterTruck,
    search,
    clients,
    apiMode,
  ]);

  const sortedRows = useMemo(() => {
    if (!sortColumn) return rows;
    return [...rows].sort((a, b) => {
      const va = getTripRowSortValue(a, sortColumn, drivers, trucks);
      const vb = getTripRowSortValue(b, sortColumn, drivers, trucks);
      return compareSortValues(va, vb, sortDirection);
    });
  }, [rows, sortColumn, sortDirection, drivers, trucks]);

  useEffect(() => {
    setPage(1);
  }, [
    search,
    filterStatus,
    filterClient,
    filterTipoViaje,
    filterModalidadCobro,
    filterFechaDesde,
    filterFechaHasta,
    filterDriver,
    filterTruck,
    pageSize,
  ]);

  const mockPage = useMemo(
    () => slicePage(sortedRows, page, pageSize),
    [sortedRows, page, pageSize],
  );

  const pageData = useMemo(() => {
    if (!apiMode) return mockPage;
    const total = serverTotal;
    const totalPages = total === 0 ? 1 : Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const start = (safePage - 1) * pageSize;
    const slice = serverItems.map((trip) => ({ trip, fin: withServerFin(trip, drivers) }));
    return {
      slice,
      total,
      totalPages,
      safePage,
      rangeStart: total === 0 ? 0 : start + 1,
      rangeEnd: total === 0 ? 0 : start + slice.length,
    };
  }, [apiMode, mockPage, serverTotal, serverItems, page, pageSize, drivers]);

  useEffect(() => {
    if (pageData.safePage !== page) setPage(pageData.safePage);
  }, [pageData.safePage, page]);

  const submit = async () => {
    if (!form.truck_id || !form.driver_id || !form.client_id) {
      toast.error("Selecciona camión, operador y cliente");
      return;
    }
    if (form.modalidad_cobro === "sin_cobro" && !(form.comision_override > 0)) {
      toast.error("Captura la comisión del operador");
      return;
    }
    if (form.modalidad_cobro === "efectivo" && !(form.tarifa > 0)) {
      toast.error("La tarifa debe ser mayor a 0");
      return;
    }
    const validParadas = paradas.filter((p) => p.etiqueta.trim());
    if (validParadas.length < 2) {
      toast.error("Indica al menos 2 paradas en la ruta");
      return;
    }
    const fechaSalidaIso = new Date(form.fecha_salida).toISOString();
    let kmCatalog = trips;
    if (apiMode) {
      try {
        kmCatalog = await fetchTripSequence(form.truck_id);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo validar el kilometraje");
        return;
      }
    }
    const beforeLast = tripBeforeLastError(kmCatalog, {
      truckId: form.truck_id,
      fechaSalida: fechaSalidaIso,
    });
    if (beforeLast) {
      setBeforeLastMessage(beforeLast);
      return;
    }
    const stops = paradasToTripStops(validParadas);
    try {
      if (!apiMode) {
        assertNoOpenTripConflictLocal(
          trips,
          { truck_id: form.truck_id, driver_id: form.driver_id },
          { trucks, drivers },
        );
      }
      const t = await createTrip({
        truck_id: form.truck_id,
        driver_id: form.driver_id,
        client_id: form.client_id,
        origen: stops[0].etiqueta,
        destino: stops[stops.length - 1].etiqueta,
        paradas: stops,
        route_id: selectedRouteId !== "__custom__" ? selectedRouteId : undefined,
        fecha_salida: fechaSalidaIso,
        km_inicial: +form.km_inicial,
        tarifa: llevaTarifa(form.modalidad_cobro) ? +form.tarifa : 0,
        viaticos_entregados: +form.viaticos_entregados,
        tipo_viaje: form.tipo_viaje,
        modalidad_cobro: form.modalidad_cobro,
        comision_override:
          form.modalidad_cobro === "sin_cobro" ? +form.comision_override : undefined,
        num_factura: permiteTimbrar(form.modalidad_cobro)
          ? form.num_factura.trim() || undefined
          : undefined,
        notas: form.notas.trim() || undefined,
      });
      toast.success(`Viaje ${t.folio} abierto`);
      setOpen(false);
      setListTick((n) => n + 1);
      nav(`/viajes/${t.id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo crear el viaje");
    }
  };

  const openNewStatus = () => {
    setStatusForm(emptyStatusForm());
    setStatusesOpen(true);
  };

  const openEditStatus = (row: TripStatusRef) => {
    setStatusForm({ ...row });
    setStatusesOpen(true);
  };

  const saveStatus = async () => {
    if (!statusForm.nombre.trim()) {
      toast.error("El nombre es obligatorio");
      return;
    }
    try {
      if (apiMode && canManageStatuses) {
        if (statusForm.id) {
          await updateTripStatus(statusForm.id, {
            nombre: statusForm.nombre,
            color: statusForm.color,
            activo: statusForm.activo,
          });
          toast.success("Estado actualizado");
        } else {
          await createTripStatus({
            nombre: statusForm.nombre.trim(),
            color: statusForm.color,
            activo: statusForm.activo,
          });
          toast.success("Estado creado");
        }
        setStatusesOpen(false);
        await loadTripStatuses();
        return;
      }
      if (!statusForm.id) {
        const id = `custom-${Date.now()}`;
        setTripStatuses((prev) => [
          ...prev,
          { ...statusForm, id, is_system: false, activo: statusForm.activo !== false },
        ]);
        toast.success("Estado creado (demo)");
      } else {
        setTripStatuses((prev) =>
          prev.map((s) => (s.id === statusForm.id ? { ...statusForm } : s)),
        );
        toast.success("Estado actualizado (demo)");
      }
      setStatusesOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al guardar estado");
    }
  };

  const removeStatus = async (row: TripStatusRef) => {
    if (row.is_system) return;
    try {
      if (apiMode && canManageStatuses) {
        await deleteTripStatus(row.id);
        toast.success("Estado eliminado");
        await loadTripStatuses();
        return;
      }
      setTripStatuses((prev) => prev.filter((s) => s.id !== row.id));
      toast.success("Estado eliminado (demo)");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al eliminar");
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 tlo-shadow-md">
        <Collapsible open={filtersOpen} onOpenChange={setFiltersOpen}>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[200px]">
              <Label className="text-xs">Buscar folio o ruta</Label>
              <div className="relative">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9"
                  placeholder="V-2026-0142, Gdl → Mty..."
                />
              </div>
            </div>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="outline" className="gap-2">
                <SlidersHorizontal className="h-4 w-4" />
                Filtros
                {hasActiveFilters && (
                  <Badge className="ml-0.5 h-5 min-w-5 justify-center rounded-full px-1.5 text-[10px] bg-primary text-primary-foreground">
                    {activeFiltersCount}
                  </Badge>
                )}
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${filtersOpen ? "rotate-180" : ""}`}
                />
              </Button>
            </CollapsibleTrigger>
            <Button variant="outline" onClick={() => setManageStatusesOpen(true)}>
              <Tags className="h-4 w-4 mr-2" /> Estados
            </Button>
            <Button
              onClick={openNewTripDialog}
              className="bg-primary text-primary-foreground hover:bg-primary-glow"
            >
              <Plus className="h-4 w-4 mr-2" /> Abrir viaje
            </Button>
          </div>
          <CollapsibleContent>
            <div className="pt-4 mt-4 border-t border-border space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Estado</Label>
                  <Select value={statusFilterSelectValue} onValueChange={setFilterStatus}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Estado" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos</SelectItem>
                      {activeStatuses.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.nombre}
                        </SelectItem>
                      ))}
                      <SelectSeparator />
                      <SelectItem value={FILTER_LIQUIDADO}>Liquidado</SelectItem>
                      <SelectItem value={FILTER_NO_LIQUIDADO}>No Liquidado</SelectItem>
                      <SelectItem value={FILTER_PRORRATEADO}>Prorrateado</SelectItem>
                      <SelectItem value={FILTER_NO_PRORRATEADO}>No Prorrateado</SelectItem>
                      {FEATURE_CARTA_PORTE && (
                        <SelectItem value={FILTER_TIMBRADO}>Timbrado</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Tipo de viaje</Label>
                  <Select value={filterTipoViaje} onValueChange={setFilterTipoViaje}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={FILTER_TODOS}>Todos</SelectItem>
                      <SelectItem value="local">Local</SelectItem>
                      <SelectItem value="foraneo">Foráneo</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Modalidad de cobro</Label>
                  <ModalidadCobroSelect
                    value={filterModalidadCobro}
                    onChange={setFilterModalidadCobro}
                    includeTodas
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs text-muted-foreground">Cliente</Label>
                  <ClientCombobox
                    clients={clients}
                    value={filterClient}
                    onChange={setFilterClient}
                    extraOptions={[{ value: FILTER_TODOS, label: "Todos" }]}
                    placeholder="Todos"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5 lg:col-span-2">
                  <Label className="text-xs text-muted-foreground">Operador</Label>
                  <Select value={filterDriver} onValueChange={setFilterDriver}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={FILTER_TODOS}>Todos</SelectItem>
                      {drivers.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 lg:col-span-2">
                  <Label className="text-xs text-muted-foreground">Camión</Label>
                  <Select value={filterTruck} onValueChange={setFilterTruck}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={FILTER_TODOS}>Todos</SelectItem>
                      {trucks.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.numero_economico}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="rounded-md border border-border/70 bg-muted/30 px-3 py-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Desde</Label>
                    <Input
                      type="date"
                      value={filterFechaDesde}
                      onChange={(e) => setFilterFechaDesde(e.target.value)}
                      className="w-full sm:w-[160px] bg-background"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Hasta</Label>
                    <Input
                      type="date"
                      value={filterFechaHasta}
                      onChange={(e) => setFilterFechaHasta(e.target.value)}
                      className="w-full sm:w-[160px] bg-background"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2 sm:pb-0.5">
                    <Button type="button" variant="outline" size="sm" className="h-9" onClick={applyFiltroHoy}>
                      Hoy
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9"
                      onClick={applyFiltroSemanaActual}
                    >
                      Semana actual
                    </Button>
                    {(filterFechaDesde || filterFechaHasta) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-9 text-muted-foreground"
                        onClick={() => {
                          setFilterFechaDesde("");
                          setFilterFechaHasta("");
                        }}
                      >
                        Limpiar fechas
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </Card>

      <Card className="tlo-shadow-md">
          <Table className="[&_th]:h-10 [&_th]:px-2 [&_td]:px-2 [&_td]:py-2.5">
          <TableHeader>
            <TableRow className="bg-secondary/50 [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-secondary/95 [&_th]:backdrop-blur-sm">
              <SortableTableHead
                label="Folio"
                column="folio"
                activeColumn={sortColumn}
                direction={sortDirection}
                onSort={toggleSort}
              />
              <SortableTableHead
                label="Fecha"
                column="fecha"
                activeColumn={sortColumn}
                direction={sortDirection}
                onSort={toggleSort}
              />
              <SortableTableHead
                label="Ruta"
                column="ruta"
                activeColumn={sortColumn}
                direction={sortDirection}
                onSort={toggleSort}
              />
              <SortableTableHead
                label="Operador"
                column="operador"
                activeColumn={sortColumn}
                direction={sortDirection}
                onSort={toggleSort}
              />
              <SortableTableHead
                label="Factura"
                column="factura"
                activeColumn={sortColumn}
                direction={sortDirection}
                onSort={toggleSort}
                className="w-16 px-1.5"
              />
              <SortableTableHead
                label="Camión"
                column="camion"
                activeColumn={sortColumn}
                direction={sortDirection}
                onSort={toggleSort}
                className="w-14 px-1.5"
              />
              <SortableTableHead
                label="Tarifa"
                column="tarifa"
                activeColumn={sortColumn}
                direction={sortDirection}
                onSort={toggleSort}
                className="text-right"
              />
              <TableHead className="text-right">Km</TableHead>
              <SortableTableHead
                label="Estado"
                column="estado"
                activeColumn={sortColumn}
                direction={sortDirection}
                onSort={toggleSort}
                className="w-[1%] px-1.5"
              />
              <SortableTableHead
                label="Utilidad"
                column="utilidad"
                activeColumn={sortColumn}
                direction={sortDirection}
                onSort={toggleSort}
                className="text-right border-l border-border/60 w-[1%] px-1.5"
              />
              <SortableTableHead
                label="Margen"
                column="margen"
                activeColumn={sortColumn}
                direction={sortDirection}
                onSort={toggleSort}
                className="text-right w-[1%] px-1.5"
              />
            </TableRow>
          </TableHeader>
          <TableBody>
            {apiMode && listLoading && pageData.slice.length === 0 ? (
              <TableBodySkeleton cols={11} />
            ) : pageData.total === 0 ? (
              <TableRow>
                <TableCell colSpan={11} className="text-center text-muted-foreground py-8">
                  Sin resultados
                </TableCell>
              </TableRow>
            ) : (
            pageData.slice.map(({ trip: t, fin }) => {
              const drNombre = tripDriverNombre(t, drivers);
              const tk = truckById(trucks, t.truck_id);
              const closed = tripIsClosed(t);
              return (
                <TableRow
                  key={t.id}
                  className="cursor-pointer hover:bg-muted/40 transition-colors"
                  onClick={() => nav(`/viajes/${t.id}`)}
                >
                  <TableCell className="font-mono font-semibold whitespace-nowrap">
                    <div className="flex flex-col gap-1">
                      <span>{t.folio}</span>
                      <Badge variant="outline" className="w-fit font-sans font-normal">
                        {MODALIDAD_COBRO_LABEL[parseModalidadCobro(t.modalidad_cobro)]}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                    {closed ? (
                      <div className="leading-tight space-y-1">
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Inicio</p>
                          <p>{fmtDateNumeric(t.fecha_salida)}</p>
                          <p className="text-xs text-muted-foreground">{fmtClockFromIso(t.fecha_salida)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Llegada</p>
                          <p>{fmtDateNumeric(t.fecha_llegada)}</p>
                          <p className="text-xs text-muted-foreground">{fmtClockFromIso(t.fecha_llegada)}</p>
                        </div>
                      </div>
                    ) : (
                      <div className="leading-tight">
                        <p>{fmtDateNumeric(t.fecha_salida)}</p>
                        <p className="text-xs text-muted-foreground">{fmtClockFromIso(t.fecha_salida)}</p>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-sm whitespace-normal break-words min-w-[8rem]">
                    {formatTripRoute(t)}
                  </TableCell>
                  <TableCell className="text-sm whitespace-normal break-words min-w-[7rem]">
                    {drNombre}
                  </TableCell>
                  <TableCell
                    className="font-mono text-xs w-16 max-w-16 px-1.5 truncate"
                    title={tripFacturasLabel(t) || undefined}
                  >
                    {tripFacturasLabel(t) || "—"}
                  </TableCell>
                  <TableCell
                    className="font-mono text-xs w-14 max-w-14 px-1.5 truncate"
                    title={tk?.numero_economico ?? t.truck_numero}
                  >
                    {tk?.numero_economico ?? t.truck_numero}
                  </TableCell>
                  <TableCell className="text-right tabular-nums whitespace-nowrap">{fmtMXN(tripFlete(t))}</TableCell>
                  <TableCell className="text-right font-mono text-sm tabular-nums whitespace-nowrap">
                    {closed && t.km_final != null ? (
                      <div className="leading-tight space-y-1">
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Inicial</p>
                          <p>{fmtNumber(t.km_inicial)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Final</p>
                          <p>{fmtNumber(t.km_final)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Recorridos</p>
                          <p>{fmtNumber(fin.km_recorridos)}</p>
                        </div>
                      </div>
                    ) : (
                      fmtNumber(t.km_inicial)
                    )}
                  </TableCell>
                  <TableCell
                    className="w-[1%] max-w-[7.5rem] px-1.5 [&_.inline-flex]:text-[10px] [&_.inline-flex]:px-1.5 [&_.inline-flex]:py-0 [&_.inline-flex]:leading-tight"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <TripStatusesPicker
                      trip={t}
                      catalog={tripStatuses}
                      onUpdated={handleTripStatusesUpdated}
                    />
                  </TableCell>
                  <TableCell
                    className={cn(
                      "text-right font-semibold text-xs tabular-nums border-l border-border/60 w-[1%] px-1.5 whitespace-nowrap",
                      closed && (fin.utilidad >= 0 ? "text-success" : "text-destructive"),
                    )}
                  >
                    {closed ? fmtMXN(fin.utilidad) : "—"}
                  </TableCell>
                  <TableCell className="text-right w-[1%] px-1.5 [&>*]:h-5 [&>*]:px-1.5 [&>*]:text-[10px] [&>*]:leading-none">
                    {closed ? (
                      <MarginBadge pct={fin.margen_pct} />
                    ) : (
                      <span className="text-muted-foreground text-xs">—</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })
            )}
          </TableBody>
        </Table>
      </Card>

      {pageData.total > 0 ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-sm text-muted-foreground">
          <p>
            Mostrando{" "}
            <span className="text-foreground font-medium">
              {pageData.rangeStart}–{pageData.rangeEnd}
            </span>{" "}
            de <span className="text-foreground font-medium">{pageData.total}</span>
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Label className="text-xs whitespace-nowrap">Por página</Label>
              <Select
                value={String(pageSize)}
                onValueChange={(v) => {
                  setPageSize(Number(v));
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-[80px] h-8" aria-label="Filas por página">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="10">10</SelectItem>
                  <SelectItem value="20">20</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <span className="text-xs whitespace-nowrap" aria-live="polite">
              Página {pageData.safePage} de {pageData.totalPages}
            </span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1 px-2"
                disabled={pageData.safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Página anterior"
              >
                <ChevronLeft className="h-4 w-4" />
                <span className="hidden sm:inline">Anterior</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1 px-2"
                disabled={pageData.safePage >= pageData.totalPages}
                onClick={() => setPage((p) => p + 1)}
                aria-label="Página siguiente"
              >
                <span className="hidden sm:inline">Siguiente</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[95vh] overflow-y-auto gap-0 p-0">
          <DialogHeader className="px-6 pt-6 pb-4 border-b">
            <DialogTitle>Abrir nuevo viaje</DialogTitle>
            <DialogDescription>
              Asigna unidad y operador, define la ruta y captura tarifas. Las notas son internas.
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 py-4 space-y-4">
            <TripFormSection title="Asignación" description="Camión, operador y cliente">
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
                      {drivers
                        .filter((d) => d.estatus === "activo")
                        .map((d) => {
                          const busy = openByDriver.get(d.id);
                          return (
                            <SelectItem key={d.id} value={d.id} disabled={Boolean(busy)}>
                              {d.nombre}
                              {busy ? ` (en curso — ${busy.folio})` : ""}
                            </SelectItem>
                          );
                        })}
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
                      setSelectedRouteId("__custom__");
                      setParadas(emptyParadas());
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
                <TripParadasEditor
                  paradas={paradas}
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
                    disabled={kmLoading}
                    onChange={(e) => setForm({ ...form, km_inicial: +e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Modalidad de cobro</Label>
                  <ModalidadCobroSelect
                    value={form.modalidad_cobro}
                    onChange={(v) =>
                      setForm({ ...form, modalidad_cobro: v as ModalidadCobro, num_factura: v === "factura" ? form.num_factura : "" })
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

            <TripFormSection title="Notas" description="Observaciones internas (opcional)">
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
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={submit} className="bg-primary text-primary-foreground hover:bg-primary-glow">
              Abrir viaje
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={beforeLastMessage !== null}
        onOpenChange={(o) => !o && setBeforeLastMessage(null)}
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

      <Dialog open={manageStatusesOpen} onOpenChange={setManageStatusesOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Estados de viaje</DialogTitle>
          </DialogHeader>
          <div className="flex justify-end mb-2">
            <Button size="sm" onClick={openNewStatus}>
              <Plus className="h-4 w-4 mr-1" /> Nuevo estado
            </Button>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Color</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead className="w-[90px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tripStatuses.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>{s.nombre}</TableCell>
                  <TableCell>
                    <span
                      className="inline-block h-4 w-4 rounded-full border"
                      style={{ backgroundColor: s.color }}
                    />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {s.is_system ? "Sistema" : s.activo === false ? "Inactivo" : "Personalizado"}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1 justify-end">
                      <Button variant="ghost" size="icon" onClick={() => openEditStatus(s)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      {!s.is_system && (
                        <Button variant="ghost" size="icon" onClick={() => void removeStatus(s)}>
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </DialogContent>
      </Dialog>

      <Dialog open={statusesOpen} onOpenChange={setStatusesOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{statusForm.id ? "Editar estado" : "Nuevo estado"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Nombre</Label>
              <Input
                value={statusForm.nombre}
                onChange={(e) => setStatusForm({ ...statusForm, nombre: e.target.value })}
                placeholder="Pendiente factura"
                disabled={!!statusForm.is_system}
              />
            </div>
            <div>
              <Label>Color</Label>
              <Select
                value={statusForm.color}
                onValueChange={(v) => setStatusForm({ ...statusForm, color: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRIP_STATUS_COLOR_OPTIONS.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-3 w-3 rounded-full border"
                          style={{ backgroundColor: c.value }}
                        />
                        {c.label}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {!statusForm.is_system && (
              <div className="flex items-center gap-2">
                <Switch
                  checked={statusForm.activo !== false}
                  onCheckedChange={(v) => setStatusForm({ ...statusForm, activo: v })}
                />
                <Label>Activo</Label>
              </div>
            )}
            {statusForm.is_system && (
              <p className="text-xs text-muted-foreground">
                Estado de sistema: no se puede eliminar ni renombrar.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStatusesOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={() => void saveStatus()} disabled={statusesLoading}>
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
