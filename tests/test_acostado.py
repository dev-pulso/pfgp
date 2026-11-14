"""Dated charges: synthetic data only; no Eklipse or clinical files."""
from copy import deepcopy

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.adapters.acostado_client import AcostadoClient
from app.config import settings
from app.main import app, get_acostado_client

URL = '/api/v1/pfgp-analytics/acostado/cargos'
PARAMS = dict(inicio='2026-10-01', final='2026-10-31', centroId=99, idContrato=760)


def source(inicio='2026-10-01', final='2026-10-31'):
    return dict(version='acostado-cargos-v1', inicio=inicio, final=final, centroId=99, idContrato=760,
                baseFecha='fechaOrden', zonaHoraria='America/Bogota', cargos=[
        dict(idCargo=87654321, ingresoId=98765432, fechaOrden=f'{inicio}T00:00:00', codigo='MEDICAMENTOS',
             nombre='Insumo sintético', tipo='INSUMO_MEDICAMENTO', cantidad='2', valorUnitario='10.1234',
             valorTotal='20.2468', nombreCompletoPaciente='IDENTIDAD_NO_PUBLICAR', documentoPaciente='NO_PUBLICAR'),
        dict(idCargo=87654322, ingresoId=98765432, fechaOrden=f'{final}T23:59:59.997', codigo='CUPS',
             nombre='Servicio sintético', tipo='SERVICIO', cantidad='1', valorUnitario='30', valorTotal='30'),
    ])


class FakeClient:
    def __init__(self, data): self.data, self.calls = data, []
    async def fetch_cargos(self, *args):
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
def test_dynamic_ranges_full_days_and_private_response(inicio, final):
    fake = install(source(inicio, final))
    response = TestClient(app).get(URL, params={**PARAMS, 'inicio': inicio, 'final': final})
    assert response.status_code == 200
    report = response.json()
    assert report['valorTotal'] == 50.2468
    assert report['valorInsumosMedicamentos'] == 20.2468
    assert report['valorServicios'] == 30
    assert report['totalCargos'] == 2 and report['registrosIngreso'] == 1
    assert all(c['episodio'] == 'Estancia 0001' for c in report['cargos'])
    assert report['cargos'][0]['fecha'] == inicio and report['cargos'][1]['fecha'] == final
    assert sum(d['cargos'] for d in report['diario']) == 2
    assert fake.calls == [(inicio, final, 99, 760)]
    assert response.headers['x-pfgp-privacy'] == 'aliases-v1'
    assert response.headers['cache-control'] == 'no-store'
    assert report['consultaRecibidaEn'].endswith('Z')
    for secret in ('87654321', '98765432', 'IDENTIDAD_NO_PUBLICAR', 'NO_PUBLICAR', 'SYNTHETIC_TOKEN'):
        assert secret not in response.text


@pytest.mark.parametrize('change', ['before', 'after', 'duplicate', 'missing_date', 'wrong_total', 'nonfinite', 'old_endpoint', 'contract', 'range', 'basis', 'zone'])
def test_rejects_unverifiable_results_without_fallback(change):
    data = source()
    row = data['cargos'][0]
    if change == 'before': row['fechaOrden'] = '2026-09-30T23:59:59'
    elif change == 'after': row['fechaOrden'] = '2026-11-01T00:00:00'
    elif change == 'duplicate': data['cargos'][1]['idCargo'] = row['idCargo']
    elif change == 'missing_date': del row['fechaOrden']
    elif change == 'wrong_total': row['valorTotal'] = '100'
    elif change == 'nonfinite': row['cantidad'] = 'NaN'
    elif change == 'old_endpoint': data = {'acostado': []}
    elif change == 'contract': data['idContrato'] = 761
    elif change == 'range': data['inicio'] = '2026-09-01'
    elif change == 'basis': data['baseFecha'] = 'fechaIngreso'
    elif change == 'zone': data['zonaHoraria'] = 'UTC'
    install(data)
    response = TestClient(app).get(URL, params=PARAMS)
    assert response.status_code == 502
    assert response.json()['detail']['code'] == 'ACOSTADO_INVALID_SOURCE'
    assert 'NO_PUBLICAR' not in response.text


def test_timezone_boundary_empty_result_and_signed_adjustments():
    data = source('2027-01-01', '2027-01-01')
    data['cargos'][0].update(fechaOrden='2027-01-02T04:59:59Z', cantidad='-1', valorUnitario='10', valorTotal='-10')
    data['cargos'][1].update(cantidad='0', valorTotal='0')
    install(data)
    params = {**PARAMS, 'inicio': data['inicio'], 'final': data['final']}
    report = TestClient(app).get(URL, params=params).json()
    assert report['valorTotal'] == -10
    assert report['cargosNegativos'] == 1 and report['cargosEnCero'] == 1
    assert report['diario'] == [{'fecha': '2027-01-01', 'cargos': 2, 'valorTotal': -10}]
    data['cargos'] = []
    empty = TestClient(app).get(URL, params=params)
    assert empty.status_code == 200
    assert empty.json()['valorTotal'] == 0 and empty.json()['cargos'] == []


@pytest.mark.parametrize('changes', [
    {'inicio': '2026-02-30'}, {'inicio': '2026-11-01'}, {'final': 'invalid'},
    {'centroId': 1}, {'idContrato': 0}, {'idContrato': '760 OR 1=1'},
])
def test_invalid_filters_rejected_before_source(changes):
    fake = install(source())
    assert TestClient(app).get(URL, params={**PARAMS, **changes}).status_code == 422
    assert fake.calls == []


def test_unconfigured_source_has_no_fabricated_zero_result():
    app.dependency_overrides[get_acostado_client] = lambda: AcostadoClient('')
    response = TestClient(app).get(URL, params=PARAMS)
    assert response.status_code == 503
    assert response.json()['detail']['code'] == 'ACOSTADO_UNAVAILABLE'


def test_fractional_quantities_preserve_eight_decimal_product():
    data = source()
    data['cargos'] = [{**data['cargos'][0], 'cantidad': '0.1234', 'valorUnitario': '0.1234', 'valorTotal': '0.01522756'}]
    install(data)
    response = TestClient(app).get(URL, params=PARAMS)
    assert response.status_code == 200
    assert response.json()['valorTotal'] == 0.01522756


@pytest.mark.parametrize('status,expected', [(200, 200), (404, 503), (401, 503), (403, 503), (500, 502), (302, 502), (422, 422)])
def test_adapter_sends_exact_context_and_safe_errors(monkeypatch, status, expected):
    async def fake_get(client, url, params):
        assert str(url) == 'https://test.invalid/v1/pfgp/acostado/cargos'
        assert client.headers['Authorization'] == 'Bearer SYNTHETIC_TOKEN'
        assert params == PARAMS
        payload = source() if status == 200 else {'code': 'ACOSTADO_RANGE_TOO_LARGE', 'message': 'PRIVATE_PROVIDER_ERROR'}
        return httpx.Response(status, json=payload, request=httpx.Request('GET', url))
    monkeypatch.setattr(httpx.AsyncClient, 'get', fake_get)
    app.dependency_overrides[get_acostado_client] = lambda: AcostadoClient('https://test.invalid/v1/pfgp/acostado/cargos')
    response = TestClient(app).get(URL, params=PARAMS)
    assert response.status_code == expected
    assert 'PRIVATE_PROVIDER_ERROR' not in response.text
    assert 'SYNTHETIC_TOKEN' not in response.text
