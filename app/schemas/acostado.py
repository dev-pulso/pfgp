from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field


class ServicioAcostadoOrigen(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    codigo: str | None = Field(default=None, max_length=1000)
    nombre: str | None = Field(default=None, max_length=1000)
    cantidad: Decimal | None = None
    valorProducto: Decimal | None = None
    valorTotal: Decimal | None = None
    idAgrupador: int | None = Field(default=None, strict=True)
    nombreAgrupador: str | None = Field(default=None, max_length=1000)


class RegistroAcostadoOrigen(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    consecutivoIngreso: int | None = Field(default=None, gt=0, strict=True)
    nombreCompletoPaciente: str | None = Field(default=None, max_length=1000)
    diasEstancia: int | None = Field(default=None, ge=0)
    totalFacturado: Decimal | None = None
    servicios: list[ServicioAcostadoOrigen] | None = None


class ContratoAcostadoOrigen(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    idContrato: int = Field(gt=0)
    totalFacturado: Decimal | None = None
    iteracciones: list[RegistroAcostadoOrigen]


class CargoResponse(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    ordinal: int
    ingresoOrdinal: int
    episodio: str
    fecha: Literal[None] = None
    diasEstancia: int | None
    codigo: str
    nombre: str
    tipo: Literal['INSUMO_MEDICAMENTO', 'SERVICIO']
    cantidad: float | None
    valorUnitario: float | None
    valorTotal: float | None
    idAgrupador: int | None
    nombreAgrupador: str | None


class AgrupadorAcostadoResponse(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    idAgrupador: int | None
    nombre: str | None
    totalCargos: int
    valorTotal: float | None


class IngresoAcostadoResponse(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    consecutivoIngreso: int | None
    nombrePaciente: str | None = Field(max_length=1000)
    ordinal: int
    episodio: str
    diasEstancia: int | None
    valorReportado: float | None
    sumaServicios: float | None
    diferenciaCabecera: float | None
    totalCargos: int
    detalleDisponible: bool
    agrupadores: list[AgrupadorAcostadoResponse]


class AcostadoResponse(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    inicio: date
    final: date
    centroId: Literal[99]
    idContrato: int
    fuente: Literal['acostado'] = 'acostado'
    fechaCargosValidada: Literal[False] = False
    consultaRecibidaEn: AwareDatetime
    totalCargos: int
    registrosIngreso: int
    registrosSinDetalle: int
    valorTotal: float | None
    sumaServicios: float | None
    diferenciaCabecera: float | None
    valorInsumosMedicamentos: float | None
    valorServicios: float | None
    cargosEnCero: int
    cargosNegativos: int
    cargosSinImporte: int
    cargos: list[CargoResponse]
    ingresos: list[IngresoAcostadoResponse]
