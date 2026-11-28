import { afterEach, expect, it, vi } from "vitest";
import { acostadoSchema, fetchAcostado } from "./acostado";

const range = { inicio: "2027-02-03", final: "2027-02-03" };
function fixture() {
  return { ...range, centroId: 99, idContrato: 760, fuente: "acostado", fechaCargosValidada: false,
    consultaRecibidaEn: "2027-02-04T12:00:00Z", totalCargos: 1, registrosIngreso: 1, registrosSinDetalle: 0,
    valorTotal: 20.25, sumaServicios: 20.25, diferenciaCabecera: 0, valorInsumosMedicamentos: 20.25, valorServicios: 0,
    cargosEnCero: 0, cargosNegativos: 0, cargosSinImporte: 0,
    cargos: [{ ordinal: 1, ingresoOrdinal: 1, episodio: "Estancia 0001", fecha: null, diasEstancia: 5, codigo: "MEDICAMENTOS", nombre: "Insumo sintético",
      tipo: "INSUMO_MEDICAMENTO", cantidad: 2, valorUnitario: 10.125, valorTotal: 20.25, idAgrupador: 1, nombreAgrupador: "EVENTOS" }],
    ingresos: [{ consecutivoIngreso: 1122001, nombrePaciente: "PACIENTE SINTETICO UNO", ordinal: 1, episodio: "Estancia 0001", diasEstancia: 5, valorReportado: 20.25, sumaServicios: 20.25,
      diferenciaCabecera: 0, totalCargos: 1, detalleDisponible: true,
      agrupadores: [{ idAgrupador: 1, nombre: "EVENTOS", totalCargos: 1, valorTotal: 20.25 }] }],
  };
}
afterEach(() => vi.unstubAllGlobals());
const respond = (body: unknown, status = 200, privacy = true) => {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), {
    status, headers: privacy ? { "X-PFGP-Privacy": "pacientes-v1" } : {},
  }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

it("reuses the selected cut and asks for explicit refresh when it is unavailable", async () => {
  const corteId = "a".repeat(64);
  const fetch = respond(fixture());
  await fetchAcostado(range, 760, undefined, corteId);
  expect(new URL(fetch.mock.calls[0][0]).searchParams.get("corteId")).toBe(corteId);
  const expired = respond({ detail: { code: "STALE_REPORT" } }, 409);
  await expect(fetchAcostado(range, 760, undefined, corteId)).rejects.toMatchObject({ code: "STALE_REPORT" });
  expect(expired).toHaveBeenCalledTimes(1);
});

it("sends selected context and accepts unknown charge dates", async () => {
  const fetch = respond(fixture());
  const controller = new AbortController();
  await expect(fetchAcostado(range, 760, controller.signal)).resolves.toMatchObject({ valorTotal: 20.25, fechaCargosValidada: false });
  const [url, options] = fetch.mock.calls[0];
  expect(Object.fromEntries(new URL(url).searchParams)).toEqual({ ...range, centroId: "99", idContrato: "760" });
  expect(options).toMatchObject({ cache: "no-store", credentials: "omit", signal: controller.signal });
});

it("rejects wrong context or fabricated validated cargo dates", async () => {
  for (const changes of [{ idContrato: 761 }, { final: "2027-02-04" }, { centroId: 1 }, { fuente: "facturado" },
    { fechaCargosValidada: true }, { cargos: [{ ...fixture().cargos[0], fecha: range.inicio }] }]) {
    respond({ ...fixture(), ...changes });
    await expect(fetchAcostado(range, 760)).rejects.toMatchObject({ code: "INVALID" });
  }
  expect(acostadoSchema.safeParse({ ...fixture(), totalCargos: 2 }).success).toBe(false);
});

it("distinguishes a missing block, an explicit empty block and missing detail", async () => {
  respond({ detail: { code: "ACOSTADO_NOT_AVAILABLE", message: "PRIVATE_PROVIDER_DETAIL" } }, 404);
  await expect(fetchAcostado(range, 760)).rejects.toMatchObject({ code: "ACOSTADO_NOT_AVAILABLE" });
  respond({ ...fixture(), totalCargos: 0, registrosIngreso: 0, valorTotal: 0, sumaServicios: 0, valorInsumosMedicamentos: 0, cargos: [], ingresos: [] });
  await expect(fetchAcostado(range, 760)).resolves.toMatchObject({ totalCargos: 0 });
  respond({ ...fixture(), totalCargos: 0, registrosSinDetalle: 1, sumaServicios: null, diferenciaCabecera: null, valorInsumosMedicamentos: null, valorServicios: null, cargos: [],
    ingresos: [{ ...fixture().ingresos[0], totalCargos: 0, detalleDisponible: false, sumaServicios: null, diferenciaCabecera: null, agrupadores: [] }] });
  await expect(fetchAcostado(range, 760)).resolves.toMatchObject({ registrosSinDetalle: 1, sumaServicios: null });
});

it("rejects services linked to another admission or inconsistent group counts", () => {
  const data = fixture();
  for (const changes of [
    { ingresos: [] },
    { ingresos: [data.ingresos[0], data.ingresos[0]], registrosIngreso: 2 },
    { cargos: [{ ...data.cargos[0], ingresoOrdinal: 2 }] },
    { cargos: [{ ...data.cargos[0], episodio: "Estancia 0002" }] },
    { ingresos: [{ ...data.ingresos[0], agrupadores: [] }] },
    { ingresos: [{ ...data.ingresos[0], detalleDisponible: false }] },
    { ingresos: [{ ...data.ingresos[0], consecutivoIngreso: 0 }] },
    { ingresos: [{ ...data.ingresos[0], consecutivoIngreso: true }] },
    { ingresos: [{ ...data.ingresos[0], nombrePaciente: 123 }] },
  ]) expect(acostadoSchema.safeParse({ ...data, ...changes }).success).toBe(false);
});

it("requires the patient-name response contract and accepts missing names", async () => {
  for (const marker of ["aliases-v1", "ingresos-v1"]) {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fixture()), { headers: { "X-PFGP-Privacy": marker } })));
    await expect(fetchAcostado(range, 760)).rejects.toMatchObject({ code: "PRIVACY" });
  }
  respond({ ...fixture(), ingresos: [{ ...fixture().ingresos[0], nombrePaciente: null }] });
  await expect(fetchAcostado(range, 760)).resolves.toMatchObject({ ingresos: [{ nombrePaciente: null }] });
});

it("keeps nullable amounts unknown and requires the privacy header", async () => {
  respond({ ...fixture(), cargosSinImporte: 1, sumaServicios: null, diferenciaCabecera: null, valorInsumosMedicamentos: null,
    cargos: [{ ...fixture().cargos[0], cantidad: null, valorUnitario: null, valorTotal: null }],
    ingresos: [{ ...fixture().ingresos[0], valorReportado: null, sumaServicios: null, diferenciaCabecera: null,
      agrupadores: [{ ...fixture().ingresos[0].agrupadores[0], valorTotal: null }] }] });
  await expect(fetchAcostado(range, 760)).resolves.toMatchObject({ sumaServicios: null });
  respond(fixture(), 200, false);
  await expect(fetchAcostado(range, 760)).rejects.toMatchObject({ code: "PRIVACY" });
  respond({ detail: { message: "PRIVATE_PROVIDER_DETAIL" } }, 500);
  await expect(fetchAcostado(range, 760)).rejects.toThrow("No se pudo obtener un detalle válido");
});
