import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Truck, Driver, Client, Trip, FuelLoad, Expense, SystemUser, RoleDefinition, Permission, UserRole } from "@/types/tlo";
import { mockTrucks, mockDrivers, mockClients, mockTrips, mockSystemUsers, mockRoles } from "@/data/mockData";
import { hasApiConfigured, apiFetch, readJson } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import {
  deactivateDriver,
  fetchUsersAndRoles,
  normalizeClient,
  normalizeDriver,
  normalizeExpense,
  normalizeFuel,
  normalizeTrip,
  normalizeTruck,
} from "@/lib/tloApi";
import {
  SYSTEM_STATUS_CERRADO,
  SYSTEM_STATUS_EN_CURSO,
  assertNoOpenTripConflictLocal,
} from "@/lib/tripStatus";

interface TloState {
  trucks: Truck[];
  drivers: Driver[];
  clients: Client[];
  trips: Trip[];
  systemUsers: SystemUser[];
  roles: RoleDefinition[];
  trucksLoading: boolean;
  driversLoading: boolean;
  clientsLoading: boolean;
  usersLoading: boolean;
  trucksReady: boolean;
  driversReady: boolean;
  clientsReady: boolean;
  usersReady: boolean;
  catalogError: string | null;
  loadTrucks: (force?: boolean) => Promise<void>;
  loadDrivers: (force?: boolean) => Promise<void>;
  loadClients: (force?: boolean) => Promise<void>;
  loadUsers: (force?: boolean) => Promise<void>;
  upsertTruck: (t: Truck) => Promise<void>;
  upsertDriver: (d: Driver) => Promise<void>;
  upsertClient: (c: Client) => Promise<void>;
  upsertSystemUser: (u: SystemUser, password?: string) => Promise<void>;
  toggleSystemUserStatus: (id: string) => void;
  updateRolePermissions: (role: UserRole, permisos: Permission[]) => void;
  createTrip: (t: Omit<Trip, "id" | "folio" | "fuel" | "expenses" | "statuses">) => Promise<Trip>;
  updateTrip: (id: string, patch: Partial<Trip>) => void;
  replaceTrip: (trip: Trip) => void;
  addFuel: (tripId: string, fuel: Omit<FuelLoad, "id">) => Promise<void>;
  removeFuel: (tripId: string, fuelId: string) => Promise<void>;
  addExpense: (tripId: string, e: Omit<Expense, "id">) => Promise<void>;
  removeExpense: (tripId: string, eid: string) => void;
  closeTrip: (id: string, data: { km_final: number; fecha_llegada: string; num_factura?: string; notas?: string }) => Promise<void>;
  /** Marca la unidad como baja (no borra el registro en base de datos). */
  deleteTruck: (id: string) => Promise<void>;
  /** Marca el operador como inactivo / baja lógica (no borra el registro). */
  deleteDriver: (id: string, motivo_baja: string) => Promise<void>;
}

const TloCtx = createContext<TloState | null>(null);

const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mockNextFolio(truckId: string, trucks: Truck[], trips: Trip[]): string {
  const truck = trucks.find((x) => x.id === truckId);
  const prefix = truck?.prefijo_folio?.trim() || truck?.numero_economico.trim() || "VIAJE";
  const re = new RegExp(`^${escapeRegex(prefix)}-(\\d+)$`);
  let maxSeq = 0;
  for (const trip of trips) {
    const m = trip.folio.match(re);
    if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
  }
  return `${prefix}-${maxSeq + 1}`;
}

