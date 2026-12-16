import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { Trip } from "../models";
import {
  CARTA_LIST_ATTRIBUTES,
  listItemCarriesXml,
  listTripsPage,
  parsePage,
  searchExistsSql,
  sortValue,
  compareListSort,
  statusExistsSql,
  toTripListItem,
} from "./tripListService";

const tenantId = "tenant-1";

function whereText(where: unknown): string {
  const parts: string[] = [];
  const walk = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if ("val" in value && typeof (value as { val: unknown }).val === "string") {
      parts.push((value as { val: string }).val);
    }
    for (const nested of Object.values(value as Record<string, unknown>)) walk(nested);
    for (const sym of Object.getOwnPropertySymbols(value)) {
      walk((value as never)[sym]);
    }
  };
  walk(where);
  return parts.join("\n");
}

describe("listado de viajes", () => {
  it("acota la página entre 1 y 100", () => {
    assert.deepEqual(parsePage("0", "500"), { page: 1, pageSize: 100, offset: 0 });
    assert.deepEqual(parsePage("2", "20"), { page: 2, pageSize: 20, offset: 20 });
  });

  it("el filtro en curso busca el slug y la búsqueda toca cliente y folio", () => {
    const status = statusExistsSql(tenantId, "en_curso");
    assert.ok(status);
    assert.match(status, /en_curso/);
    assert.match(status, /trip_statuses/);
    assert.doesNotMatch(status, /xml_timbrado/);
    const search = searchExistsSql("acme", tenantId);
    assert.match(search, /acme/);
    assert.match(search, /razon_social/);
    assert.match(search, /clients/);
    assert.match(search, /folio/);
    assert.match(search, /routes/);
    assert.match(search, /tipo_comprobante = 'ingreso'/);
  });

  it("la carta del listado no pide el XML", () => {
    assert.equal(CARTA_LIST_ATTRIBUTES.includes("xml_timbrado" as never), false);
    assert.equal(CARTA_LIST_ATTRIBUTES.includes("pac_response" as never), false);
  });

  it("el item de lista no arrastra el XML aunque la carta lo tenga", () => {
    const carta = {
      get() {
        return {
          id: "carta-1",
          trip_id: "trip-1",
          estatus: "timbrada",
          tipo_comprobante: "ingreso",
          folio_cfdi: "10",
          xml_timbrado: "<xml>SECRETO</xml>",
          timbrado_at: null,
          uuid: null,
          serie: null,
          client_id: null,
          cfdi_conceptos: null,
        };
      },
    };
    const item = toTripListItem({
      id: "trip-1",
      folio: "T-1",
      truck_id: "truck-1",
      driver_id: "driver-1",
      client_id: "client-1",
      origen: "GDL",
      destino: "MTY",
      fecha_salida: new Date("2026-03-02T15:00:00Z"),
      fecha_llegada: null,
      km_inicial: 10,
      km_final: null,
      tarifa: 1000,
      viaticos_entregados: 0,
      tipo_viaje: "local",
      modalidad_cobro: "factura",
      fuel: [],
      expenses: [],
      paradas: [],
      statuses: [],
      cartasPorte: [carta],
    } as never);
    assert.equal(listItemCarriesXml(item), false);
    assert.equal(JSON.stringify(item).includes("SECRETO"), false);
    assert.equal(item.utilidad, 1000);
    assert.deepEqual(item.fuel, []);
  });

  it("pide solo la página pedida y conserva el total", async () => {
    const calls: { where?: unknown; limit?: number; offset?: number; attributes?: string[]; include?: { association?: string; attributes?: string[] }[] }[] = [];
    const count = mock.method(Trip, "count", async (opts: { where?: unknown }) => {
      calls.push({ where: opts?.where });
      return 45;
    });
    const findAll = mock.method(Trip, "findAll", async (opts: (typeof calls)[number]) => {
      calls.push(opts);
      if (opts.attributes?.includes("id") && opts.attributes.length === 1) {
        return [{ id: "trip-a" }] as never;
      }
      return [] as never;
    });

    try {
      const page = await listTripsPage(tenantId, {
        page: "2",
        page_size: "20",
        status: "en_curso",
        q: "acme",
      });
      assert.equal(page.total, 45);
      assert.equal(page.page, 2);
      assert.equal(page.page_size, 20);
      assert.deepEqual(page.items, []);
      const idCall = calls.find((call) => call.limit === 20);
      assert.ok(idCall);
      assert.equal(idCall.offset, 20);
      const sql = calls.map((call) => whereText(call.where)).join("\n");
      assert.match(sql, /en_curso/);
      assert.match(sql, /acme/);
      const hydrate = calls.find((call) => call.include?.some((item) => item.association === "cartasPorte"));
      const carta = hydrate?.include?.find((item) => item.association === "cartasPorte");
      assert.ok(carta);
      assert.equal(carta.attributes?.includes("xml_timbrado"), false);
    } finally {
      count.mock.restore();
      findAll.mock.restore();
    }
  });

  it("ordena la tarifa por el flete visible y deja abiertos al final en utilidad", () => {
    const open = {
      tarifa: 500,
      modalidad_cobro: "factura",
      statuses: [{ slug: "en_curso" }],
      fuel: [],
      expenses: [],
      cartasPorte: [],
    };
    const closedCheap = {
      tarifa: 100,
      modalidad_cobro: "factura",
      statuses: [{ slug: "cerrado" }],
      fuel: [],
      expenses: [],
      cartasPorte: [],
    };
    const closedInvoices = {
      tarifa: 100,
      modalidad_cobro: "factura",
      statuses: [{ slug: "cerrado" }],
      fuel: [],
      expenses: [],
      cartasPorte: [
        {
          estatus: "timbrada",
          tipo_comprobante: "ingreso",
          cfdi_conceptos: [{ cantidad: 1, valor_unitario: 400 }],
          timbrado_at: "2026-03-01T00:00:00Z",
        },
        {
          estatus: "timbrada",
          tipo_comprobante: "ingreso",
          cfdi_conceptos: [{ cantidad: 1, valor_unitario: 250 }],
          timbrado_at: "2026-03-02T00:00:00Z",
        },
      ],
    };
    assert.equal(sortValue(open as never, "tarifa"), 500);
    assert.equal(sortValue(closedInvoices as never, "tarifa"), 650);
    assert.equal(sortValue(open as never, "utilidad"), null);
    assert.equal(typeof sortValue(closedCheap as never, "utilidad"), "number");
    assert.ok(
      compareListSort(sortValue(open as never, "utilidad"), sortValue(closedCheap as never, "utilidad"), "DESC") > 0,
    );
  });
});
