import { z } from "zod";
import type { DateRange } from "./schema";
import { validRange } from "../lib/format";

const number = z.number().finite();
const day = z.string().refine(value => validRange(value, value));
export const acostadoSchema = z.object({
  inicio: day, final: day, centroId: z.literal(99), idContrato: z.number().int().positive(),
  baseFecha: z.literal("fechaOrden"), zonaHoraria: z.literal("America/Bogota"),
  consultaRecibidaEn: z.string().datetime({ offset: true }),
  totalCargos: z.number().int().nonnegative(), registrosIngreso: z.number().int().nonnegative(),
  valorTotal: number, valorInsumosMedicamentos: number, valorServicios: number,
  cargosEnCero: z.number().int().nonnegative(), cargosNegativos: z.number().int().nonnegative(),
  diario: z.array(z.object({ fecha: day, cargos: z.number().int().positive(), valorTotal: number })),
  cargos: z.array(z.object({
    ordinal: z.number().int().positive(), episodio: z.string().regex(/^Estancia \d{4,}$/), fecha: day,
    codigo: z.string().max(1000), nombre: z.string().max(1000), tipo: z.enum(["INSUMO_MEDICAMENTO", "SERVICIO"]),
    cantidad: number, valorUnitario: number, valorTotal: number,
  })).max(100000),
}).superRefine((value, context) => {
  if (!validRange(value.inicio, value.final) || value.totalCargos !== value.cargos.length ||
      new Set(value.cargos.map(c => c.ordinal)).size !== value.cargos.length ||
      new Set(value.cargos.map(c => c.episodio)).size !== value.registrosIngreso ||
      value.cargos.some(c => c.fecha < value.inicio || c.fecha > value.final) ||
      value.diario.some(d => d.fecha < value.inicio || d.fecha > value.final)) {
    context.addIssue({ code: "custom", message: "Los cargos no corresponden al rango solicitado." });
  }
});
export type AcostadoReport = z.infer<typeof acostadoSchema>;
export type AcostadoCargo = AcostadoReport["cargos"][number];
export class AcostadoError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

export async function fetchAcostado(range: DateRange, idContrato: number, signal?: AbortSignal): Promise<AcostadoReport> {
  const base = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/$/, "");
  const params = new URLSearchParams({ ...range, centroId: "99", idContrato: String(idContrato) });
  let response: Response;
  try {
    response = await fetch(`${base}/api/v1/pfgp-analytics/acostado/cargos?${params}`, {
      signal, cache: "no-store", credentials: "omit", headers: { Accept: "application/json" },
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AcostadoError("CONNECTION", "No pudimos conectar con el backend para consultar Acostado.");
  }
  if (!response.ok) {
    let code: unknown;
    try { code = (await response.json())?.detail?.code; } catch { /* Keep provider bodies private. */ }
    if (code === "ACOSTADO_UNAVAILABLE") throw new AcostadoError(code, "La consulta de acostado por fecha aún no está habilitada en el origen. Este período no tiene un resultado verificable.");
    if (code === "ACOSTADO_RANGE_TOO_LARGE") throw new AcostadoError(code, "El rango supera el límite de cargos. Selecciona un período más corto.");
    if (code === "SOURCE_AUTH_REQUIRED") throw new AcostadoError(code, "Eklipse requiere una credencial válida con permiso para consultar estos cargos.");
    throw new AcostadoError("SOURCE_ERROR", "No se pudieron obtener cargos válidos para estas fechas. Vuelve a consultar.");
  }
  if (response.headers.get("X-PFGP-Privacy") !== "aliases-v1") throw new AcostadoError("PRIVACY", "Actualiza el backend para consultar cargos con identidades protegidas.");
  let payload: unknown;
  try { payload = await response.json(); } catch { throw new AcostadoError("INVALID", "La respuesta de Acostado no es válida."); }
  const parsed = acostadoSchema.safeParse(payload);
  if (!parsed.success || parsed.data.inicio !== range.inicio || parsed.data.final !== range.final || parsed.data.idContrato !== idContrato) {
    throw new AcostadoError("INVALID", "Los cargos recibidos no corresponden al contrato y las fechas seleccionadas.");
  }
  return parsed.data;
}