export const TloProvider = ({ children }: { children: ReactNode }) => {
  const { user, permissions, hasApiSession } = useAuth();
  const apiLive = hasApiConfigured() && hasApiSession && !!user;
  const canManageUsers = permissions.includes("usuarios.gestionar");

  const [trucks, setTrucks] = useState<Truck[]>(() => (hasApiConfigured() ? [] : mockTrucks));
  const [drivers, setDrivers] = useState<Driver[]>(() => (hasApiConfigured() ? [] : mockDrivers));
  const [clients, setClients] = useState<Client[]>(() => (hasApiConfigured() ? [] : mockClients));
  const [trips, setTrips] = useState<Trip[]>(() => (hasApiConfigured() ? [] : mockTrips));
  const [systemUsers, setSystemUsers] = useState<SystemUser[]>(() => (hasApiConfigured() ? [] : mockSystemUsers));
  const [roles, setRoles] = useState<RoleDefinition[]>(() => (hasApiConfigured() ? [] : mockRoles));
  const [trucksLoading, setTrucksLoading] = useState(false);
  const [driversLoading, setDriversLoading] = useState(false);
  const [clientsLoading, setClientsLoading] = useState(false);
  const [usersLoading, setUsersLoading] = useState(false);
  const [trucksReady, setTrucksReady] = useState(() => !hasApiConfigured());
  const [driversReady, setDriversReady] = useState(() => !hasApiConfigured());
  const [clientsReady, setClientsReady] = useState(() => !hasApiConfigured());
  const [usersReady, setUsersReady] = useState(() => !hasApiConfigured());
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const sessionRef = useRef(user?.id ?? "");
  sessionRef.current = user?.id ?? "";
  const loadedFor = useRef({ trucks: "", drivers: "", clients: "", users: "" });

  const loadTrucks = useCallback(async (force = false) => {
    const session = sessionRef.current;
    if (!hasApiConfigured() || !session || !hasApiSession) return;
    if (!force && loadedFor.current.trucks === session) return;
    setTrucksLoading(true);
    try {
      const res = await apiFetch("/trucks");
      const json = await readJson<unknown[]>(res);
      if (sessionRef.current !== session) return;
      setTrucks(json.map((row) => normalizeTruck(row as Record<string, unknown>)));
      loadedFor.current.trucks = session;
      setTrucksReady(true);
    } catch (e) {
      if (sessionRef.current !== session) return;
      setCatalogError(e instanceof Error ? e.message : "Error al cargar camiones");
      setTrucksReady(true);
    } finally {
      if (sessionRef.current === session) setTrucksLoading(false);
    }
  }, [hasApiSession, user?.id]);

  const loadDrivers = useCallback(async (force = false) => {
    const session = sessionRef.current;
    if (!hasApiConfigured() || !session || !hasApiSession) return;
    if (!force && loadedFor.current.drivers === session) return;
    setDriversLoading(true);
    try {
      const res = await apiFetch("/drivers");
      const json = await readJson<unknown[]>(res);
      if (sessionRef.current !== session) return;
      setDrivers(json.map((row) => normalizeDriver(row as Record<string, unknown>)));
      loadedFor.current.drivers = session;
      setDriversReady(true);
    } catch (e) {
      if (sessionRef.current !== session) return;
      setCatalogError(e instanceof Error ? e.message : "Error al cargar operadores");
      setDriversReady(true);
    } finally {
      if (sessionRef.current === session) setDriversLoading(false);
    }
  }, [hasApiSession, user?.id]);

  const loadClients = useCallback(async (force = false) => {
    const session = sessionRef.current;
    if (!hasApiConfigured() || !session || !hasApiSession) return;
    if (!force && loadedFor.current.clients === session) return;
    setClientsLoading(true);
    try {
      const res = await apiFetch("/clients");
      const json = await readJson<unknown[]>(res);
      if (sessionRef.current !== session) return;
      setClients(json.map((row) => normalizeClient(row as Record<string, unknown>)));
      loadedFor.current.clients = session;
      setClientsReady(true);
    } catch (e) {
      if (sessionRef.current !== session) return;
      setCatalogError(e instanceof Error ? e.message : "Error al cargar clientes");
      setClientsReady(true);
    } finally {
      if (sessionRef.current === session) setClientsLoading(false);
    }
  }, [hasApiSession, user?.id]);

  const loadUsers = useCallback(async (force = false) => {
    const session = sessionRef.current;
    if (!hasApiConfigured() || !session || !hasApiSession) return;
    if (!canManageUsers) {
      setSystemUsers([]);
      setRoles([]);
      loadedFor.current.users = session;
      setUsersReady(true);
      return;
    }
    if (!force && loadedFor.current.users === session) return;
    setUsersLoading(true);
    try {
      const ur = await fetchUsersAndRoles();
      if (sessionRef.current !== session) return;
      setSystemUsers(ur.systemUsers);
      setRoles(ur.roles);
      loadedFor.current.users = session;
      setUsersReady(true);
    } catch (e) {
      if (sessionRef.current !== session) return;
      setCatalogError(e instanceof Error ? e.message : "Error al cargar usuarios");
      setUsersReady(true);
    } finally {
      if (sessionRef.current === session) setUsersLoading(false);
    }
  }, [hasApiSession, canManageUsers, user?.id]);

  useEffect(() => {
    if (!hasApiConfigured()) return;
    loadedFor.current = { trucks: "", drivers: "", clients: "", users: "" };
    if (!user) {
      setTrucks([]);
      setDrivers([]);
      setClients([]);
      setTrips([]);
      setSystemUsers([]);
      setRoles([]);
      setTrucksReady(false);
      setDriversReady(false);
      setClientsReady(false);
      setUsersReady(false);
      setCatalogError(null);
      return;
    }
    if (!hasApiSession) {
      setTrucks(mockTrucks);
      setDrivers(mockDrivers);
      setClients(mockClients);
      setTrips(mockTrips);
      setSystemUsers(mockSystemUsers);
      setRoles(mockRoles);
      setTrucksReady(true);
      setDriversReady(true);
      setClientsReady(true);
      setUsersReady(true);
      setCatalogError(null);
      return;
    }
    setTrucks([]);
    setDrivers([]);
    setClients([]);
    setTrips([]);
    setSystemUsers([]);
    setRoles([]);
    setTrucksReady(false);
    setDriversReady(false);
    setClientsReady(false);
    setUsersReady(false);
    setCatalogError(null);
  }, [user?.id, hasApiSession]);

  const upsertTruck = useCallback(
    async (t: Truck) => {
      if (apiLive) {
        try {
          const body = {
            numero_economico: t.numero_economico,
            placas: t.placas,
            folio_tag: t.folio_tag || undefined,
            marca: t.marca,
            modelo: t.modelo,
            anio: t.anio,
            rendimiento_esperado: t.rendimiento_esperado,
            costo_km_ref: t.costo_km_ref,
            estatus: t.estatus,
            config_vehicular: t.config_vehicular || undefined,
            perm_sct: t.perm_sct || undefined,
            num_permiso_sct: t.num_permiso_sct || undefined,
            peso_bruto_vehicular: t.peso_bruto_vehicular || undefined,
            aseguradora_resp_civil: t.aseguradora_resp_civil || undefined,
            poliza_resp_civil: t.poliza_resp_civil || undefined,
            vin: t.vin || undefined,
            capacidad_carga_kg: t.capacidad_carga_kg || undefined,
          };
          if (t.id) {
            const r = await apiFetch(`/trucks/${t.id}`, { method: "PATCH", body: JSON.stringify(body) });
            await readJson(r);
          } else {
            const r = await apiFetch("/trucks", { method: "POST", body: JSON.stringify(body) });
            await readJson(r);
          }
          await loadTrucks(true);
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Error al guardar camión";
          setCatalogError(msg);
          throw e;
        }
        return;
      }
      setTrucks((prev) => {
        const i = prev.findIndex((x) => x.id === t.id);
        if (i === -1) {
          const prefijo = t.prefijo_folio?.trim() || t.numero_economico.trim();
          return [...prev, { ...t, id: t.id || uid("t"), prefijo_folio: prefijo }];
        }
        const c = [...prev];
        c[i] = { ...t, prefijo_folio: prev[i].prefijo_folio || t.numero_economico.trim() };
        return c;
      });
    },
    [apiLive, loadTrucks],
  );

  const deleteTruck = useCallback(
    async (id: string) => {
      if (apiLive) {
        try {
          const r = await apiFetch(`/trucks/${id}`, { method: "DELETE" });
          await readJson(r);
          await loadTrucks(true);
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Error al dar de baja el camión";
          setCatalogError(msg);
          throw e;
        }
        return;
      }
      setTrucks((prev) => prev.filter((x) => x.id !== id));
    },
    [apiLive, loadTrucks],
  );

  const deleteDriver = useCallback(
    async (id: string, motivo_baja: string) => {
      const motivo = motivo_baja.trim();
      if (!motivo) {
        const err = new Error("El motivo de baja es obligatorio");
        setCatalogError(err.message);
        throw err;
      }
      if (apiLive) {
        try {
          await deactivateDriver(id, motivo);
          await loadDrivers(true);
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Error al dar de baja el operador";
          setCatalogError(msg);
          throw e;
        }
        return;
      }
      setDrivers((prev) =>
        prev.map((x) =>
          x.id === id
            ? { ...x, estatus: "inactivo" as const, motivo_baja: motivo, fecha_baja: new Date().toISOString() }
            : x,
        ),
      );
    },
    [apiLive, loadDrivers],
  );

  const upsertDriver = useCallback(
    async (d: Driver) => {
      if (apiLive) {
        try {
          const body: Record<string, unknown> = {
            nombre: d.nombre,
            telefono: d.telefono,
            licencia: d.licencia,
            fecha_ingreso: d.fecha_ingreso.slice(0, 10),
            comision_tipo: d.comision_tipo,
            comision_valor_local: d.comision_valor_local,
            comision_valor_foraneo: d.comision_valor_foraneo,
            estatus: d.estatus,
            rfc: d.rfc || undefined,
            licencia_federal: d.licencia_federal || undefined,
            tipo_figura: d.tipo_figura || "01",
            curp: d.curp || undefined,
            email: d.email || undefined,
            numero_empleado: d.numero_empleado || undefined,
            calle: d.calle || undefined,
            numero_exterior: d.numero_exterior || undefined,
            numero_interior: d.numero_interior || undefined,
            colonia: d.colonia || undefined,
            localidad: d.localidad || undefined,
            municipio: d.municipio || undefined,
            estado: d.estado || undefined,
            cp: d.cp || undefined,
            pais: d.pais || undefined,
            truck_id: d.truck_id || null,
            puesto: d.puesto || undefined,
          };
          if (d.estatus === "inactivo" && d.motivo_baja?.trim()) {
            body.motivo_baja = d.motivo_baja.trim();
          }
          if (d.id) {
            const r = await apiFetch(`/drivers/${d.id}`, { method: "PATCH", body: JSON.stringify(body) });
            await readJson(r);
          } else {
            const r = await apiFetch("/drivers", { method: "POST", body: JSON.stringify(body) });
            await readJson(r);
          }
          await loadDrivers(true);
        } catch (e) {
          setCatalogError(e instanceof Error ? e.message : "Error al guardar operador");
          throw e;
        }
        return;
      }
      setDrivers((prev) => {
        const withId = { ...d, id: d.id || uid("d") };
        if (withId.estatus === "inactivo" && !withId.fecha_baja) {
          withId.fecha_baja = new Date().toISOString();
        }
        if (withId.estatus === "activo") {
          withId.fecha_baja = undefined;
        }
        const i = prev.findIndex((x) => x.id === withId.id);
        if (i === -1) return [...prev, withId];
        const c = [...prev];
        c[i] = withId;
        return c;
      });
    },
    [apiLive, loadDrivers],
  );

  const upsertClient = useCallback(
    async (c: Client) => {
      if (apiLive) {
        try {
          const body = {
            razon_social: c.razon_social,
            alias: c.alias?.trim() || null,
            rfc: c.rfc,
            contacto: c.contacto,
            telefono: c.telefono,
            calle: c.calle || undefined,
            colonia: c.colonia || undefined,
            municipio: c.municipio || undefined,
            estado: c.estado || undefined,
            cp: c.cp || undefined,
            pais: c.pais || undefined,
            numero_exterior: c.numero_exterior || undefined,
            numero_interior: c.numero_interior || undefined,
            localidad: c.localidad || undefined,
            email: c.email || undefined,
            regimen_fiscal: c.regimen_fiscal || undefined,
            estatus: c.estatus || "activo",
            observaciones: c.observaciones || undefined,
            dias_credito: c.dias_credito ?? null,
            colonia_clave: c.colonia_clave || undefined,
            municipio_clave: c.municipio_clave || undefined,
            localidad_clave: c.localidad_clave || undefined,
          };
          if (c.id) {
            const r = await apiFetch(`/clients/${c.id}`, { method: "PATCH", body: JSON.stringify(body) });
            await readJson(r);
          } else {
            const r = await apiFetch("/clients", { method: "POST", body: JSON.stringify(body) });
            await readJson(r);
          }
          await loadClients(true);
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Error al guardar cliente";
          setCatalogError(msg);
          throw e;
        }
        return;
      }
      setClients((prev) => {
        const i = prev.findIndex((x) => x.id === c.id);
        if (i === -1) return [...prev, { ...c, id: c.id || uid("c") }];
        const cp = [...prev];
        cp[i] = c;
        return cp;
      });
    },
    [apiLive, loadClients],
  );

  const upsertSystemUser = useCallback(
    async (u: SystemUser, password?: string) => {
      if (apiLive) {
        try {
          if (u.id) {
            const body: Record<string, unknown> = {
              nombre: u.nombre,
              email: u.email,
              role: u.role,
              estatus: u.estatus,
            };
            if (password && password.length > 0) body.password = password;
            const r = await apiFetch(`/users/${u.id}`, {
              method: "PATCH",
              body: JSON.stringify(body),
            });
            await readJson(r);
          } else {
            if (!password || password.length < 6) {
              throw new Error("La contraseña debe tener al menos 6 caracteres");
            }
            const r = await apiFetch("/users", {
              method: "POST",
              body: JSON.stringify({
                nombre: u.nombre,
                email: u.email,
                role: u.role,
                estatus: u.estatus,
                password,
              }),
            });
            await readJson(r);
          }
          await loadUsers(true);
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Error al guardar usuario";
          setCatalogError(msg);
          throw e;
        }
        return;
      }
      setSystemUsers((prev) => {
        const i = prev.findIndex((x) => x.id === u.id);
        if (i === -1) return [...prev, { ...u, id: u.id || uid("u"), creado_en: u.creado_en || new Date().toISOString() }];
        const c = [...prev];
        c[i] = u;
        return c;
      });
    },
    [apiLive, loadUsers],
  );

  const toggleSystemUserStatus = useCallback(
    (id: string) => {
      if (apiLive) {
        void (async () => {
          try {
            const u = systemUsers.find((x) => x.id === id);
            if (!u) return;
            const next = u.estatus === "activo" ? "inactivo" : "activo";
            const r = await apiFetch(`/users/${id}/status`, {
              method: "PATCH",
              body: JSON.stringify({ estatus: next }),
            });
            await readJson(r);
            await loadUsers(true);
          } catch (e) {
            setCatalogError(e instanceof Error ? e.message : "Error al cambiar estatus");
          }
        })();
        return;
      }
      setSystemUsers((prev) =>
        prev.map((x) => (x.id === id ? { ...x, estatus: x.estatus === "activo" ? "inactivo" : "activo" } : x)),
      );
    },
    [apiLive, loadUsers, systemUsers],
  );

  const updateRolePermissions = useCallback(
    (role: UserRole, permisos: Permission[]) => {
      if (role === "admin") return;
      if (apiLive) {
        void (async () => {
          try {
            const r = await apiFetch(`/roles/${role}/permissions`, {
              method: "PUT",
              body: JSON.stringify({ permisos }),
            });
            await readJson(r);
            await loadUsers(true);
          } catch (e) {
            setCatalogError(e instanceof Error ? e.message : "Error al actualizar permisos");
          }
        })();
        return;
      }
      setRoles((prev) => prev.map((x) => (x.role === role ? { ...x, permisos } : x)));
    },
    [apiLive, loadUsers],
  );

  const createTrip = useCallback(
    async (data: Omit<Trip, "id" | "folio" | "fuel" | "expenses" | "statuses">): Promise<Trip> => {
      if (apiLive) {
        try {
          const body: Record<string, unknown> = {
            truck_id: data.truck_id,
            driver_id: data.driver_id,
            client_id: data.client_id,
            fecha_salida: data.fecha_salida,
            km_inicial: data.km_inicial,
            tarifa: data.tarifa,
            viaticos_entregados: data.viaticos_entregados ?? 0,
            tipo_viaje: data.tipo_viaje ?? "local",
            modalidad_cobro: data.modalidad_cobro ?? "factura",
            ...(data.comision_override != null ? { comision_override: data.comision_override } : {}),
            ...(data.num_factura?.trim() ? { num_factura: data.num_factura.trim() } : {}),
            ...(data.notas?.trim() ? { notas: data.notas.trim() } : {}),
            ...(data.route_id ? { route_id: data.route_id } : {}),
          };
          if (data.paradas && data.paradas.length >= 2) {
            body.paradas = data.paradas.map((p) =>
              p.client_ubicacion_id
                ? { etiqueta: p.etiqueta, client_ubicacion_id: p.client_ubicacion_id }
                : p.etiqueta,
            );
          } else {
            body.origen = data.origen;
            body.destino = data.destino;
          }
          const r = await apiFetch("/trips", {
            method: "POST",
            body: JSON.stringify(body),
          });
          const j = await readJson<Record<string, unknown>>(r);
          const trip = normalizeTrip(j);
          setTrips((prev) => [trip, ...prev.filter((x) => x.id !== trip.id)]);
          return trip;
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Error al crear viaje";
          setCatalogError(msg);
          throw e;
        }
      }
      assertNoOpenTripConflictLocal(
        trips,
        { truck_id: data.truck_id, driver_id: data.driver_id },
        { trucks, drivers },
      );
      const id = uid("v");
      const folio = mockNextFolio(data.truck_id, trucks, trips);
      const trip: Trip = {
        ...data,
        id,
        folio,
        fuel: [],
        expenses: [],
        tipo_viaje: data.tipo_viaje ?? "local",
        modalidad_cobro: data.modalidad_cobro ?? "factura",
        statuses: [SYSTEM_STATUS_EN_CURSO],
      };
      setTrips((prev) => [trip, ...prev]);
      return trip;
    },
    [apiLive, trucks, drivers, trips],
  );

  const updateTrip = useCallback(
    (id: string, patch: Partial<Trip>) => {
      if (apiLive) {
        void (async () => {
          try {
            const body: Record<string, unknown> = { ...patch };
            if (patch.fecha_salida) body.fecha_salida = patch.fecha_salida;
            if (patch.paradas && patch.paradas.length >= 2) {
              body.paradas = patch.paradas.map((p) =>
                p.client_ubicacion_id
                  ? { etiqueta: p.etiqueta, client_ubicacion_id: p.client_ubicacion_id }
                  : p.etiqueta,
              );
              delete body.origen;
              delete body.destino;
            }
            const r = await apiFetch(`/trips/${id}`, { method: "PATCH", body: JSON.stringify(body) });
            const j = await readJson<Record<string, unknown>>(r);
            const next = normalizeTrip(j);
            setTrips((prev) => prev.map((t) => (t.id === id ? next : t)));
          } catch (e) {
            setCatalogError(e instanceof Error ? e.message : "Error al actualizar viaje");
          }
        })();
        return;
      }
      setTrips((prev) => {
        const current = prev.find((t) => t.id === id);
        if (!current) return prev;
        if (patch.truck_id !== undefined || patch.driver_id !== undefined) {
          assertNoOpenTripConflictLocal(
            prev,
            {
              truck_id: patch.truck_id ?? current.truck_id,
              driver_id: patch.driver_id ?? current.driver_id,
              excludeTripId: id,
            },
            { trucks, drivers },
          );
        }
        return prev.map((t) => (t.id === id ? { ...t, ...patch } : t));
      });
    },
    [apiLive, trucks, drivers],
  );

  const replaceTrip = useCallback((trip: Trip) => {
    setTrips((prev) => prev.map((t) => (t.id === trip.id ? trip : t)));
  }, []);

  const addFuel = useCallback(
    async (tripId: string, fuel: Omit<FuelLoad, "id">) => {
      if (apiLive) {
        try {
          const r = await apiFetch(`/trips/${tripId}/fuel`, {
            method: "POST",
            body: JSON.stringify({
              litros: fuel.litros,
              precio_litro: fuel.precio_litro,
              ubicacion: fuel.ubicacion,
              fecha: fuel.fecha,
              es_foraneo: fuel.es_foraneo ?? false,
              estacion_nombre: fuel.estacion_nombre,
              es_estacion_empresa: fuel.es_estacion_empresa,
              comprobante_url: fuel.comprobante_url,
            }),
          });
          const j = await readJson<Record<string, unknown>>(r);
          const row = normalizeFuel(j);
          setTrips((prev) =>
            prev.map((t) => (t.id === tripId ? { ...t, fuel: [...t.fuel, row] } : t)),
          );
        } catch (e) {
          setCatalogError(e instanceof Error ? e.message : "Error al registrar diesel");
          throw e;
        }
        return;
      }
      setTrips((prev) =>
        prev.map((t) =>
          t.id === tripId ? { ...t, fuel: [...t.fuel, { ...fuel, id: uid("f") }] } : t,
        ),
      );
    },
    [apiLive],
  );

  const removeFuel = useCallback(
    async (tripId: string, fuelId: string) => {
      if (apiLive) {
        try {
          const r = await apiFetch(`/trips/${tripId}/fuel/${fuelId}`, { method: "DELETE" });
          if (!r.ok) await readJson(r);
          setTrips((prev) =>
            prev.map((t) => (t.id === tripId ? { ...t, fuel: t.fuel.filter((f) => f.id !== fuelId) } : t)),
          );
        } catch (e) {
          setCatalogError(e instanceof Error ? e.message : "Error al eliminar carga");
          throw e;
        }
        return;
      }
      setTrips((prev) =>
        prev.map((t) => (t.id === tripId ? { ...t, fuel: t.fuel.filter((f) => f.id !== fuelId) } : t)),
      );
    },
    [apiLive],
  );

  const addExpense = useCallback(
    async (tripId: string, e: Omit<Expense, "id">) => {
      if (apiLive) {
        try {
          const r = await apiFetch(`/trips/${tripId}/expenses`, {
            method: "POST",
            body: JSON.stringify({
              categoria: e.categoria,
              tipo: e.tipo ?? "gasto",
              descripcion: e.descripcion,
              monto: e.monto,
              monto_comprobado: e.monto_comprobado,
              visible_en_liquidacion: e.tipo === "ingreso" ? e.visible_en_liquidacion : false,
              fecha: e.fecha,
              supplier_id: e.tipo === "gasto" ? e.supplier_id || null : null,
              pagado: e.tipo === "gasto" ? Boolean(e.pagado) : false,
              forma_pago: e.tipo === "gasto" ? e.forma_pago || null : null,
              genera_cxc: e.tipo === "gasto" ? Boolean(e.genera_cxc) : false,
            }),
          });
          const j = await readJson<Record<string, unknown>>(r);
          const row = normalizeExpense(j);
          setTrips((prev) =>
            prev.map((t) => (t.id === tripId ? { ...t, expenses: [...t.expenses, row] } : t)),
          );
        } catch (err) {
          setCatalogError(err instanceof Error ? err.message : "Error al registrar gasto");
          throw err;
        }
        return;
      }
      setTrips((prev) =>
        prev.map((t) =>
          t.id === tripId ? { ...t, expenses: [...t.expenses, { ...e, id: uid("e") }] } : t,
        ),
      );
    },
    [apiLive],
  );

  const removeExpense = useCallback(
    (tripId: string, eid: string) => {
      if (apiLive) {
        void (async () => {
          try {
            const r = await apiFetch(`/trips/${tripId}/expenses/${eid}`, { method: "DELETE" });
            if (!r.ok) await readJson(r);
            setTrips((prev) =>
              prev.map((t) =>
                t.id === tripId ? { ...t, expenses: t.expenses.filter((e) => e.id !== eid) } : t,
              ),
            );
          } catch (e) {
            setCatalogError(e instanceof Error ? e.message : "Error al eliminar gasto");
          }
        })();
        return;
      }
      setTrips((prev) =>
        prev.map((t) =>
          t.id === tripId ? { ...t, expenses: t.expenses.filter((e) => e.id !== eid) } : t,
        ),
      );
    },
    [apiLive],
  );

  const closeTrip = useCallback(
    async (id: string, data: { km_final: number; fecha_llegada: string; num_factura?: string; notas?: string }) => {
      if (apiLive) {
        try {
          const body: Record<string, unknown> = {
            km_final: data.km_final,
            fecha_llegada: data.fecha_llegada,
          };
          if (data.num_factura?.trim()) body.num_factura = data.num_factura.trim();
          if (data.notas !== undefined) body.notas = data.notas;
          const r = await apiFetch(`/trips/${id}/close`, {
            method: "POST",
            body: JSON.stringify(body),
          });
          const j = await readJson<Record<string, unknown>>(r);
          const next = normalizeTrip(j);
          setTrips((prev) => prev.map((t) => (t.id === id ? next : t)));
        } catch (e) {
          setCatalogError(e instanceof Error ? e.message : "Error al cerrar viaje");
          throw e;
        }
        return;
      }
      setTrips((prev) =>
        prev.map((t) =>
          t.id === id
            ? {
                ...t,
                km_final: data.km_final,
                fecha_llegada: data.fecha_llegada,
                ...(data.num_factura !== undefined ? { num_factura: data.num_factura } : {}),
                ...(data.notas !== undefined ? { notas: data.notas.trim() || undefined } : {}),
                statuses: t.statuses
                  .filter((s) => s.slug !== "en_curso")
                  .concat(SYSTEM_STATUS_CERRADO),
              }
            : t,
        ),
      );
    },
    [apiLive],
  );

  const value = useMemo<TloState>(
    () => ({
      trucks,
      drivers,
      clients,
      trips,
      systemUsers,
      roles,
      trucksLoading,
      driversLoading,
      clientsLoading,
      usersLoading,
      trucksReady,
      driversReady,
      clientsReady,
      usersReady,
      catalogError,
      loadTrucks,
      loadDrivers,
      loadClients,
      loadUsers,
      upsertTruck,
      upsertDriver,
      upsertClient,
      upsertSystemUser,
      toggleSystemUserStatus,
      updateRolePermissions,
      createTrip,
      updateTrip,
      replaceTrip,
      addFuel,
      removeFuel,
      addExpense,
      removeExpense,
      closeTrip,
      deleteTruck,
      deleteDriver,
    }),
    [
      trucks,
      drivers,
      clients,
      trips,
      systemUsers,
      roles,
      trucksLoading,
      driversLoading,
      clientsLoading,
      usersLoading,
      trucksReady,
      driversReady,
      clientsReady,
      usersReady,
      catalogError,
      loadTrucks,
      loadDrivers,
      loadClients,
      loadUsers,
      upsertTruck,
      upsertDriver,
      upsertClient,
      upsertSystemUser,
      toggleSystemUserStatus,
      updateRolePermissions,
      createTrip,
      updateTrip,
      replaceTrip,
      addFuel,
      removeFuel,
      addExpense,
      removeExpense,
      closeTrip,
      deleteTruck,
      deleteDriver,
    ],
  );

  return <TloCtx.Provider value={value}>{children}</TloCtx.Provider>;
};

export const useTlo = () => {
  const v = useContext(TloCtx);
  if (!v) throw new Error("useTlo debe usarse dentro de TloProvider");
  return v;
};

type CatalogKey = "trucks" | "drivers" | "clients" | "users";

/** Pide los catálogos de esta pantalla. Si ya se cargaron en la sesión, no repite la petición. */
export function useCatalogs(keys: CatalogKey[]) {
  const ctx = useTlo();
  const signature = keys.join(",");
  const { loadTrucks, loadDrivers, loadClients, loadUsers } = ctx;
  useEffect(() => {
    for (const key of signature.split(",") as CatalogKey[]) {
      if (key === "trucks") void loadTrucks();
      if (key === "drivers") void loadDrivers();
      if (key === "clients") void loadClients();
      if (key === "users") void loadUsers();
    }
  }, [signature, loadTrucks, loadDrivers, loadClients, loadUsers]);
  return ctx;
}
