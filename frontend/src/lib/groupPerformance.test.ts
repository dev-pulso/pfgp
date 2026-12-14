import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { fixture } from "../../e2e/fixture";
import { dashboardSchema } from "../api/schema";
import GroupPerformance from "../components/GroupPerformance";
import { groupPerformance } from "./groupPerformance";

function sample(size = 2) {
  const report = fixture();
  const group = report.agrupadores[0];
  const level = report.conciliacionNiveles.agrupadores[0];
  report.agrupadores = Array.from({ length: size }, (_, i) => ({
    ...group, idAgrupador: null, ordinalAgrupador: i + 1, nombre: "Cirugía",
    peso: 1, totalFacturado: 0, limitePresupuestal: 10.125,
    iteracionesReportadasAPI: 2, eventosContratados: 2.25, diferenciaEventos: 0.25,
    cmeFacturado: 2, cmeRealPromedio: 99, cmeContratado: 3,
    totalDiferencia: 0.33, porcentajeDiferencia: 17.75,
  }));
  report.conciliacionNiveles.agrupadores = report.agrupadores.map((item, i) => ({
    ...level, idAgrupador: null, ordinalAgrupador: item.ordinalAgrupador,
    nombre: item.nombre, cabecera: (i + 1) * 3,
  })).reverse();
  report.episodios = report.episodios.slice(0, 3).map((episode, i) => ({
    ...episode, idAgrupador: null, ordinalAgrupador: i === 0 ? 1 : 2, agrupador: "Cirugía",
  }));
  return report;
}

describe("Desempeño por agrupador", () => {
  it("une cabeceras desordenadas y registros por ordinal incluso si se repiten los nombres sin ID", () => {
    const report = dashboardSchema.parse(sample());
    const { rows } = groupPerformance(report);
    expect(rows[0]).toMatchObject({
      key: "fila-1", billed: 3, records: 1, events: 2, weight: 1,
      eventDifference: 0.25, billedCme: 2, contractedCme: 3, differencePct: 17.75,
    });
    expect(rows[1]).toMatchObject({ key: "fila-2", billed: 6, records: 2 });
    expect(rows[0].group).toBe(report.agrupadores[0]);
    expect(rows[0].group.cmeRealPromedio).toBe(99);
  });

  it("calcula el conjunto filtrado antes de paginar, independientemente de la base contractual", () => {
    const report = sample(12);
    report.agrupadores[11].nombre = "Laboratorio";
    report.resumenFinanciero.presupuestoContractualReportado = 1000;
    const { rows, totals } = groupPerformance(report, " CIRUGIA ");
    expect(rows).toHaveLength(11);
    expect(totals).toMatchObject({
      billed: 198, contracted: 111.375, events: 22, planned: 24.75, eventDifference: -2.75,
    });
    expect(totals.difference).toBeCloseTo(3.63, 10);
    expect(totals.differencePct).toBeCloseTo(3.63 / 111.375 * 100, 10);
    expect(totals.execution).toBeCloseTo(198 / 111.375 * 100, 10);
    expect(groupPerformance(report).totals.billed).toBe(234);
    expect(report.agrupadores).toHaveLength(12);
  });

  it("conserva la facturación de límites en cero y omite tasas sin denominador positivo", () => {
    const report = sample();
    const first = report.agrupadores[0];
    first.limitePresupuestalReportado = 0;
    first.eventosContratadosReportados = 0;
    first.pesoReportado = 0;
    first.cmeFacturado = 0;
    const { rows, totals } = groupPerformance(report);
    expect(rows[0]).toMatchObject({
      billed: 3, contracted: 0, weight: 0, planned: 0, billedCme: 0,
      execution: null, differencePct: null,
    });
    expect(totals).toMatchObject({ billed: 9, contracted: 10.125, eventDifference: 1.75 });
    expect(totals.execution).toBeCloseTo(9 / 10.125 * 100, 10);
    for (const limit of [0, -1]) {
      report.agrupadores[1].limitePresupuestal = limit;
      expect(groupPerformance(report).totals).toMatchObject({
        billed: 9, execution: null, differencePct: null,
      });
    }
  });

  it("un dato faltante solo invalida las métricas que lo necesitan, aunque el heredado diga cero", () => {
    const report = sample();
    report.conciliacionNiveles.agrupadores[1].cabecera = null;
    const first = report.agrupadores[0];
    first.iteracionesReportadasOrigen = null;
    first.cmeFacturado = null;
    const { rows, totals } = groupPerformance(report);
    expect(rows[0]).toMatchObject({ billed: null, events: null, billedCme: null });
    expect(totals).toMatchObject({
      billed: null, contracted: 20.25, execution: null,
      events: null, planned: 4.5, eventDifference: null, difference: 0.66,
    });
    first.pesoReportado = null;
    first.limitePresupuestalReportado = null;
    first.eventosContratadosReportados = null;
    first.totalDiferencia = null;
    first.iteracionesReportadasOrigen = 0;
    report.conciliacionNiveles.agrupadores[1].cabecera = 0;
    const incomplete = groupPerformance(dashboardSchema.parse(report));
    expect(incomplete.rows[0]).toMatchObject({ weight: null, billed: 0, events: 0 });
    expect(incomplete.totals).toMatchObject({
      billed: 6, contracted: null, execution: null, difference: null, differencePct: null,
      events: 2, planned: null, eventDifference: null,
    });
  });

  it("evita atribuir un cero a una cabecera faltante o a una búsqueda vacía de resultados", () => {
    const report = sample();
    report.conciliacionNiveles.agrupadores = [];
    expect(groupPerformance(report).totals.billed).toBeNull();
    const { rows, totals } = groupPerformance(report, "sin coincidencias");
    expect(rows).toEqual([]);
    expect(Object.values(totals).every((value) => value === null)).toBe(true);
  });

  it("presenta los totales de todas las páginas con signo y porcentajes completos sin sumar CME", () => {
    const html = renderToStaticMarkup(createElement(GroupPerformance, { data: sample(11), onSelect() {} }));
    expect(html.match(/Ver pacientes de Cirugía/g)).toHaveLength(10);
    expect(html).toContain("24,8 eventos contratados");
    expect(html).toContain("Absoluta");
    expect(html.match(/−2,8/g)).toHaveLength(2);
    const footer = html.split("<tfoot>")[1].split("</tfoot>")[0];
    expect(footer).toContain("Total agrupadores");
    expect(footer).toContain("$ 198");
    expect(footer).toContain("<td>—</td><td>—</td>");
    expect(footer).toContain("177,8 %");
    expect(footer).toContain("width:100%");
  });
});
