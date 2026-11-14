from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, localcontext

from pydantic import ValidationError

from app.adapters.acostado_client import AcostadoError
from app.schemas.acostado import AcostadoOrigen, AcostadoResponse


BOGOTA = timezone(timedelta(hours=-5))


def build_acostado_report(raw, inicio, final, centro_id, id_contrato):
    try:
        source = AcostadoOrigen.model_validate(raw)
        if (source.inicio, source.final, source.centroId, source.idContrato) != (
            date.fromisoformat(inicio), date.fromisoformat(final), centro_id, id_contrato,
        ):
            raise ValueError('Wrong source context')
        aliases, identifiers, cargos, diario = {}, set(), [], defaultdict(lambda: [0, Decimal(0)])
        total, supplies, zero, negative = Decimal(0), Decimal(0), 0, 0
        # SQL uses decimal(38,8); preserve its precision until JSON serialization.
        with localcontext() as context:
            context.prec = 50
            for cargo in sorted(source.cargos, key=lambda c: (c.fechaOrden.isoformat(), c.idCargo)):
                stamp = cargo.fechaOrden
                day = (stamp.astimezone(BOGOTA) if stamp.tzinfo else stamp).date()
                if not source.inicio <= day <= source.final or cargo.idCargo in identifiers:
                    raise ValueError('Out-of-range or repeated charge')
                if abs(cargo.cantidad * cargo.valorUnitario - cargo.valorTotal) > Decimal('0.00000001'):
                    raise ValueError('Charge does not reconcile')
                identifiers.add(cargo.idCargo)
                if cargo.ingresoId not in aliases:
                    aliases[cargo.ingresoId] = f'Estancia {len(aliases) + 1:04d}'
                cargos.append({
                    'ordinal': len(cargos) + 1, 'episodio': aliases[cargo.ingresoId], 'fecha': day,
                    'codigo': cargo.codigo.strip(), 'nombre': cargo.nombre.strip(), 'tipo': cargo.tipo,
                    'cantidad': cargo.cantidad, 'valorUnitario': cargo.valorUnitario, 'valorTotal': cargo.valorTotal,
                })
                total += cargo.valorTotal
                if cargo.tipo == 'INSUMO_MEDICAMENTO':
                    supplies += cargo.valorTotal
                zero += cargo.valorTotal == 0
                negative += cargo.valorTotal < 0
                diario[day][0] += 1
                diario[day][1] += cargo.valorTotal
            return AcostadoResponse.model_validate({
                'inicio': inicio, 'final': final, 'centroId': centro_id, 'idContrato': id_contrato,
                'baseFecha': source.baseFecha, 'zonaHoraria': source.zonaHoraria,
                'consultaRecibidaEn': datetime.now(timezone.utc), 'totalCargos': len(cargos),
                'registrosIngreso': len(aliases), 'valorTotal': total, 'valorInsumosMedicamentos': supplies,
                'valorServicios': total - supplies, 'cargosEnCero': zero, 'cargosNegativos': negative,
                'diario': [{'fecha': d, 'cargos': n, 'valorTotal': v} for d, (n, v) in sorted(diario.items())],
                'cargos': cargos,
            })
    except (ValidationError, ValueError, TypeError, ArithmeticError):
        raise AcostadoError(502, 'ACOSTADO_INVALID_SOURCE', 'El origen no devolvió cargos válidos para el contrato y las fechas seleccionadas.') from None
