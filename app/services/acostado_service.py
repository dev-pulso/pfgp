from datetime import datetime, timezone
from decimal import localcontext

from pydantic import ValidationError

from app.schemas.acostado import AcostadoResponse, ContratoAcostadoOrigen
from app.services.financial_calculations import complete_sum


class AcostadoError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def build_acostado_report(raw, inicio, final, centro_id, id_contrato):
    try:
        if not isinstance(raw, dict):
            raise ValueError('Invalid source response')
        blocks = raw.get('acostado')
        if blocks is None:
            raise AcostadoError(404, 'ACOSTADO_NOT_AVAILABLE', 'El origen no devolvió información de acostado para esta consulta.')
        if not isinstance(blocks, list):
            raise ValueError('Invalid acostado block')
        identifiers = set()
        selected = None
        for block in blocks:
            identifier = block.get('idContrato') if isinstance(block, dict) else None
            if isinstance(identifier, bool) or not str(identifier).isdigit() or int(identifier) < 1:
                raise ValueError('Invalid contract identifier')
            identifier = int(identifier)
            if identifier in identifiers:
                raise AcostadoError(409, 'DUPLICATE_CONTRACTS', 'El origen devolvió contratos de acostado repetidos.')
            identifiers.add(identifier)
            if identifier == id_contrato:
                selected = block
        if selected is None:
            raise AcostadoError(404, 'ACOSTADO_NOT_AVAILABLE', 'El origen no devolvió acostado para el contrato seleccionado.')
        source = ContratoAcostadoOrigen.model_validate(selected)
        cargos, ingresos, supplies, others = [], [], [], []
        missing_detail, zero, negative, missing_amount = 0, 0, 0, 0
        with localcontext() as context:
            context.prec = 50
            for ordinal, record in enumerate(source.iteracciones, 1):
                episode = f'Estancia {ordinal:04d}'
                groups, values = {}, []
                if record.servicios is None:
                    missing_detail += 1
                for service in record.servicios or []:
                    code = (service.codigo or '').strip()
                    is_supply = code == 'MEDICAMENTOS'
                    value = service.valorTotal
                    (supplies if is_supply else others).append(value)
                    zero += value == 0
                    negative += value is not None and value < 0
                    missing_amount += value is None
                    values.append(value)
                    group_name = (service.nombreAgrupador or '').strip() or None
                    group_key = (service.idAgrupador, group_name)
                    groups.setdefault(group_key, []).append(value)
                    # Service IDs can repeat legitimately; retain every source row.
                    cargos.append({
                        'ordinal': len(cargos) + 1, 'ingresoOrdinal': ordinal, 'episodio': episode,
                        'fecha': None, 'diasEstancia': record.diasEstancia,
                        'codigo': code, 'nombre': (service.nombre or '').strip(),
                        'tipo': 'INSUMO_MEDICAMENTO' if is_supply else 'SERVICIO',
                        'cantidad': service.cantidad, 'valorUnitario': service.valorProducto, 'valorTotal': value,
                        'idAgrupador': service.idAgrupador, 'nombreAgrupador': group_name,
                    })
                record_detail = complete_sum(values) if record.servicios is not None else None
                ingresos.append({
                    'consecutivoIngreso': record.consecutivoIngreso,
                    'nombrePaciente': (record.nombreCompletoPaciente or '').strip() or None,
                    'ordinal': ordinal, 'episodio': episode, 'diasEstancia': record.diasEstancia,
                    'valorReportado': record.totalFacturado, 'sumaServicios': record_detail,
                    'diferenciaCabecera': record_detail - record.totalFacturado if record_detail is not None and record.totalFacturado is not None else None,
                    'totalCargos': len(values), 'detalleDisponible': record.servicios is not None,
                    'agrupadores': [
                        {'idAgrupador': identifier, 'nombre': name, 'totalCargos': len(amounts), 'valorTotal': complete_sum(amounts)}
                        for (identifier, name), amounts in groups.items()
                    ],
                })
            detail = complete_sum(supplies + others) if not missing_detail else None
            difference = detail - source.totalFacturado if detail is not None and source.totalFacturado is not None else None
            return AcostadoResponse.model_validate({
                'inicio': inicio, 'final': final, 'centroId': centro_id, 'idContrato': id_contrato,
                'consultaRecibidaEn': datetime.now(timezone.utc), 'totalCargos': len(cargos),
                'registrosIngreso': len(source.iteracciones), 'registrosSinDetalle': missing_detail,
                'valorTotal': source.totalFacturado, 'sumaServicios': detail, 'diferenciaCabecera': difference,
                'valorInsumosMedicamentos': complete_sum(supplies) if not missing_detail else None,
                'valorServicios': complete_sum(others) if not missing_detail else None,
                'cargosEnCero': zero, 'cargosNegativos': negative, 'cargosSinImporte': missing_amount,
                'cargos': cargos, 'ingresos': ingresos,
            })
    except (ValidationError, ValueError, TypeError, ArithmeticError):
        raise AcostadoError(502, 'ACOSTADO_INVALID_SOURCE', 'El bloque de acostado recibido no tiene un formato válido.') from None
