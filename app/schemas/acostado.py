from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field


class CargoOrigen(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    idCargo: int = Field(strict=True, gt=0)
    ingresoId: int = Field(strict=True, gt=0)
    fechaOrden: datetime
    codigo: str = Field(max_length=1000)
    nombre: str = Field(max_length=1000)
    tipo: Literal['INSUMO_MEDICAMENTO', 'SERVICIO']
    cantidad: Decimal
    valorUnitario: Decimal
    valorTotal: Decimal


class AcostadoOrigen(BaseModel):
    version: Literal['acostado-cargos-v1']
    inicio: date
    final: date
    centroId: Literal[99]
    idContrato: int = Field(strict=True, gt=0)
    baseFecha: Literal['fechaOrden']
    zonaHoraria: Literal['America/Bogota']
    cargos: list[CargoOrigen] = Field(max_length=100000)


class CargoResponse(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    ordinal: int
    episodio: str
    fecha: date
    codigo: str
    nombre: str
    tipo: Literal['INSUMO_MEDICAMENTO', 'SERVICIO']
    cantidad: float
    valorUnitario: float
    valorTotal: float


class CargosDiaResponse(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    fecha: date
    cargos: int
    valorTotal: float


class AcostadoResponse(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    inicio: date
    final: date
    centroId: Literal[99]
    idContrato: int
    baseFecha: Literal['fechaOrden']
    zonaHoraria: Literal['America/Bogota']
    consultaRecibidaEn: AwareDatetime
    totalCargos: int
    registrosIngreso: int
    valorTotal: float
    valorInsumosMedicamentos: float
    valorServicios: float
    cargosEnCero: int
    cargosNegativos: int
    diario: list[CargosDiaResponse]
    cargos: list[CargoResponse]
