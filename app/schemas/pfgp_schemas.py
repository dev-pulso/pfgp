from pydantic import BaseModel, Field, ConfigDict, AwareDatetime
from typing import List, Optional, Literal

class FiniteModel(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)


class PfgpQuerySchema(FiniteModel):
    inicio: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$", description="Fecha inicio YYYY-MM-DD")
    final: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$", description="Fecha final YYYY-MM-DD")
    centroId: int = Field(default=99, ge=99, le=99, description="Centro fijo 99")

class MetadataResponse(FiniteModel):
    centroId: Literal[99]
    consultaRecibidaEn: AwareDatetime
    idContrato: int
    codigoContrato: str
    nombreContrato: str
    fechaInicio: str
    fechaFinal: str
    diasCorteAnalizados: int
    avanceTemporalMesPct: float
    revision: str = Field(pattern=r"^[a-f0-9]{64}$")
    corteId: Optional[str] = Field(default=None, pattern=r"^[a-f0-9]{64}$")

class KpisGlobalesResponse(FiniteModel):
    presupuestoTotalLimite: float
    totalFacturadoContrato: float
    totalRecuperadoCopagos: float
    tasaRecuperacionPct: float
    ejecucionGlobalPct: float
    burnRateGlobal: float
    proyeccionFacturacion30Dias: float
    indicePresionInsumosGlobalPct: float
    totalEpisodiosAtendidos: int

class AuditoriaCalidadDatosResponse(FiniteModel):
    totalServiciosAnalizados: int
    agrupadoresConCaracteresSucios: int
    serviciosConIdDuplicado: int
    montoInfladoPorDuplicidad: float
    serviciosFacturadosEnCero: int
    lucroCesantePorServiciosEnCero: float
    gastoHuerfanoAgrupadorEventos: float

class ReferenciaAgrupador(FiniteModel):
    idAgrupador: int | None
    ordinalAgrupador: int = Field(ge=1, description="Posición del agrupador en el contrato de este informe")


class AgrupadorKpiResponse(ReferenciaAgrupador):
    nombre: str
    peso: float
    # Las bases originales distinguen ausencias de ceros en los campos heredados.
    pesoReportado: float | None = None
    limitePresupuestalReportado: float | None = None
    eventosContratadosReportados: float | None = None
    iteracionesReportadasOrigen: float | None = None
    cmeFacturado: float | None = None
    diferenciaEventos: float | None = None
    totalDiferencia: float | None = None
    porcentajeDiferencia: float | None = None
    limitePresupuestal: float
    totalFacturado: float
    totalRecuperado: float
    porcentajeEjecutado: float
    burnRateRatio: Optional[float]
    proyeccionCierre30Dias: float
    deficitProyectado: Optional[float]
    eventosContratados: float
    iteracionesReportadasAPI: int
    iteracionesRealesJSON: int
    discrepanciaConteoEventos: int
    cumplimientoFrecuenciaPct: Optional[float]
    cmeContratado: Optional[float]
    cmeRealPromedio: float
    estadoAlerta: str
    efectoVolumen: Optional[float]
    efectoValor: Optional[float]
    diferenciaPresupuestoImplicito: Optional[float]
    medianaFacturacion: Optional[float]
    p90Facturacion: Optional[float]
    cantidadObservaciones: int

class EpisodioKpiResponse(ReferenciaAgrupador):
    consecutivoIngreso: int = Field(ge=1, description="Ordinal temporal del informe; no es el ingreso del origen")
    paciente: str = Field(pattern=r"^Episodio \d{4,}$", description="Alias temporal sin identidad personal")
    agrupador: str
    fechaIngreso: str = Field(pattern=r"^$", description="Suprimida por privacidad en el dashboard ejecutivo")
    diasEstancia: int
    diasEstanciaReportados: float | None = None
    facturadoReportado: float | None = None
    consumoBrutoServicios: float | None = None
    totalFacturadoCabecera: float
    sumaServiciosDetalle: float
    discrepanciaIntegridad: float
    montoDuplicadoDetectado: float
    cmeContratado: Optional[float]
    ratioSeveridadCME: Optional[float]
    costoDiarioEstancia: float
    gastoInsumos: float
    indicePresionInsumosPct: float
    totalRecuperado: Optional[float]
    discrepanciaResidual: Optional[float]
    importeEntidadServicios: Optional[float]
    importePacienteServicios: Optional[float]


class ServicioAuditadoResponse(FiniteModel):
    id: str
    codigo: str
    nombre: str
    idAgrupador: int | str | None = None
    nombreAgrupador: str | None = None
    cantidadReportada: float | None = None
    valorProductoReportado: float | None = None
    valorTotalReportado: float | None = None
    tipo: Literal["PROCEDIMIENTO/CUPS", "INSUMO/MEDICAMENTO"]
    cantidad: float
    valorProducto: float
    valorTotal: float
    importeEntidad: Optional[float]
    importePaciente: Optional[float]
    es_duplicado: bool
    es_cero: bool


class AuditoriaEpisodioResponse(FiniteModel):
    serviciosDuplicados: int
    montoDuplicado: float
    serviciosEnCero: int


class GroupPatientResponse(FiniteModel):
    consecutivoIngreso: int = Field(ge=1, description="Ordinal temporal del episodio en el informe")
    nombrePaciente: str | None = Field(max_length=1000)


