import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchContracts, fetchDashboard, fetchGroupPatientNames, fetchPatientDrillDown } from "./dashboard";
import type { GroupPatientsRequest } from "./schema";

const request: GroupPatientsRequest = {
  inicio: "2026-10-01",
  final: "2026-10-20",
  centroId: 99,
  idContrato: 100,
  corteId: "c".repeat(64),
  revision: "a".repeat(64),
  ordinalAgrupador: 5,
};
const patients = [
  { consecutivoIngreso: 7, nombrePaciente: "Paciente sintético A" },
  { consecutivoIngreso: 2, nombrePaciente: null },
];
const response = { ...request, pacientes: patients };

function mock(value: unknown, privacy = "pacientes-v1", status = 200) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (privacy) headers.set("X-PFGP-Privacy", privacy);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(value), { headers, status })));
}
afterEach(() => vi.unstubAllGlobals());

describe("Nombres de pacientes del agrupador", () => {
  it("consulta el grupo una sola vez con su corte y devuelve solo los campos admitidos", async () => {
    const controller = new AbortController();
    mock({
      ...response,
      interno: "NO_PUBLICAR",
      pacientes: patients.map((patient) => ({ ...patient, documento: "NO_PUBLICAR" })),
    });
    const result = await fetchGroupPatientNames(request, controller.signal);
    expect(result).toEqual(response);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, options] = vi.mocked(fetch).mock.calls[0];
    const parsed = new URL(String(url));
    expect(parsed.pathname).toBe("/api/v1/pfgp-analytics/agrupadores/5/pacientes");
    expect(Object.fromEntries(parsed.searchParams)).toEqual({
      inicio: request.inicio, final: request.final, centroId: "99", idContrato: "100",
      corteId: request.corteId, revision: request.revision,
    });
    expect(options?.method ?? "GET").toBe("GET");
    expect(options).toMatchObject({ signal: controller.signal, credentials: "omit", cache: "no-store" });
  });

  it("acepta un grupo vacío sin generar registros de reemplazo", async () => {
    mock({ ...response, pacientes: [] });
    await expect(fetchGroupPatientNames(request)).resolves.toMatchObject({ pacientes: [] });
  });

  it("rechaza identificadores y cortes incompletos antes de consultar", async () => {
    mock(response);
    for (const change of [{ ordinalAgrupador: 0 }, { corteId: "" }, { revision: "" }, { idContrato: -1 }]) {
      await expect(fetchGroupPatientNames({ ...request, ...change })).rejects.toMatchObject({ kind: "invalid" });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("exige la cabecera de pacientes y conserva el contrato de alias para las consultas restantes", async () => {
    for (const privacy of ["", "aliases-v1"]) {
      mock(response, privacy);
      await expect(fetchGroupPatientNames(request)).rejects.toMatchObject({ kind: "privacy" });
    }
    mock(response);
    const range = { inicio: request.inicio, final: request.final };
    await expect(fetchContracts(range)).rejects.toMatchObject({ kind: "privacy" });
    await expect(fetchDashboard(range, request.idContrato)).rejects.toMatchObject({ kind: "privacy" });
    await expect(fetchPatientDrillDown({ ...request, consecutivoIngreso: 7 })).rejects.toMatchObject({ kind: "privacy" });
  });

  it("rechaza respuestas de otro grupo, contrato, centro, período, corte o revisión", async () => {
    for (const change of [
      { ordinalAgrupador: 6 }, { idContrato: 200 }, { centroId: 98 },
      { inicio: "2026-10-02" }, { final: "2026-10-30" },
      { corteId: "e".repeat(64) }, { revision: "b".repeat(64) },
    ]) {
      mock({ ...response, ...change });
      await expect(fetchGroupPatientNames(request)).rejects.toMatchObject({ kind: "invalid" });
    }
  });

  it("rechaza ordinales temporales repetidos o inválidos y nombres de tipo inesperado", async () => {
    for (const invalid of [
      { ...patients[1], consecutivoIngreso: 7 },
      { ...patients[1], consecutivoIngreso: 0 },
      { ...patients[1], consecutivoIngreso: 1.5 },
      { ...patients[1], nombrePaciente: 123 },
      { consecutivoIngreso: 2 },
    ]) {
      mock({ ...response, pacientes: [patients[0], invalid] });
      await expect(fetchGroupPatientNames(request)).rejects.toMatchObject({ kind: "invalid" });
    }
  });

  it("solicita actualizar el corte vencido sin reintentar ni mostrar el mensaje del proveedor", async () => {
    mock({ detail: { code: "STALE_REPORT", message: "NO_PUBLICAR" } }, "", 409);
    await expect(fetchGroupPatientNames(request)).rejects.toMatchObject({
      kind: "stale", message: "El corte ya no está disponible. Pulsa Actualizar corte para continuar.",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
