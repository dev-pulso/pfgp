import { afterEach, expect, it, vi } from "vitest";
import { fetchDashboard, fetchContracts, fetchPatientDrillDown } from "./dashboard";
import { fixture, catalogFixture, drillDownFixture } from "../../e2e/fixture";

const range = { inicio: "2026-10-01", final: "2026-10-20" };
afterEach(() => vi.unstubAllGlobals());
const mock = (
  value: unknown,
  headers: Record<string, string> = { "X-PFGP-Privacy": "aliases-v1" },
) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(value), { headers })),
  );

it("elimina propiedades no autorizadas antes de almacenar en Query", async () => {
  mock({ ...fixture(), interno: "NO_PUBLICAR" });
  const data = await fetchDashboard(range, 100);
  expect("interno" in data).toBe(false);
});

it("envía el corte del catálogo y rechaza informes de otro corte", async () => {
  const corteId = fixture().metadata.corteId;
  mock(fixture());
  await fetchDashboard(range, 100, undefined, corteId);
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`corteId=${corteId}`), expect.anything());
  await expect(fetchDashboard(range, 100, undefined, "d".repeat(64))).rejects.toMatchObject({ kind: "invalid" });
  mock({ ...catalogFixture(), corteId: undefined });
  await expect(fetchContracts(range)).rejects.toMatchObject({ kind: "invalid" });
});

it("mantiene el corte al abrir servicios", async () => {
  const corteId = fixture().metadata.corteId;
  const detail = drillDownFixture();
  mock(detail);
  await fetchPatientDrillDown({ ...range, centroId: 99, idContrato: 100,
    consecutivoIngreso: 1, revision: detail.revision, corteId });
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`corteId=${corteId}`), expect.anything());
});
it("exige centro 99 y recepción con zona horaria en el informe", async () => {
  for (const changes of [{ centroId: 98 }, { consultaRecibidaEn: "2026-11-05T15:30:00" }, { consultaRecibidaEn: null }]) {
    const report = fixture();
    mock({ ...report, metadata: { ...report.metadata, ...changes } });
    await expect(fetchDashboard(range, 100)).rejects.toMatchObject({ kind: "invalid" });
  }
});
it("conserva diferencias por nivel y elimina propiedades ajenas a la auditoría", async () => {
  const report = fixture();
  const balance = report.conciliacionNiveles.agrupadores[0];
  mock({ ...report, conciliacionNiveles: { ...report.conciliacionNiveles,
    agrupadores: [{ ...balance, diferencia: -0.02, estado: "con_diferencia", pacienteReal: "NO_PUBLICAR" }],
  } });
  const parsed = await fetchDashboard(range, 100);
  expect(parsed.conciliacionNiveles.agrupadores[0].diferencia).toBe(-0.02);
  expect(parsed.conciliacionNiveles.agrupadores[0]).not.toHaveProperty("pacienteReal");
});
it("rechaza conciliaciones con estados desconocidos y valores no numéricos", async () => {
  const report = fixture();
  for (const changes of [{ estado: "aprobado" }, { diferencia: "0" }]) {
    mock({ ...report, conciliacionNiveles: { ...report.conciliacionNiveles,
      contratoAgrupadores: { ...report.conciliacionNiveles.contratoAgrupadores, ...changes },
    } });
    await expect(fetchDashboard(range, 100)).rejects.toMatchObject({ kind: "invalid" });
  }
});
it("rechaza un nombre personal incluso si llega el encabezado de privacidad", async () => {
  const data = fixture();
  data.episodios[0].paciente = "NOMBRE_SINTETICO_PRIVADO";
  mock(data);
  await expect(fetchDashboard(range, 100)).rejects.toMatchObject({
    kind: "invalid",
  });
});
it("no confunde un informe de otro período con el solicitado", async () => {
  mock(fixture("2026-09-01", "2026-09-20"));
  await expect(fetchDashboard(range, 100)).rejects.toMatchObject({
    kind: "invalid",
  });
});
it("conserva AbortSignal para cancelar el transporte", async () => {
  const controller = new AbortController();
  mock(fixture());
  await fetchDashboard(range, 100, controller.signal);
  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining("centroId=99"),
    expect.objectContaining({
      signal: controller.signal,
      cache: "no-store",
      credentials: "omit",
    }),
  );
});

it("informa la falta de acceso sin mostrar credenciales ni el mensaje remoto", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(JSON.stringify({ detail: "TEXTO_PRIVADO_NO_MOSTRAR" }), {
          status: 503,
        }),
    ),
  );
  await expect(fetchDashboard(range, 100)).rejects.toMatchObject({
    kind: "auth",
    message: "El acceso a los informes de Eklipse no está disponible. Contacta al equipo de soporte.",
  });
});

it("rechaza un informe de otro contrato y envía la selección a la API", async () => {
  mock(fixture());
  await expect(fetchDashboard(range, 101)).rejects.toMatchObject({
    kind: "invalid",
  });
  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining("idContrato=101"),
    expect.anything(),
  );
});

it("valida el catálogo y no almacena episodios que lleguen de más", async () => {
  mock({ ...catalogFixture(), episodios: [{ paciente: "NO_PUBLICAR" }] });
  const catalog = await fetchContracts(range);
  expect(catalog.contratos).toHaveLength(2);
  expect("episodios" in catalog).toBe(false);
});

it("rechaza IDs duplicados o conteos incompletos del catálogo", async () => {
  const catalog = catalogFixture();
  catalog.contratos[1].idContrato = catalog.contratos[0].idContrato;
  mock(catalog);
  await expect(fetchContracts(range)).rejects.toMatchObject({
    kind: "invalid",
  });
  mock({ ...catalogFixture(), totalContratos: 3 });
  await expect(fetchContracts(range)).rejects.toMatchObject({
    kind: "invalid",
  });
});

it("consulta el alias dentro del contrato y corte y elimina propiedades extra", async () => {
  const data = drillDownFixture();
  mock({ ...data, nombreReal: "NO_PUBLICAR", servicios: data.servicios.map((s) => ({ ...s, ingresoReal: 12345678 })) });
  const controller = new AbortController();
  const result = await fetchPatientDrillDown({
    ...range, centroId: 99, idContrato: 100, consecutivoIngreso: 1, revision: data.revision,
  }, controller.signal);
  expect(result.servicios).toHaveLength(26);
  expect("nombreReal" in result).toBe(false);
  expect("ingresoReal" in result.servicios[0]).toBe(false);
  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining("episodio/1?inicio=2026-10-01&final=2026-10-20&centroId=99&idContrato=100&revision="),
    expect.objectContaining({ signal: controller.signal, credentials: "omit", cache: "no-store" }),
  );
});

it("rechaza un detalle de otro contrato, episodio, corte o identidad", async () => {
  const data = drillDownFixture();
  const request = { ...range, centroId: 99, idContrato: 100, consecutivoIngreso: 1, revision: data.revision };
  for (const changes of [
    { idContrato: 101 }, { final: "2026-10-21" }, { revision: "f".repeat(64) },
    { episodio: { ...data.episodio, consecutivoIngreso: 2 } },
    { episodio: { ...data.episodio, paciente: "NOMBRE_PRIVADO" } },
  ]) {
    mock({ ...data, ...changes });
    await expect(fetchPatientDrillDown(request)).rejects.toMatchObject({ kind: "invalid" });
  }
});
