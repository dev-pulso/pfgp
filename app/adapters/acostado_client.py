"""Read the dated charge endpoint; never substitute today's bed census."""
import ssl

import httpx
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.config import settings


class AcostadoSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file='.env', extra='ignore')
    EKLIPSE_ACOSTADO_CARGOS_URL: str = ''


class AcostadoError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def unavailable():
    return AcostadoError(503, 'ACOSTADO_UNAVAILABLE', 'El origen aún no tiene habilitada la consulta de cargos de acostado por fecha.')


class AcostadoClient:
    def __init__(self, base_url=None):
        self.base_url = base_url if base_url is not None else AcostadoSettings().EKLIPSE_ACOSTADO_CARGOS_URL

    async def fetch_cargos(self, inicio, final, centro_id, id_contrato):
        base = self.base_url.strip()
        try:
            url = httpx.URL(base)
            if not base or url.scheme not in ('https', 'http') or not url.host or url.userinfo or url.query or url.fragment:
                raise ValueError('Invalid endpoint')
        except (ValueError, httpx.InvalidURL):
            raise unavailable() from None
        token = settings.EKLIPSE_TOKEN.get_secret_value().strip() if settings.EKLIPSE_TOKEN else ''
        if not token:
            raise AcostadoError(503, 'SOURCE_AUTH_REQUIRED', 'Eklipse requiere una credencial válida configurada en el backend.')
        try:
            verify = ssl.create_default_context() if settings.HTTP_VERIFY_SSL else False
            async with httpx.AsyncClient(verify=verify, timeout=settings.HTTP_TIMEOUT_SECONDS, follow_redirects=False,
                                         headers={'Authorization': f'Bearer {token}', 'Accept': 'application/json'}) as client:
                response = await client.get(base, params={
                    'inicio': inicio, 'final': final, 'centroId': centro_id, 'idContrato': id_contrato,
                })
            if response.status_code in (404, 405, 501):
                raise unavailable()
            if response.status_code in (401, 403):
                raise AcostadoError(503, 'SOURCE_AUTH_REQUIRED', 'La credencial del backend no permite consultar estos cargos.')
            if response.status_code == 422:
                try:
                    if response.json().get('code') == 'ACOSTADO_RANGE_TOO_LARGE':
                        raise AcostadoError(422, 'ACOSTADO_RANGE_TOO_LARGE', 'El rango supera el límite de cargos. Selecciona un período más corto.')
                except (ValueError, AttributeError):
                    pass
            response.raise_for_status()
            return response.json()
        except AcostadoError:
            raise
        except (httpx.HTTPError, ValueError):
            raise AcostadoError(502, 'ACOSTADO_SOURCE_ERROR', 'No se pudieron consultar los cargos de acostado. Vuelve a intentar.') from None
