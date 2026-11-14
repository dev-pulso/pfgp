import { Injectable, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { BaseSource } from '@common/infrastructure/services';
import { validCalendarDate } from '../../application/dto/crear-contrato-pfgp.dto';

export const MAX_ACOSTADO_CARGOS = 100000;

@Injectable()
export class AcostadoCargosService extends BaseSource {
  async consultar(inicio: string, final: string, centroId: string, idContrato: string) {
    if (centroId !== '99' || !/^[1-9]\d{0,9}$/.test(idContrato) || Number(idContrato) > 2147483647 ||
        !validCalendarDate(inicio) || !validCalendarDate(final) || inicio > final) {
      throw new UnprocessableEntityException({ code: 'INVALID_ACOSTADO_RANGE', message: 'Revise contrato, centro y fechas.' });
    }
    // EXISTS preserves one row per charge even if historical stays overlap.
    const cargos: Record<string, unknown>[] = await this.conn.query(`
      SELECT TOP (${MAX_ACOSTADO_CARGOS + 1})
        s.OID AS idCargo, i.OID AS ingresoId,
        CONVERT(varchar(23), o.SOSFECORD, 126) AS fechaOrden,
        CASE WHEN h.OID IS NULL THEN 'MEDICAMENTOS' ELSE COALESCE(g.SIPCODCUP, '') END AS codigo,
        COALESCE(s.SERDESSER, g.SIPNOMBRE, '') AS nombre,
        CASE WHEN h.OID IS NULL THEN 'INSUMO_MEDICAMENTO' ELSE 'SERVICIO' END AS tipo,
        CONVERT(varchar(48), CAST(s.SERCANTID AS decimal(18,4))) AS cantidad,
        CONVERT(varchar(48), CAST(s.SERVALPRO AS decimal(19,4))) AS valorUnitario,
        CONVERT(varchar(48), CAST(s.SERCANTID AS decimal(18,4)) * CAST(s.SERVALPRO AS decimal(19,4))) AS valorTotal
      FROM SLNSERPRO s
      JOIN SLNORDSER o ON o.OID = s.SLNORDSER1
      JOIN ADNINGRESO i ON i.OID = o.ADNINGRES1
      LEFT JOIN SLNSERHOJ h ON h.OID = s.OID
      LEFT JOIN GENSERIPS g ON g.OID = h.GENSERIPS1
      WHERE i.GENDETCON = @2 AND i.ADNCENATE IS NOT NULL
        AND o.SOSESTADO <> 2
        AND o.SOSFECORD >= CONVERT(datetime, @0, 23)
        AND CAST(o.SOSFECORD AS date) <= CONVERT(date, @1, 23)
        AND EXISTS (
          SELECT 1 FROM HPNESTANC e WHERE e.ADNINGRES = i.OID
            AND e.HESFECING <= o.SOSFECORD
            AND (e.HESFECSAL IS NULL OR e.HESFECSAL > o.SOSFECORD)
        )
      ORDER BY o.SOSFECORD, s.OID`, [inicio, final, Number(idContrato)]);
    if (cargos.length > MAX_ACOSTADO_CARGOS) {
      throw new UnprocessableEntityException({ code: 'ACOSTADO_RANGE_TOO_LARGE', message: 'El rango supera el límite de cargos. Reduzca el período.' });
    }
    if (cargos.some(c => c.fechaOrden == null || c.cantidad == null || c.valorUnitario == null || c.valorTotal == null)) {
      throw new ServiceUnavailableException({ code: 'ACOSTADO_INVALID_SOURCE', message: 'Hay cargos sin fecha o importe válido.' });
    }
    return {
      version: 'acostado-cargos-v1', inicio, final, centroId: 99, idContrato: Number(idContrato),
      baseFecha: 'fechaOrden', zonaHoraria: 'America/Bogota', cargos,
    };
  }
}
