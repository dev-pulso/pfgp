"""Acostado uses the normal source response; synthetic records only."""
from copy import deepcopy

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.adapters.eklipse_client import EklipseClient
from app.config import settings
from app.main import app, get_acostado_client

URL = '/api/v1/pfgp-analytics/acostado/cargos'
PARAMS = dict(inicio='2026-10-01', final='2026-10-31', centroId=99, idContrato=760)


def source():
    return {'facturado': [], 'consolidado': [], 'acostado': [{
        'idContrato': 760, 'totalFacturado': '50.2468', 'iteracciones': [{
            'consecutivoIngreso': 98765432, 'nombreCompletoPaciente': 'PACIENTE SINTETICO',
            'documentoPaciente': 'NO_PUBLICAR', 'fechaIngreso': '2026-11-15T12:00:00', 'diasEstancia': 2, 'totalFacturado': '50.2468',
            'estancias': [{'fechaIngreso': '2026-11-15T12:00:00', 'codigoCama': 'CAMA_PRIVADA'}],
            'servicios': [
                {'id': 87654321, 'codigo': 'MEDICAMENTOS', 'nombre': 'Insumo sintético', 'cantidad': '2', 'valorProducto': '10.1234', 'valorTotal': '20.2468', 'idAgrupador': 2, 'nombreAgrupador': 'HOSPITALIZACION'},
                {'id': 87654321, 'codigo': 'CUPS', 'nombre': 'Servicio sintético', 'cantidad': '1', 'valorProducto': '30', 'valorTotal': '30'},
            ],
        }],
    }]}


class FakeClient:
    def __init__(self, data): self.data, self.calls = data, []
    async def fetch_data(self, *args):
        self.calls.append(args)
        return deepcopy(self.data)


@pytest.fixture(autouse=True)
def isolated(monkeypatch):
    monkeypatch.setattr(settings, 'EKLIPSE_TOKEN', SecretStr('SYNTHETIC_TOKEN'))
    async def block(*args, **kwargs): raise AssertionError('No network in tests')
    monkeypatch.setattr(httpx.AsyncClient, 'get', block)
    yield
    app.dependency_overrides.clear()


def install(data):
    fake = FakeClient(data)
    app.dependency_overrides[get_acostado_client] = lambda: fake
    return fake


@pytest.mark.parametrize('inicio,final', [
    ('2026-10-01', '2026-10-31'), ('2024-02-29', '2024-02-29'),
    ('2026-12-20', '2027-01-05'), ('2025-05-11', '2025-05-11'),
])
def test_normal_block_preserves_detail_with_unknown_charge_dates(inicio, final):
    fake = install(source())
    response = TestClient(app).get(URL, params={**PARAMS, 'inicio': inicio, 'final': final})
    assert response.status_code == 200
    report = response.json()
    assert report['valorTotal'] == report['sumaServicios'] == 50.2468
    assert report['diferenciaCabecera'] == 0
    assert report['valorInsumosMedicamentos'] == 20.2468 and report['valorServicios'] == 30
    assert report['totalCargos'] == 2 and report['registrosIngreso'] == 1
    assert report['fuente'] == 'acostado' and report['fechaCargosValidada'] is False
    assert all(c['episodio'] == 'Estancia 0001' and c['fecha'] is None for c in report['cargos'])
    assert all(c['diasEstancia'] == 2 for c in report['cargos'])
    assert 'diario' not in report and 'baseFecha' not in report
    assert fake.calls == [(inicio, final, 99)]
    assert response.headers['x-pfgp-privacy'] == 'pacientes-v1'
    assert response.headers['cache-control'] == 'no-store'
    assert report['ingresos'][0]['consecutivoIngreso'] == 98765432
    assert report['ingresos'][0]['nombrePaciente'] == 'PACIENTE SINTETICO'
    for secret in ('87654321', 'NO_PUBLICAR', 'CAMA_PRIVADA', 'SYNTHETIC_TOKEN', '2026-11-15'):
        assert secret not in response.text


def test_selects_only_requested_contract_and_retains_repeated_service_ids():
    data = source()
    other = deepcopy(data['acostado'][0])
    other['idContrato'] = 761
    other['iteracciones'][0]['nombreCompletoPaciente'] = 'OTRO_PACIENTE'
    other['iteracciones'][0]['servicios'][0]['nombre'] = 'OTRO_CONTRATO'
    data['acostado'].insert(0, other)
    install(data)
    response = TestClient(app).get(URL, params=PARAMS)
    assert response.status_code == 200
    assert response.json()['totalCargos'] == 2
    assert 'OTRO_CONTRATO' not in response.text
    assert 'OTRO_PACIENTE' not in response.text


@pytest.mark.parametrize('mode', ['absent', 'null', 'empty', 'unmatched'])
def test_absent_block_is_not_a_confirmed_zero(mode):
    data = source()
    if mode == 'absent': del data['acostado']
    elif mode == 'null': data['acostado'] = None
    elif mode == 'empty': data['acostado'] = []
    else: data['acostado'][0]['idContrato'] = 761
    install(data)
    response = TestClient(app).get(URL, params=PARAMS)
    assert response.status_code == 404
    assert response.json()['detail']['code'] == 'ACOSTADO_NOT_AVAILABLE'


