import { z } from "zod";

const number = z.number().finite();
const metric = number.nullable();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = z.string().max(1000);
const receivedAt = z.string().datetime({ offset: true });
const balance = z.object({
  cabecera: metric,
  sumaComponentes: metric,
  diferencia: metric,
  estado: z.enum(["conciliado", "con_diferencia", "no_evaluable"]),
});

export type TemporalBasis = "dias30" | "calendario";
const financialSummary = z.object({
  presupuestoContractualReportado: metric,
  sumaLimitesAgrupadores: metric,
  diferenciaPresupuestos: metric,
  coberturaLimitesPct: metric,
  ejecucionContractualPct: metric,
  participacionEventosPct: metric,
});
const exposure = z.object({
  estado: z.enum(["disponible", "no_disponible", "solapamiento"]),
  registrosAcostado: metric,
  totalAcostado: metric,
  totalCombinado: metric,
  ejecucionCombinadaPct: metric,
  disponibilidadCalculada: metric,
  disponibilidadReportada: metric,
  diferenciaDisponibilidad: metric,
  ingresosCompartidos: number,
  supuestoMismoCorte: z.literal(true),
});
const timeReference = z.object({
  diasReferencia: number,
  facturacionNormalizada: metric,
  avanceReferenciaPct: metric,
});

const groupReference = {
  idAgrupador: z.number().int().nullable(),
  ordinalAgrupador: z.number().int().positive().optional(),
};
const hasGroupReference = (group: { idAgrupador: number | null; ordinalAgrupador?: number }) =>
  group.ordinalAgrupador != null || group.idAgrupador != null;

