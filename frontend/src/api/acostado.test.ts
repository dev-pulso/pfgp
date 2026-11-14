import { afterEach, expect, it, vi } from "vitest";
import { acostadoSchema, fetchAcostado } from "./acostado";

const range = { inicio: "2027-02-03", final: "2027-02-03" };
function fixture() {
  return { ...range, centroId: 99, idContrato: 760, baseFecha: "fechaOrden", zonaHoraria: "America/Bogota",
    consultaRecibidaEn: "2027-02-04T12:00:00Z", totalCargos: 1, registrosIngreso: 1,
    valorTotal: 20.25, valorInsumosMedicamentos: 20.25, valorServicios: 0, cargosEnCero: 0, cargosNegativos: 0,
    diario: [{ fecha: range.inicio, cargos: 1, valorTotal: 20.25 }],
    cargos: [{ ordinal: 1, episodio: "Estancia 0001", fecha: range.inicio, codigo: "MEDICAMENTOS", nombre: "Insumo sintético",
      tipo: "INSUMO_MEDICAMENTO", cantidad: 2, valorUnitario: 10.125, valorTotal: 20.25 }],
  };
}
afterEach(() => vi.unstubAllGlobals());
const respond = (body: unknown, status = 200, privacy = true) => {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), {
    status, headers: privacy ? { "X-PFGP-Privacy": "aliases-v1" } : {},
  }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

it("sends selected dates, contract and center with cancellation and no cache", async () => {
  const fetch = respond(fixture());
  const controller = new AbortController();
  await expect(fetchAcostado(range, 760, controller.signal)).resolves.toMatchObject({ valorTotal: 20.25 });
  const [url, options] = fetch.mock.calls[0];
  const params = new URL(url).searchParams;
  expect(Object.fromEntries(params)).toEqual({ ...range, centroId: "99", idContrato: "760" });
  expect(options).toMatchObject({ cache: "no-store", credentials: "omit", signal: controller.signal });
});

it("rejects other ranges, contracts, bases, zones and cargos outside the selected day", async () => {
  for (const changes of [{ idContrato: 761 }, { final: "2027-02-04" }, { centroId: 1 }, { baseFecha: "fechaIngreso" }, { zonaHoraria: "UTC" },
    { cargos: [{ ...fixture().cargos[0], fecha: "2027-02-04" }] }]) {
    respond({ ...fixture(), ...changes });
    await expect(fetchAcostado(range, 760)).rejects.toMatchObject({ code: "INVALID" });
  }
  expect(acostadoSchema.safeParse({ ...fixture(), totalCargos: 2 }).success).toBe(false);
});

it("distinguishes unavailable integration from a confirmed empty report", async () => {
  respond({ detail: { code: "ACOSTADO_UNAVAILABLE", message: "PRIVATE_PROVIDER_DETAIL" } }, 503);
  await expect(fetchAcostado(range, 760)).rejects.toMatchObject({ code: "ACOSTADO_UNAVAILABLE" });
  respond({ ...fixture(), totalCargos: 0, registrosIngreso: 0, valorTotal: 0, valorInsumosMedicamentos: 0, diario: [], cargos: [] });
  await expect(fetchAcostado(range, 760)).resolves.toMatchObject({ totalCargos: 0 });
});

it("does not read successful bodies without the privacy header or expose provider errors", async () => {
  respond(fixture(), 200, false);
  await expect(fetchAcostado(range, 760)).rejects.toMatchObject({ code: "PRIVACY" });
  respond({ detail: { message: "PRIVATE_PROVIDER_DETAIL" } }, 500);
  await expect(fetchAcostado(range, 760)).rejects.toThrow("No se pudieron obtener cargos válidos");
});