def test_explicit_empty_contract_is_available():
    data = source()
    data['acostado'][0].update(totalFacturado=0, iteracciones=[])
    install(data)
    report = TestClient(app).get(URL, params=PARAMS).json()
    assert report['valorTotal'] == report['sumaServicios'] == 0
    assert report['cargos'] == [] and report['registrosSinDetalle'] == 0
    assert report['ingresos'] == []


def test_admissions_keep_reported_headers_and_source_grouping_without_merging():
    data = source()
    first = data['acostado'][0]['iteracciones'][0]
    second = deepcopy(first)
    # Even a repeated real admission ID must not merge separate source rows.
    second.update(totalFacturado=100, diasEstancia=4)
    second['servicios'] = [dict(second['servicios'][0], valorTotal=70)]
    data['acostado'][0]['iteracciones'].append(second)
    fake = install(data)
    response = TestClient(app).get(URL, params=PARAMS)
    assert response.status_code == 200
    report = response.json()
    first, second = report['ingresos']
    assert first['ordinal'] == 1 and second['ordinal'] == 2
    assert first['episodio'] == 'Estancia 0001' and second['episodio'] == 'Estancia 0002'
    assert first['valorReportado'] == first['sumaServicios'] == 50.2468 and first['diferenciaCabecera'] == 0
    assert second['valorReportado'] == 100 and second['sumaServicios'] == 70 and second['diferenciaCabecera'] == -30
    assert first['agrupadores'] == [
        dict(idAgrupador=2, nombre='HOSPITALIZACION', totalCargos=1, valorTotal=20.2468),
        dict(idAgrupador=None, nombre=None, totalCargos=1, valorTotal=30),
    ]
    assert second['agrupadores'] == [dict(idAgrupador=2, nombre='HOSPITALIZACION', totalCargos=1, valorTotal=70)]
    assert [c['ingresoOrdinal'] for c in report['cargos']] == [1, 1, 2]
    assert len(fake.calls) == 1
    assert first['consecutivoIngreso'] == second['consecutivoIngreso'] == 98765432
    assert first['nombrePaciente'] == second['nombrePaciente'] == 'PACIENTE SINTETICO'


def test_missing_empty_and_unknown_admission_details_remain_distinct():
    data = source()
    first = data['acostado'][0]['iteracciones'][0]
    missing, empty = deepcopy(first), deepcopy(first)
    missing.pop('servicios')
    empty.update(servicios=[], totalFacturado=0)
    first['servicios'][0]['valorTotal'] = None
    first['servicios'][1].update(idAgrupador=2, nombreAgrupador='HOSPITALIZACION')
    data['acostado'][0]['iteracciones'].extend([missing, empty])
    install(data)
    report = TestClient(app).get(URL, params=PARAMS).json()
    first, missing, empty = report['ingresos']
    assert first['sumaServicios'] is None and first['agrupadores'][0]['valorTotal'] is None
    assert first['agrupadores'][0]['totalCargos'] == 2
    assert missing['detalleDisponible'] is False and missing['sumaServicios'] is None and missing['agrupadores'] == []
    assert empty['detalleDisponible'] is True and empty['sumaServicios'] == 0 and empty['diferenciaCabecera'] == 0
    assert report['registrosIngreso'] == 3 and report['registrosSinDetalle'] == 1


def test_source_group_ids_and_names_are_not_guessed_or_merged_by_label():
    data = source()
    services = data['acostado'][0]['iteracciones'][0]['servicios']
    services[0].update(idAgrupador=2, nombreAgrupador='MISMO NOMBRE')
    services[1].update(idAgrupador=3, nombreAgrupador='MISMO NOMBRE')
    services.append(dict(services[1], idAgrupador=1, nombreAgrupador='EVENTOS', valorTotal=-5))
    install(data)
    report = TestClient(app).get(URL, params=PARAMS).json()
    assert [g['idAgrupador'] for g in report['ingresos'][0]['agrupadores']] == [2, 3, 1]
    assert report['ingresos'][0]['agrupadores'][2]['valorTotal'] == -5


def test_missing_admission_header_is_not_reconstructed_from_services():
    data = source()
    del data['acostado'][0]['iteracciones'][0]['totalFacturado']
    install(data)
    ingreso = TestClient(app).get(URL, params=PARAMS).json()['ingresos'][0]
    assert ingreso['valorReportado'] is None
    assert ingreso['sumaServicios'] == 50.2468
    assert ingreso['diferenciaCabecera'] is None