const group = z.object({
  ...groupReference,
  nombre: text,
  peso: metric.optional(),
  // Una propiedad omitida identifica respuestas anteriores. null conserva la ausencia de origen.
  pesoReportado: metric.optional(),
  limitePresupuestalReportado: metric.optional(),
  eventosContratadosReportados: metric.optional(),
  iteracionesReportadasOrigen: metric.optional(),
  cmeFacturado: metric.optional(),
  diferenciaEventos: metric.optional(),
  totalDiferencia: metric.optional(),
  porcentajeDiferencia: metric.optional(),
  limitePresupuestal: metric,
  totalFacturado: metric,
  porcentajeEjecutado: metric,
  burnRateRatio: metric,
  proyeccionCierre30Dias: metric,
  eventosContratados: metric,
  iteracionesReportadasAPI: number,
  iteracionesRealesJSON: number,
  discrepanciaConteoEventos: number,
  cumplimientoFrecuenciaPct: metric,
  cmeContratado: metric,
  cmeRealPromedio: metric,
  estadoAlerta: text,
  efectoVolumen: metric,
  efectoValor: metric,
  diferenciaPresupuestoImplicito: metric,
  medianaFacturacion: metric,
  p90Facturacion: metric,
  cantidadObservaciones: number,
}).refine(hasGroupReference);
const episode = z.object({
  consecutivoIngreso: z.number().int().positive(),
  paciente: z.string().regex(/^Episodio \d{4,}$/),
  agrupador: text,
  ...groupReference,
  fechaIngreso: z.literal(""),
  diasEstanciaReportados: metric.optional(),
  facturadoReportado: metric.optional(),
  consumoBrutoServicios: metric.optional(),
  diasEstancia: metric,
  totalFacturadoCabecera: metric,
  sumaServiciosDetalle: metric,
  discrepanciaIntegridad: metric,
  totalRecuperado: metric,
  discrepanciaResidual: metric,
  importeEntidadServicios: metric,
  importePacienteServicios: metric,
  montoDuplicadoDetectado: metric,
  cmeContratado: metric,
  ratioSeveridadCME: metric,
  costoDiarioEstancia: metric,
  gastoInsumos: metric,
  indicePresionInsumosPct: metric,
}).refine(hasGroupReference);
export const dashboardSchema = z.object({
  resumenFinanciero: financialSummary,
  exposicion: exposure,
  conciliacionNiveles: z.object({
    contratoAgrupadores: balance,
    contratoEpisodios: balance,
    agrupadores: z.array(balance.extend({
      ...groupReference,
      nombre: text,
      cantidadEpisodios: z.number().int().nonnegative(),
    }).refine(hasGroupReference)),
    agrupadoresConciliados: z.number().int().nonnegative(),
    agrupadoresConDiferencia: z.number().int().nonnegative(),
    agrupadoresNoEvaluables: z.number().int().nonnegative(),
    montoAbsolutoDiferenciasAgrupadores: metric,
  }),
  conciliacion: z.object({
    episodiosEvaluables: number,
    episodiosConciliados: number,
    episodiosConDiferencia: number,
    episodiosNoEvaluables: number,
    porcentajeConciliadoPct: metric,
    montoAbsolutoSinExplicar: metric,
  }),
  referenciasTemporales: z.object({
    dias30: timeReference,
    calendario: timeReference.nullable(),
    motivoCalendario: text.nullable(),
  }),
  concentracion: z.object({
    totalFacturadoEpisodios: metric,
    cantidadEpisodios: number,
    cantidadTop10: number,
    top10Pct: metric,
    cantidadTopDecil: number,
    topDecilPct: metric,
  }),
  paretoUniverso: z.object({
    totalServicios: number,
    valorTotal: number,
    porcentajesDisponibles: z.boolean(),
    restoTop10: number,
  }),
  metadata: z.object({
    corteId: z.string().regex(/^[a-f0-9]{64}$/),
    centroId: z.literal(99),
    consultaRecibidaEn: receivedAt,
    idContrato: z.number().int(),
    codigoContrato: text,
    nombreContrato: text,
    fechaInicio: date,
    fechaFinal: date,
    diasCorteAnalizados: number,
    avanceTemporalMesPct: metric,
    revision: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  kpisGlobales: z.object({
    presupuestoTotalLimite: metric,
    totalFacturadoContrato: metric,
    totalRecuperadoCopagos: metric,
    tasaRecuperacionPct: metric,
    ejecucionGlobalPct: metric,
    burnRateGlobal: metric,
    proyeccionFacturacion30Dias: metric,
    indicePresionInsumosGlobalPct: metric,
    totalEpisodiosAtendidos: number,
  }),
  auditoriaCalidadDatos: z.object({
    totalServiciosAnalizados: number,
    agrupadoresConCaracteresSucios: number,
    serviciosConIdDuplicado: number,
    montoInfladoPorDuplicidad: metric,
    serviciosFacturadosEnCero: number,
    lucroCesantePorServiciosEnCero: metric,
    gastoHuerfanoAgrupadorEventos: metric,
  }),
  agrupadores: z.array(group),
  episodios: z.array(episode),
  paretoCostos: z.array(
    z.object({
      nombre: text,
      tipo: text,
      cantidad: number,
      valorTotal: number,
    }),
  ),
});
export type Dashboard = z.infer<typeof dashboardSchema>;
export type Episode = Dashboard["episodios"][number];
export type Group = Dashboard["agrupadores"][number];
export type DateRange = { inicio: string; final: string };

export const groupPatientsRequestSchema = z.object({
  inicio: date,
  final: date,
  centroId: z.literal(99),
  idContrato: z.number().int().positive(),
  corteId: z.string().regex(/^[a-f0-9]{64}$/),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  ordinalAgrupador: z.number().int().positive(),
});
export type GroupPatientsRequest = z.infer<typeof groupPatientsRequestSchema>;

export const groupPatientsSchema = groupPatientsRequestSchema.extend({
  pacientes: z.array(z.object({
    consecutivoIngreso: z.number().int().positive(),
    nombrePaciente: text.nullable(),
  })).refine((rows) => new Set(rows.map((row) => row.consecutivoIngreso)).size === rows.length),
});
export type GroupPatients = z.infer<typeof groupPatientsSchema>;

export const patientDrillDownSchema = z.object({
  inicio: date,
  final: date,
  centroId: z.literal(99),
  idContrato: z.number().int().positive(),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  episodio: episode,
  auditoriaEpisodio: z.object({
    serviciosDuplicados: z.number().int().nonnegative(),
    montoDuplicado: number,
    serviciosEnCero: z.number().int().nonnegative(),
  }),
  servicios: z.array(z.object({
    id: text,
    codigo: text,
    nombre: text,
    idAgrupador: z.union([number, text]).nullish(),
    nombreAgrupador: text.nullish(),
    cantidadReportada: metric.optional(),
    valorProductoReportado: metric.optional(),
    valorTotalReportado: metric.optional(),
    tipo: z.enum(["PROCEDIMIENTO/CUPS", "INSUMO/MEDICAMENTO"]),
    cantidad: number,
    valorProducto: number,
    valorTotal: number,
    importeEntidad: metric,
    importePaciente: metric,
    es_duplicado: z.boolean(),
    es_cero: z.boolean(),
  })),
});
export type PatientDrillDown = z.infer<typeof patientDrillDownSchema>;
export type DrillDownRequest = DateRange & {
  corteId?: string;
  centroId: number;
  idContrato: number;
  consecutivoIngreso: number;
  revision: string;
};

export const contractsSchema = z
  .object({
    corteId: z.string().regex(/^[a-f0-9]{64}$/),
    consultaRecibidaEn: receivedAt,
    inicio: date,
    final: date,
    centroId: z.literal(99),
    totalContratos: z.number().int().nonnegative(),
    contratos: z.array(
      z.object({
        idContrato: z.number().int().positive(),
        codigoContrato: text,
        nombreContrato: text,
        totalFacturadoContrato: metric,
        presupuestoTotalLimite: metric,
        totalRecuperado: metric,
        cantidadIteracciones: z.number().int().nullable().optional(),
        totalDiferencia: metric.optional(),
        porcentajeDiferencia: metric.optional(),
        cantidadAgrupadores: z.number().int().nonnegative(),
        resumenFinanciero: financialSummary,
        exposicion: exposure,
      }),
    ),
  })
  .refine(
    (value) =>
      value.totalContratos === value.contratos.length &&
      new Set(value.contratos.map((c) => c.idContrato)).size ===
        value.contratos.length,
  );
export type Contracts = z.infer<typeof contractsSchema>;
