from datetime import date, datetime
from fastapi import FastAPI, Depends, HTTPException, Response, Query, Path
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.schemas.pfgp_schemas import PfgpQuerySchema, AnalyticsReportResponse, ContractsResponse
from app.adapters.eklipse_client import EklipseClient, EklipseAuthError
from app.services.pfgp_analytics_service import PfgpAnalyticsService, NoDataError, MultipleContractsError, StaleReportError
from app.schemas.pfgp_schemas import GroupPatientsResponse, PatientDrillDownResponse
from app.routers.contract_registration import router as contract_registration_router
from app.schemas.acostado import AcostadoResponse
from app.services.acostado_service import AcostadoError, build_acostado_report
from app.services.source_cuts import source_cuts

app = FastAPI(
    title=settings.PROJECT_NAME,
    description="Motor analítico y de auditoría forense para contratos PFGP del Grupo Clínica Médicos (Eklipse).",
    version=settings.VERSION
)
app.include_router(contract_registration_router, prefix=settings.API_V1_STR)

# Configurar CORS para el frontend (Angular, React, Vue o Streamlit)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173", "http://127.0.0.1:4173"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Accept", "Content-Type"],
    expose_headers=["X-PFGP-Privacy"],
)
@app.middleware("http")
async def private_responses(request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


def get_query(inicio: date, final: date, centroId: int = Query(default=99, ge=99, le=99)):
    if inicio > final:
        raise HTTPException(status_code=422, detail="La fecha inicial debe ser anterior o igual a la final.")
    return PfgpQuerySchema(inicio=inicio.isoformat(), final=final.isoformat(), centroId=centroId)

def get_analytics_service():
    client = EklipseClient()
    return PfgpAnalyticsService(client)


def get_acostado_client():
    return EklipseClient()


@app.get(f"{settings.API_V1_STR}/pfgp-analytics/acostado/cargos", response_model=AcostadoResponse)
async def get_acostado_cargos(
    response: Response,
    idContrato: int = Query(ge=1, le=2147483647),
    corteId: str | None = Query(default=None, pattern=r"^[a-f0-9]{64}$"),
    query: PfgpQuerySchema = Depends(get_query),
    client: EklipseClient = Depends(get_acostado_client),
):
    try:
        raw, received_at = (source_cuts.get(corteId, query.inicio, query.final, query.centroId) if corteId is not None
                            else (await client.fetch_data(query.inicio, query.final, query.centroId), None))
        report = build_acostado_report(raw, query.inicio, query.final, query.centroId, idContrato)
        if received_at is not None:
            report.consultaRecibidaEn = datetime.fromisoformat(received_at)
        response.headers['X-PFGP-Privacy'] = 'pacientes-v1'
        return report
    except AcostadoError as error:
        raise HTTPException(status_code=error.status, detail={'code': error.code, 'message': error.message}) from None
    except Exception as error:
        raise source_error(error) from None

def source_error(error: Exception) -> HTTPException:
    if isinstance(error, NoDataError):
        return HTTPException(status_code=404, detail="Sin datos para el contrato o rango seleccionado.")
    if isinstance(error, MultipleContractsError):
        return HTTPException(status_code=409, detail={"code": "DUPLICATE_CONTRACTS", "message": "El origen devolvió identificadores de contrato repetidos o falta seleccionar un contrato."})
    if isinstance(error, StaleReportError):
        return HTTPException(status_code=409, detail={"code": "STALE_REPORT", "message": "El corte ya no está disponible. Pulsa Actualizar corte antes de continuar."})
    if isinstance(error, EklipseAuthError):
        return HTTPException(status_code=503, detail={"code": "SOURCE_AUTH_REQUIRED", "message": "Configura o renueva EKLIPSE_TOKEN en el backend."})
    return HTTPException(status_code=502, detail="No se pudo obtener un informe válido de Eklipse. Revisa la conexión y configuración local.")


@app.get(f"{settings.API_V1_STR}/pfgp-analytics/contratos", response_model=ContractsResponse)
async def get_contracts(
    response: Response,
    query: PfgpQuerySchema = Depends(get_query),
    service: PfgpAnalyticsService = Depends(get_analytics_service)
):
    try:
        catalog = await service.list_contracts(query.inicio, query.final, query.centroId)
        validated = ContractsResponse.model_validate(catalog)
        response.headers["X-PFGP-Privacy"] = "aliases-v1"
        return validated
    except Exception as error:
        raise source_error(error) from None


@app.get(f"{settings.API_V1_STR}/pfgp-analytics/dashboard", response_model=AnalyticsReportResponse | ContractsResponse)
async def get_dashboard_data(
    response: Response,
    idContrato: int | None = Query(default=None, ge=1),
    corteId: str | None = Query(default=None, pattern=r"^[a-f0-9]{64}$"),
    query: PfgpQuerySchema = Depends(get_query),
    service: PfgpAnalyticsService = Depends(get_analytics_service)
):
    try:
        report = await service.generate_contract_report(
            inicio=query.inicio,
            final=query.final,
            centro_id=query.centroId,
            id_contrato=idContrato,
            corte_id=corteId,
        )
        model = ContractsResponse if "contratos" in report else AnalyticsReportResponse
        validated = model.model_validate(report)
        response.headers["X-PFGP-Privacy"] = "aliases-v1"
        return validated
    except Exception as error:
        raise source_error(error) from None

@app.get(f"{settings.API_V1_STR}/pfgp-analytics/agrupadores/{{ordinal_agrupador}}/pacientes", response_model=GroupPatientsResponse)
def get_group_patients(
    response: Response,
    inicio: date,
    final: date,
    ordinal_agrupador: int = Path(ge=1),
    centroId: int = Query(ge=99, le=99),
    idContrato: int = Query(ge=1),
    corteId: str = Query(pattern=r"^[a-f0-9]{64}$"),
    revision: str = Query(pattern=r"^[a-f0-9]{64}$"),
    service: PfgpAnalyticsService = Depends(get_analytics_service),
):
    query = get_query(inicio, final, centroId)
    try:
        result = service.get_group_patients(
            query.inicio, query.final, query.centroId, ordinal_agrupador, idContrato, revision, corteId,
        )
        validated = GroupPatientsResponse.model_validate(result)
        response.headers["X-PFGP-Privacy"] = "pacientes-v1"
        return validated
    except Exception as error:
        raise source_error(error) from None


@app.get(f"{settings.API_V1_STR}/pfgp-analytics/episodio/{{consecutivo_ingreso}}", response_model=PatientDrillDownResponse)
async def get_patient_drilldown(
    response: Response,
    consecutivo_ingreso: int = Path(ge=1),
    idContrato: int = Query(ge=1),
    revision: str = Query(pattern=r"^[a-f0-9]{64}$"),
    corteId: str | None = Query(default=None, pattern=r"^[a-f0-9]{64}$"),
    query: PfgpQuerySchema = Depends(get_query),
    service: PfgpAnalyticsService = Depends(get_analytics_service)
):
    try:
        result = await service.get_patient_drilldown(
            query.inicio, query.final, query.centroId, consecutivo_ingreso, idContrato, revision, corteId,
        )
        validated = PatientDrillDownResponse.model_validate(result)
        response.headers["X-PFGP-Privacy"] = "aliases-v1"
        return validated
    except Exception as error:
        raise source_error(error) from None

@app.get("/health")
async def health_check():
    return {"status": "ok", "project": settings.PROJECT_NAME, "version": settings.VERSION}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host=settings.HOST, port=settings.PORT, reload=settings.DEBUG)
