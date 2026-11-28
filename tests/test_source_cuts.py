"""One upstream response drives every view; all records are synthetic."""
from collections import OrderedDict
from copy import deepcopy

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app, get_analytics_service, get_acostado_client
from app.services.pfgp_analytics_service import PfgpAnalyticsService
from app.services.source_cuts import source_cuts
from test_analytics import financial_source

BASE = '/api/v1/pfgp-analytics'
RANGE = dict(inicio='2026-10-01', final='2026-10-20', centroId=99)


@pytest.fixture
def origin(monkeypatch):
    monkeypatch.setattr(source_cuts, '_cuts', OrderedDict())
    async def block(*args, **kwargs):
        raise AssertionError('Network forbidden')
    monkeypatch.setattr(httpx.AsyncClient, 'get', block)
    class Origin:
        def __init__(self):
            self.data, self.calls = financial_source(), []
            self.data['acostado'][0]['iteracciones'][0]['servicios'] = [
                dict(id=1, codigo='CUPS', nombre='Servicio sintético', cantidad=1, valorProducto=50, valorTotal=50, idAgrupador=1, nombreAgrupador='EVENTOS'),
            ]
        async def fetch_data(self, *args):
            self.calls.append(args)
            return deepcopy(self.data)
    fake = Origin()
    app.dependency_overrides[get_analytics_service] = lambda: PfgpAnalyticsService(fake)
    app.dependency_overrides[get_acostado_client] = lambda: fake
    yield fake
    app.dependency_overrides.clear()


def catalog(client, **changes):
    response = client.get(f'{BASE}/contratos', params={**RANGE, **changes})
    assert response.status_code == 200
    return response.json()


def test_all_views_keep_initial_cut_even_when_origin_changes(origin):
    client = TestClient(app)
    initial = catalog(client)
    params = {**RANGE, 'idContrato': 10, 'corteId': initial['corteId']}
    origin.data['facturado'][0]['totalFacturado'] = 999
    origin.data['facturado'][0]['agrupadores'][0]['iteracciones'] = []
    origin.data['acostado'][0]['totalFacturado'] = 888
    origin.data['acostado'][0]['iteracciones'][0]['nombreCompletoPaciente'] = 'NOMBRE_CAMBIADO_EN_ORIGEN'
    for _ in range(2):
        response = client.get(f'{BASE}/dashboard', params=params)
        assert response.status_code == 200
        report = response.json()
        assert report['kpisGlobales']['totalFacturadoContrato'] == initial['contratos'][0]['totalFacturadoContrato'] == 200
        assert report['exposicion']['totalAcostado'] == 50
        assert report['metadata']['consultaRecibidaEn'] == initial['consultaRecibidaEn']
        assert report['metadata']['corteId'] == initial['corteId']
    request = {**params, 'revision': report['metadata']['revision']}
    detail = client.get(f'{BASE}/episodio/1', params=request)
    assert detail.status_code == 200 and len(detail.json()['servicios']) == 3
    for _ in range(2):
        bed = client.get(f'{BASE}/acostado/cargos', params=params)
        assert bed.status_code == 200 and bed.json()['valorTotal'] == 50
        assert bed.json()['consultaRecibidaEn'] == initial['consultaRecibidaEn']
        assert bed.json()['fechaCargosValidada'] is False
        assert bed.json()['ingresos'][0]['nombrePaciente'] == 'OTRO_NOMBRE_PRIVADO'
        assert 'NOMBRE_CAMBIADO_EN_ORIGEN' not in bed.text
        assert bed.json()['ingresos'][0]['agrupadores'] == [dict(idAgrupador=1, nombre='EVENTOS', totalCargos=1, valorTotal=50)]
        assert bed.json()['cargos'][0]['ingresoOrdinal'] == bed.json()['ingresos'][0]['ordinal']
    assert origin.calls == [('2026-10-01', '2026-10-20', 99)]
    for response in (response, detail, bed):
        assert response.headers['cache-control'] == 'no-store'
        assert response.headers['x-pfgp-privacy'] == ('pacientes-v1' if response is bed else 'aliases-v1')
        assert 'NOMBRE_SINTETICO_PRIVADO' not in response.text
        if response is not bed:
            assert '90000001' not in response.text
    assert bed.json()['ingresos'][0]['consecutivoIngreso'] == 90000001


