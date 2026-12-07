import type { Dashboard, TemporalBasis } from "../api/schema";
import { groupKey } from "./analytics";

export function csv(rows: (string | number | null)[][]) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((value) => {
            let text = value == null ? "" : String(value);
            if (
              typeof value === "string" &&
              /^[\s\u0000-\u001f]*[=+@-]/.test(text)
            )
              text = `'${text}`;
            return `"${text.replace(/"/g, '""')}"`;
          })
          .join(";"),
      )
      .join("\r\n")
  );
}
export function downloadCsv(
  rows: (string | number | null)[][],
  filename: string,
) {
  const url = URL.createObjectURL(
    new Blob([csv(rows)], { type: "text/csv;charset=utf-8;" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function summaryRows(data: Dashboard, basis: TemporalBasis) {
  const reference = data.referenciasTemporales[basis];
  const levels = data.conciliacionNiveles;
  const reconciledGroups = new Map(levels.agrupadores.map((g) => [groupKey(g), g]));
  const groups = data.agrupadores.length ? data.agrupadores : [null];
  return [
      [
        "Centro",
        "Inicio del período solicitado",
        "Fin del período solicitado",
        "Código contrato",
        "Agrupador",
        "Límite COP",
        "Facturado COP",
        "Ejecución %",
        "Presupuesto contractual reportado COP",
        "Referencia temporal",
        "Días de referencia",
        "Facturación normalizada del contrato COP",
        "Ejecución contractual %",
        "Acostado COP",
        "Saldo presupuestal calculado COP",
        "Efecto volumen COP",
        "Efecto valor COP",
        "Diferencia presupuesto implícito COP",
        "Mediana facturación COP",
        "P90 facturación COP",
        "Observaciones",
        "Registros de atención conciliados %",
        "Diferencia absoluta sin explicar COP",
        "Concentración top 10 %",
        "Concentración decil superior %",
        "Facturado y acostado combinados COP",
        "Disponibilidad reportada COP",
        "Registros de atención reportados",
        "Registros de atención en el detalle",
        "Diferencia conteo",
        "Recepción de respuesta UTC",
        "Revisión del informe",
        "Registros de ingreso en acostado",
        "Registros de atención analizados",
        "Servicios analizados",
        "Cabecera contractual COP",
        "Suma cabeceras agrupadores COP",
        "Diferencia agrupadores menos contrato COP",
        "Estado contrato frente a agrupadores",
        "Suma cabeceras registros de atención COP",
        "Diferencia registros de atención menos contrato COP",
        "Estado contrato frente a registros de atención",
        "Suma registros de atención del agrupador COP",
        "Diferencia registros de atención menos agrupador COP",
        "Estado agrupador frente a registros de atención",
        "Agrupadores conciliados",
        "Agrupadores con diferencia",
        "Agrupadores no evaluables",
        "Suma absoluta diferencias de agrupadores COP",
      ],
    ...groups.map((g) => {
      const balance = g ? reconciledGroups.get(groupKey(g)) : undefined;
      return [
        data.metadata.centroId,
        data.metadata.fechaInicio,
        data.metadata.fechaFinal,
        data.metadata.codigoContrato,
        g?.nombre ?? "Sin agrupadores disponibles",
        g?.limitePresupuestal ?? null,
        balance?.cabecera ?? null,
        g && (g.limitePresupuestal ?? 0) > 0 && balance?.cabecera != null ? g.porcentajeEjecutado : null,
        data.resumenFinanciero.presupuestoContractualReportado,
        basis === "dias30" ? "30 días" : "Mes calendario",
        reference?.diasReferencia ?? null,
        reference?.facturacionNormalizada ?? null,
        data.resumenFinanciero.ejecucionContractualPct,
        data.exposicion.totalAcostado,
        data.exposicion.disponibilidadCalculada,
        g?.efectoVolumen ?? null,
        g?.efectoValor ?? null,
        g?.diferenciaPresupuestoImplicito ?? null,
        g?.medianaFacturacion ?? null,
        g?.p90Facturacion ?? null,
        g?.cantidadObservaciones ?? null,
        data.conciliacion.porcentajeConciliadoPct,
        data.conciliacion.montoAbsolutoSinExplicar,
        data.concentracion.top10Pct,
        data.concentracion.topDecilPct,
        data.exposicion.totalCombinado,
        data.exposicion.disponibilidadReportada,
        g?.iteracionesReportadasAPI ?? null,
        g?.iteracionesRealesJSON ?? null,
        g?.discrepanciaConteoEventos ?? null,
        data.metadata.consultaRecibidaEn,
        data.metadata.revision,
        data.exposicion.registrosAcostado,
        data.kpisGlobales.totalEpisodiosAtendidos,
        data.auditoriaCalidadDatos.totalServiciosAnalizados,
        levels.contratoAgrupadores.cabecera,
        levels.contratoAgrupadores.sumaComponentes,
        levels.contratoAgrupadores.diferencia,
        levels.contratoAgrupadores.estado,
        levels.contratoEpisodios.sumaComponentes,
        levels.contratoEpisodios.diferencia,
        levels.contratoEpisodios.estado,
        balance?.sumaComponentes ?? null,
        balance?.diferencia ?? null,
        balance?.estado ?? "no_evaluable",
        levels.agrupadoresConciliados,
        levels.agrupadoresConDiferencia,
        levels.agrupadoresNoEvaluables,
        levels.montoAbsolutoDiferenciasAgrupadores,
      ];
    }),
  ];
}

export function exportSummary(data: Dashboard, basis: TemporalBasis = "dias30") {
  downloadCsv(
    summaryRows(data, basis),
    `pfgp-resumen-${data.metadata.fechaInicio}-${data.metadata.fechaFinal}.csv`,
  );
}
