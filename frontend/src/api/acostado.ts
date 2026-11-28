import { z } from "zod";
import type { DateRange } from "./schema";
import { validRange } from "../lib/format";

const number = z.number().finite();
const metric = number.nullable();
const day = z.string().refine(value => validRange(value, value));
export const acostadoSchema = z.object({
  inicio: day, final: day, centroId: z.literal(99), idContrato: z.number().int().positive(),
  fuente: z.literal("acostado"), fechaCargosValidada: z.literal(false),
  consultaRecibidaEn: z.string().datetime({ offset: true }),
  totalCargos: z.number().int().nonnegative(), registrosIngreso: z.number().int().nonnegative(),
  registrosSinDetalle: z.number().int().nonnegative(),
  valorTotal: metric, sumaServicios: metric, diferenciaCabecera: metric,
  valorInsumosMedicamentos: metric, valorServicios: metric,
  cargosEnCero: z.number().int().nonnegative(), cargosNegativos: z.number().int().nonnegative(), cargosSinImporte: z.number().int().nonnegative(),
  cargos: z.array(z.object({
    ordinal: z.number().int().positive(), ingresoOrdinal: z.number().int().positive(), episodio: z.string().regex(/^Estancia \d{4,}$/), fecha: z.null(), diasEstancia: z.number().int().nonnegative().nullable(),
    codigo: z.string().max(1000), nombre: z.string().max(1000), tipo: z.enum(["INSUMO_MEDICAMENTO", "SERVICIO"]),
    cantidad: metric, valorUnitario: metric, valorTotal: metric,
    idAgrupador: z.number().int().nullable(), nombreAgrupador: z.string().max(1000).nullable(),
  })),
  ingresos: z.array(z.object({
    consecutivoIngreso: z.number().int().positive().nullable(),
    nombrePaciente: z.string().max(1000).nullable(),
    ordinal: z.number().int().positive(), episodio: z.string().regex(/^Estancia \d{4,}$/),
    diasEstancia: z.number().int().nonnegative().nullable(),
    valorReportado: metric, sumaServicios: metric, diferenciaCabecera: metric,
    totalCargos: z.number().int().nonnegative(), detalleDisponible: z.boolean(),
    agrupadores: z.array(z.object({
      idAgrupador: z.number().int().nullable(), nombre: z.string().max(1000).nullable(),
      totalCargos: z.number().int().positive(), valorTotal: metric,
    })),
  })),
}).superRefine((value, context) => {
  const records = new Map(value.ingresos.map(record => [record.ordinal, record]));
  const counts = new Map<number, number>();
  for (const cargo of value.cargos) counts.set(cargo.ingresoOrdinal, (counts.get(cargo.ingresoOrdinal) ?? 0) + 1);
  if (!validRange(value.inicio, value.final) || value.totalCargos !== value.cargos.length ||
      new Set(value.cargos.map(c => c.ordinal)).size !== value.cargos.length ||
      value.ingresos.length !== value.registrosIngreso || records.size !== value.registrosIngreso ||
      new Set(value.ingresos.map(record => record.episodio)).size !== value.registrosIngreso ||
      value.cargos.some(cargo => records.get(cargo.ingresoOrdinal)?.episodio !== cargo.episodio) ||
      value.ingresos.some(record => (counts.get(record.ordinal) ?? 0) !== record.totalCargos ||
        record.agrupadores.reduce((total, group) => total + group.totalCargos, 0) !== record.totalCargos ||
        (!record.detalleDisponible && (record.totalCargos !== 0 || record.sumaServicios !== null))) ||
      value.ingresos.filter(record => !record.detalleDisponible).length !== value.registrosSinDetalle) {
    context.addIssue({ code: "custom", message: "El detalle de acostado es inconsistente." });
  }
});
export type AcostadoReport = z.infer<typeof acostadoSchema>;
export type AcostadoCargo = AcostadoReport["cargos"][number];
export type AcostadoIngreso = AcostadoReport["ingresos"][number];
export class AcostadoError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

export async function fetchAcostado(range: DateRange, idContrato: number, signal?: AbortSignal, corteId?: string): Promise<AcostadoReport> {
  const base = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "");
  const params = new URLSearchParams({ ...range, centroId: "99", idContrato: String(idContrato) });
  if (corteId) params.set("corteId", corteId);
  let response: Response;
  try {
    response = await fetch(`${base}/api/v1/pfgp-analytics/acostado/cargos?${params}`, {
      signal, cache: "no-store", credentials: "omit", headers: { Accept: "application/json" },
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AcostadoError("CONNECTION", "Comprueba tu conexión y vuelve a consultar el acostado.");
  }
  if (!response.ok) {
    let code: unknown;
    try { code = (await response.json())?.detail?.code; } catch { /* Keep provider bodies private. */ }
    if (code === "STALE_REPORT") throw new AcostadoError(code, "El corte ya no está disponible. Pulsa Actualizar corte para continuar.");
    if (code === "ACOSTADO_NOT_AVAILABLE") throw new AcostadoError(code, "Este contrato no tiene información de acostado en esta consulta.");
    if (code === "DUPLICATE_CONTRACTS") throw new AcostadoError(code, "Hay varios registros de acostado para el mismo contrato. Contacta al equipo de soporte.");
    if (code === "SOURCE_AUTH_REQUIRED") throw new AcostadoError(code, "El acceso al detalle de acostado no está disponible. Contacta al equipo de soporte.");
    throw new AcostadoError("SOURCE_ERROR", "No se pudo obtener un detalle válido de acostado. Vuelve a consultar.");
  }
  if (response.headers.get("X-PFGP-Privacy") !== "pacientes-v1") throw new AcostadoError("PRIVACY", "No se pudo abrir el detalle de pacientes de forma segura. Contacta al equipo de soporte.");
  let payload: unknown;
  try { payload = await response.json(); } catch { throw new AcostadoError("INVALID", "No pudimos leer el detalle de acostado. Actualiza el corte."); }
  const parsed = acostadoSchema.safeParse(payload);
  if (!parsed.success || parsed.data.inicio !== range.inicio || parsed.data.final !== range.final || parsed.data.idContrato !== idContrato) {
    throw new AcostadoError("INVALID", "No pudimos validar el detalle de acostado para el contrato y el período seleccionados. Actualiza el corte.");
  }
  return parsed.data;
}
