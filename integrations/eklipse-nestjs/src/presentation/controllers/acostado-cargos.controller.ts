import { Authorities, CommonGuards } from '@common/presentation/decorators';
import { SLN_AUTHORITIES } from '@authorities/facturacion';
import { Controller, Get, Query } from '@nestjs/common';
import { AcostadoCargosService } from '../../infrastructure/services/acostado-cargos.service';

@CommonGuards()
@Controller('v1/pfgp/acostado/cargos')
export class AcostadoCargosController {
  constructor(private readonly service: AcostadoCargosService) {}

  @Get()
  @Authorities([SLN_AUTHORITIES.INFORMES_GERENCIALES.ESTADISTICO_PFGP])
  consultar(
    @Query('inicio') inicio: string, @Query('final') final: string,
    @Query('centroId') centroId: string, @Query('idContrato') idContrato: string,
  ) {
    return this.service.consultar(inicio, final, centroId, idContrato);
  }
}