class GroupPatientsResponse(PfgpQuerySchema):
    idContrato: int = Field(ge=1)
    corteId: str = Field(pattern=r"^[a-f0-9]{64}$")
    revision: str = Field(pattern=r"^[a-f0-9]{64}$")
    ordinalAgrupador: int = Field(ge=1)
    pacientes: list[GroupPatientResponse]


class PatientDrillDownResponse(FiniteModel):
    inicio: str
    final: str
    centroId: int = Field(ge=99, le=99)
    idContrato: int
    revision: str = Field(pattern=r"^[a-f0-9]{64}$")
    episodio: EpisodioKpiResponse
    auditoriaEpisodio: AuditoriaEpisodioResponse
    servicios: List[ServicioAuditadoResponse]

class ParetoItemResponse(FiniteModel):
    nombre: str
    tipo: str
    cantidad: float
    valorTotal: float


class ResumenFinancieroResponse(FiniteModel):
    presupuestoContractualReportado: Optional[float]
    sumaLimitesAgrupadores: Optional[float]
    diferenciaPresupuestos: Optional[float]
    coberturaLimitesPct: Optional[float]
    ejecucionContractualPct: Optional[float]
    participacionEventosPct: Optional[float]


class ExposicionResponse(FiniteModel):
    estado: Literal["disponible", "no_disponible", "solapamiento"]
    registrosAcostado: Optional[int]
    totalAcostado: Optional[float]
    totalCombinado: Optional[float]
    ejecucionCombinadaPct: Optional[float]
    disponibilidadCalculada: Optional[float]
    disponibilidadReportada: Optional[float]
    diferenciaDisponibilidad: Optional[float]
    ingresosCompartidos: int
    supuestoMismoCorte: Literal[True]


class ConciliacionResponse(FiniteModel):
    episodiosEvaluables: int
    episodiosConciliados: int
    episodiosConDiferencia: int
    episodiosNoEvaluables: int
    porcentajeConciliadoPct: Optional[float]
    montoAbsolutoSinExplicar: Optional[float]


class BalanceConciliacionResponse(FiniteModel):
    cabecera: Optional[float]
    sumaComponentes: Optional[float]
    diferencia: Optional[float]
    estado: Literal["conciliado", "con_diferencia", "no_evaluable"]


class AgrupadorConciliacionResponse(BalanceConciliacionResponse, ReferenciaAgrupador):
    nombre: str
    cantidadEpisodios: int


class ConciliacionNivelesResponse(FiniteModel):
    contratoAgrupadores: BalanceConciliacionResponse
    contratoEpisodios: BalanceConciliacionResponse
    agrupadores: List[AgrupadorConciliacionResponse]
    agrupadoresConciliados: int
    agrupadoresConDiferencia: int
    agrupadoresNoEvaluables: int
    montoAbsolutoDiferenciasAgrupadores: Optional[float]


class ReferenciaTemporalResponse(FiniteModel):
    diasReferencia: int
    facturacionNormalizada: Optional[float]
    avanceReferenciaPct: float


class ReferenciasTemporalesResponse(FiniteModel):
    dias30: ReferenciaTemporalResponse
    calendario: Optional[ReferenciaTemporalResponse]
    motivoCalendario: Optional[str]


class ConcentracionResponse(FiniteModel):
    totalFacturadoEpisodios: Optional[float]
    cantidadEpisodios: int
    cantidadTop10: int
    top10Pct: Optional[float]
    cantidadTopDecil: int
    topDecilPct: Optional[float]


class ParetoUniversoResponse(FiniteModel):
    totalServicios: int
    valorTotal: float
    porcentajesDisponibles: bool
    restoTop10: float

class AnalyticsReportResponse(FiniteModel):
    metadata: MetadataResponse
    kpisGlobales: KpisGlobalesResponse
    auditoriaCalidadDatos: AuditoriaCalidadDatosResponse
    agrupadores: List[AgrupadorKpiResponse]
    episodios: List[EpisodioKpiResponse]
    paretoCostos: List[ParetoItemResponse]
    resumenFinanciero: ResumenFinancieroResponse
    exposicion: ExposicionResponse
    conciliacion: ConciliacionResponse
    conciliacionNiveles: ConciliacionNivelesResponse
    referenciasTemporales: ReferenciasTemporalesResponse
    concentracion: ConcentracionResponse
    paretoUniverso: ParetoUniversoResponse


class ContractSummaryResponse(FiniteModel):
    idContrato: int
    codigoContrato: str
    nombreContrato: str
    totalFacturadoContrato: Optional[float]
    presupuestoTotalLimite: Optional[float]
    totalRecuperado: Optional[float]
    cantidadIteracciones: int | None = None
    totalDiferencia: float | None = None
    porcentajeDiferencia: float | None = None
    cantidadAgrupadores: int
    resumenFinanciero: ResumenFinancieroResponse
    exposicion: ExposicionResponse


class ContractsResponse(FiniteModel):
    corteId: str = Field(pattern=r"^[a-f0-9]{64}$")
    inicio: str
    final: str
    centroId: int = Field(default=99, ge=99, le=99)
    consultaRecibidaEn: AwareDatetime
    totalContratos: int
    contratos: List[ContractSummaryResponse]