def test_missing_admission_number_is_not_replaced_by_ordinal():
    data = source()
    del data['acostado'][0]['iteracciones'][0]['consecutivoIngreso']
    fake = install(data)
    response = TestClient(app).get(URL, params=PARAMS)
    assert response.status_code == 200
    ingreso = response.json()['ingresos'][0]
    assert ingreso['consecutivoIngreso'] is None and ingreso['ordinal'] == 1
    assert len(fake.calls) == 1


@pytest.mark.parametrize('name,expected', [(None, None), ('', None), ('   ', None), ('  PACIENTE SINTETICO  ', 'PACIENTE SINTETICO')])
def test_patient_name_comes_only_from_selected_admission(name, expected):
    data = source()
    data['acostado'][0]['iteracciones'][0]['nombreCompletoPaciente'] = name
    fake = install(data)
    response = TestClient(app).get(URL, params=PARAMS)
    assert response.status_code == 200
    assert response.json()['ingresos'][0]['nombrePaciente'] == expected
    assert 'documentoPaciente' not in response.text
    assert 'NO_PUBLICAR' not in response.text
    assert len(fake.calls) == 1


def test_missing_amounts_and_missing_services_remain_unknown():
    data = source()
    record = data['acostado'][0]['iteracciones'][0]
    record['servicios'][0]['valorTotal'] = None
    record['servicios'][0]['cantidad'] = None
    install(data)
    report = TestClient(app).get(URL, params=PARAMS).json()
    assert report['sumaServicios'] is None and report['diferenciaCabecera'] is None
    assert report['valorInsumosMedicamentos'] is None and report['valorServicios'] == 30
    assert report['cargosSinImporte'] == 1 and report['cargos'][0]['cantidad'] is None
    del record['servicios']
    report = TestClient(app).get(URL, params=PARAMS).json()
    assert report['registrosSinDetalle'] == 1 and report['sumaServicios'] is None
    assert report['valorTotal'] == 50.2468


def test_header_discrepancies_and_signed_adjustments_are_reported_not_rewritten():
    data = source()
    rows = data['acostado'][0]['iteracciones'][0]['servicios']
    rows[0].update(cantidad='-1', valorProducto='10', valorTotal='-10')
    rows[1].update(cantidad=0, valorTotal=0)
    data['acostado'][0]['totalFacturado'] = 100
    install(data)
    report = TestClient(app).get(URL, params=PARAMS).json()
    assert report['valorTotal'] == 100 and report['sumaServicios'] == -10
    assert report['diferenciaCabecera'] == -110
    assert report['cargosEnCero'] == report['cargosNegativos'] == 1


@pytest.mark.parametrize('mode', ['duplicate_contract', 'invalid_block', 'invalid_id', 'missing_records', 'nonfinite'])
def test_malformed_source_fails_safely(mode):
    data = source()
    if mode == 'duplicate_contract': data['acostado'] *= 2
    elif mode == 'invalid_block': data['acostado'] = {}
    elif mode == 'invalid_id': data['acostado'][0]['idContrato'] = True
    elif mode == 'missing_records': del data['acostado'][0]['iteracciones']
    else: data['acostado'][0]['iteracciones'][0]['servicios'][0]['valorTotal'] = 'NaN'
    install(data)
    response = TestClient(app).get(URL, params=PARAMS)
    assert response.status_code == (409 if mode == 'duplicate_contract' else 502)
    assert 'NO_PUBLICAR' not in response.text


@pytest.mark.parametrize('changes', [
    {'inicio': '2026-02-30'}, {'inicio': '2026-11-01'}, {'final': 'invalid'},
    {'centroId': 1}, {'idContrato': 0}, {'idContrato': '760 OR 1=1'},
])
def test_invalid_filters_rejected_before_source(changes):
    fake = install(source())
    assert TestClient(app).get(URL, params={**PARAMS, **changes}).status_code == 422
    assert fake.calls == []


@pytest.mark.parametrize('status,expected', [(200, 200), (404, 502), (401, 503), (403, 503), (500, 502)])
def test_adapter_uses_base_url_without_additional_configuration(monkeypatch, status, expected):
    monkeypatch.setattr(settings, 'EKLIPSE_BASE_URL', 'https://test.invalid/v1/pfgp/centralizado')
    monkeypatch.setenv('EKLIPSE_ACOSTADO_CARGOS_URL', 'https://unused.invalid/do-not-call')
    async def fake_get(client, url, params):
        assert str(url) == settings.EKLIPSE_BASE_URL
        assert client.headers['Authorization'] == 'Bearer SYNTHETIC_TOKEN'
        assert params == {'inicio': PARAMS['inicio'], 'final': PARAMS['final'], 'centroId': 99}
        return httpx.Response(status, json=source() if status == 200 else {'message': 'PRIVATE_PROVIDER_ERROR'}, request=httpx.Request('GET', url))
    monkeypatch.setattr(httpx.AsyncClient, 'get', fake_get)
    response = TestClient(app).get(URL, params=PARAMS)
    assert response.status_code == expected
    assert 'PRIVATE_PROVIDER_ERROR' not in response.text and 'SYNTHETIC_TOKEN' not in response.text