def test_groups_without_ids_keep_separate_balances_and_episodes_in_the_cut(origin):
    contract = origin.data['facturado'][0]
    first = contract['agrupadores'][0]
    second = deepcopy(first)
    del first['id']
    second.update(id=None, totalFacturado=90)
    second['iteracciones'][0].update(idAgrupador=1, totalFacturado=90)
    contract['agrupadores'].append(second)
    contract['totalFacturado'] = 290
    client = TestClient(app)
    initial = catalog(client)
    params = {**RANGE, 'idContrato': contract['idContrato'], 'corteId': initial['corteId']}
    response = client.get(f'{BASE}/dashboard', params=params)
    assert response.status_code == 200
    report = response.json()
    assert report['metadata']['corteId'] == initial['corteId']
    assert report['kpisGlobales']['totalFacturadoContrato'] == initial['contratos'][0]['totalFacturadoContrato'] == 290
    for rows in (report['agrupadores'], report['episodios'], report['conciliacionNiveles']['agrupadores']):
        assert [(g['ordinalAgrupador'], g['idAgrupador']) for g in rows] == [(1, None), (2, None)]
    assert [g['cabecera'] for g in report['conciliacionNiveles']['agrupadores']] == [200, 90]
    assert report['auditoriaCalidadDatos']['gastoHuerfanoAgrupadorEventos'] == 0
    episode = report['episodios'][1]
    detail = client.get(f"{BASE}/episodio/{episode['consecutivoIngreso']}", params={**params, 'revision': report['metadata']['revision']})
    assert detail.status_code == 200 and detail.json()['episodio'] == episode
    assert len(origin.calls) == 1


def test_refresh_and_new_dates_create_independent_cuts(origin):
    client = TestClient(app)
    first = catalog(client)
    origin.data['facturado'][0]['totalFacturado'] = 999
    refreshed = catalog(client)
    next_range = catalog(client, final='2026-10-31')
    assert len({c['corteId'] for c in (first, refreshed, next_range)}) == 3
    for cut, expected in ((first, 200), (refreshed, 999)):
        report = client.get(f'{BASE}/dashboard', params={**RANGE, 'idContrato': 10, 'corteId': cut['corteId']})
        assert report.status_code == 200
        assert report.json()['kpisGlobales']['totalFacturadoContrato'] == expected
    assert origin.calls == [('2026-10-01', '2026-10-20', 99)] * 2 + [('2026-10-01', '2026-10-31', 99)]


@pytest.mark.parametrize('mode', ['unknown', 'evicted', 'wrong_dates'])
def test_invalid_cut_never_falls_back_to_origin(origin, mode, monkeypatch):
    client = TestClient(app)
    first = catalog(client)
    params = {**RANGE, 'idContrato': 10, 'corteId': first['corteId']}
    if mode == 'unknown': params['corteId'] = '0' * 64
    elif mode == 'wrong_dates': params['final'] = '2026-10-31'
    else:
        monkeypatch.setattr(source_cuts, 'capacity', 1)
        catalog(client)
    previous_calls = len(origin.calls)
    for endpoint in ('dashboard', 'acostado/cargos', 'episodio/1'):
        response = client.get(f'{BASE}/{endpoint}', params={**params, 'revision': 'a' * 64})
        assert response.status_code == 409
        assert response.json()['detail']['code'] == 'STALE_REPORT'
    assert len(origin.calls) == previous_calls


def test_removed_endpoint_is_not_published_or_dispatched(origin):
    client = TestClient(app)
    removed_path = f'{BASE}/simulador-exclusiones'
    spec = client.get('/openapi.json').json()
    assert removed_path not in spec['paths']
    assert not any('Simulacion' in name or 'Simulado' in name for name in spec['components']['schemas'])
    assert client.post(removed_path, json=RANGE).status_code == 404
    assert origin.calls == []
