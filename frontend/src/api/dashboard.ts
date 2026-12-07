import {
  dashboardSchema,
  contractsSchema,
  patientDrillDownSchema,
  type DateRange,
  type DrillDownRequest,
} from "./schema";

export class DashboardError extends Error {
  constructor(
    public kind:
      "empty" | "connection" | "privacy" | "invalid" | "multiple" | "auth" | "stale",
    message: string,
  ) {
    super(message);
  }
}

async function requestJson(path: string, options: RequestInit) {
  const base = (
    import.meta.env.VITE_API_BASE_URL || "http://localhost:8000"
  ).replace(/\/$/, "");
  const signal = options.signal;
  let response: Response;
  try {
    response = await fetch(
      `${base}/api/v1/pfgp-analytics/${path}`,
      {
        cache: "no-store",
        credentials: "omit",
        headers: { Accept: "application/json" },
        ...options,
      },
    );
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new DashboardError(
      "connection",
      "No pudimos cargar el informe. Comprueba tu conexión y vuelve a intentarlo.",
    );
  }
  if (response.status === 404)
    throw new DashboardError(
      "empty",
      path.startsWith("episodio/")
        ? "El registro de atención ya no está disponible en este corte. Cierra el detalle y actualiza el informe."
        : "El contrato o período ya no está disponible. Vuelve al listado y actualiza la consulta.",
    );
  let errorCode: unknown;
  if (response.status === 409) {
    try {
      const payload = await response.clone().json();
      errorCode = payload?.detail?.code;
    } catch { /* Never display provider error bodies. */ }
  }
  if (response.status === 409) {
    const stale = errorCode === "STALE_REPORT" ||
      (errorCode !== "DUPLICATE_CONTRACTS" && path.startsWith("episodio/"));
    throw new DashboardError(
      stale ? "stale" : "multiple",
      stale
        ? "El corte ya no está disponible. Pulsa Actualizar corte para continuar."
        : "Hay contratos con el mismo identificador. Contacta al equipo de soporte para revisar el catálogo.",
    );
  }
  if (response.status === 503)
    throw new DashboardError(
      "auth",
      "El acceso a los informes de Eklipse no está disponible. Contacta al equipo de soporte.",
    );
  if (!response.ok)
    throw new DashboardError(
      "connection",
      response.status === 422
        ? "El rango de fechas no es válido. Revisa el inicio y el final."
        : "No se pudo consultar Eklipse. Vuelve a intentarlo en unos minutos.",
    );
  // No interpretar cuerpos provenientes del backend anterior con identidades reales.
  if (response.headers.get("X-PFGP-Privacy") !== "aliases-v1") {
    throw new DashboardError(
      "privacy",
      "No se pudo abrir el informe de forma segura. Contacta al equipo de soporte.",
    );
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new DashboardError(
      "invalid",
      "No pudimos leer el informe. Vuelve a consultar.",
    );
  }
}

function fetchReport(
  endpoint: "dashboard" | "contratos",
  range: DateRange,
  signal?: AbortSignal,
  idContrato?: number,
  corteId?: string,
) {
  const params = new URLSearchParams({ ...range, centroId: "99" });
  if (idContrato != null) params.set("idContrato", String(idContrato));
  if (corteId) params.set("corteId", corteId);
  return requestJson(`${endpoint}?${params}`, { signal });
}

export async function fetchPatientDrillDown(
  request: DrillDownRequest,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({
    inicio: request.inicio,
    final: request.final,
    centroId: String(request.centroId),
    idContrato: String(request.idContrato),
    revision: request.revision,
  });
  if (request.corteId) params.set("corteId", request.corteId);
  const parsed = patientDrillDownSchema.safeParse(
    await requestJson(`episodio/${request.consecutivoIngreso}?${params}`, { signal }),
  );
  if (
    !parsed.success ||
    parsed.data.idContrato !== request.idContrato ||
    parsed.data.episodio.consecutivoIngreso !== request.consecutivoIngreso ||
    parsed.data.inicio !== request.inicio ||
    parsed.data.final !== request.final ||
    parsed.data.revision !== request.revision
  ) {
    throw new DashboardError(
      "invalid",
      "El detalle no coincide con el registro de atención, contrato o corte solicitado. Actualiza el informe.",
    );
  }
  return parsed.data;
}

export async function fetchDashboard(
  range: DateRange,
  idContrato: number,
  signal?: AbortSignal,
  corteId?: string,
) {
  const parsed = dashboardSchema.safeParse(
    await fetchReport("dashboard", range, signal, idContrato, corteId),
  );
  if (
    !parsed.success ||
    parsed.data.metadata.idContrato !== idContrato ||
    (corteId !== undefined && parsed.data.metadata.corteId !== corteId) ||
    parsed.data.metadata.fechaInicio !== range.inicio ||
    parsed.data.metadata.fechaFinal !== range.final
  ) {
    throw new DashboardError(
      "invalid",
      "No pudimos validar el informe para el contrato y el período seleccionados. Vuelve a consultar.",
    );
  }
  return parsed.data;
}

export async function fetchContracts(range: DateRange, signal?: AbortSignal) {
  const parsed = contractsSchema.safeParse(
    await fetchReport("contratos", range, signal),
  );
  if (
    !parsed.success ||
    parsed.data.inicio !== range.inicio ||
    parsed.data.final !== range.final
  ) {
    throw new DashboardError(
      "invalid",
      "No pudimos validar el catálogo para el período seleccionado. Vuelve a consultar.",
    );
  }
  return parsed.data;
}
