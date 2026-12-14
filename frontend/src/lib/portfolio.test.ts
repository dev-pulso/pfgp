import { describe, expect, it } from "vitest";
import { catalogFixture } from "../../e2e/fixture";
import { contractsSchema } from "../api/schema";
import { portfolio } from "./portfolio";

function sample() {
  const catalog = catalogFixture();
  const [first, second] = catalog.contratos;
  Object.assign(first, {
    totalFacturadoContrato: 85.5, cantidadAgrupadores: 3, totalRecuperado: 0,
    cantidadIteracciones: 12, totalDiferencia: 20.25, porcentajeDiferencia: 21,
  });
  Object.assign(second, {
    totalFacturadoContrato: 72.5, cantidadAgrupadores: 4, totalRecuperado: 1.25,
    cantidadIteracciones: 0, totalDiferencia: 40.125, porcentajeDiferencia: 80,
  });
  first.resumenFinanciero.presupuestoContractualReportado = 100;
  second.resumenFinanciero.presupuestoContractualReportado = 50;
  return contractsSchema.parse(catalog).contratos;
}

describe("Portafolio de contratos facturados", () => {
  it("usa presupuestos contractuales y diferencias de origen, pondera las tasas y conserva el orden", () => {
    const contracts = sample();
    const { rows, totals, leader } = portfolio(contracts);
    expect(rows[0].contract).toBe(contracts[0]);
    expect(rows[1].contract).toBe(contracts[1]);
    expect(rows[0]).toMatchObject({
      billed: 85.5, contracted: 100, iterations: 12, recovery: 0,
      difference: 20.25, differencePct: 21, execution: 85.5,
    });
    expect(rows[1]).toMatchObject({ iterations: 0, execution: 145, differencePct: 80 });
    expect(leader).toBe(rows[1]);
    expect(totals).toEqual({
      billed: 158, contracted: 150, groups: 7, recovery: 1.25,
      difference: 60.375, differencePct: 60.375 / 150 * 100, execution: 158 / 150 * 100,
    });
  });

  it("reconstruye brechas absolutas solo cuando el catálogo omite los campos nuevos", () => {
    const contracts = sample();
    for (const contract of contracts) {
      delete contract.cantidadIteracciones;
      delete contract.totalDiferencia;
      delete contract.porcentajeDiferencia;
    }
    const { rows, totals } = portfolio(contracts);
    expect(rows[0]).toMatchObject({ iterations: null, difference: 14.5 });
    expect(rows[1]).toMatchObject({ iterations: null, difference: 22.5, differencePct: 45 });
    expect(totals.difference).toBe(37);
    expect(totals.differencePct).toBeCloseTo(37 / 150 * 100);
  });

  it("respeta nulos explícitos sin ocultar el resto de métricas ni inventar ceros", () => {
    const contracts = sample();
    contracts[0].totalDiferencia = null;
    contracts[0].porcentajeDiferencia = null;
    contracts[0].totalRecuperado = null;
    contracts[0].cantidadIteracciones = null;
    const { rows, totals } = portfolio(contracts);
    expect(rows[0]).toMatchObject({ difference: null, differencePct: null, iterations: null });
    expect(totals).toMatchObject({
      billed: 158, contracted: 150, difference: null, differencePct: null, recovery: null,
    });
    contracts[0].totalDiferencia = 0;
    const result = portfolio(contracts);
    expect(result.rows[0].differencePct).toBeNull();
    expect(result.totals.difference).toBe(40.125);
    expect(result.totals.differencePct).toBeCloseTo(40.125 / 150 * 100);
  });

  it.each([null, 0, -10])("descarta las tasas sin presupuesto válido (%s) y mantiene el facturado", (budget) => {
    const contracts = sample();
    contracts[0].totalFacturadoContrato = 0;
    contracts[1].resumenFinanciero.presupuestoContractualReportado = budget;
    const { rows, totals, leader } = portfolio(contracts);
    expect(rows[0].execution).toBe(0);
    expect(rows[1]).toMatchObject({ execution: null, differencePct: null });
    expect(leader).toBe(rows[0]);
    expect(totals.billed).toBe(72.5);
    expect(totals.contracted).toBe(budget == null ? null : 100 + budget);
    const invalid = portfolio([contracts[1]]);
    expect(invalid.totals).toMatchObject({ execution: null, differencePct: null });
    expect(invalid.leader).toBeNull();
  });

  it("no compite con ejecuciones ausentes y conserva el primero en empates", () => {
    const contracts = sample();
    contracts[0].totalFacturadoContrato = null;
    const incomplete = portfolio(contracts);
    expect(incomplete.totals).toMatchObject({ billed: null, execution: null, contracted: 150 });
    expect(incomplete.leader?.contract).toBe(contracts[1]);
    contracts[0].totalFacturadoContrato = 145;
    expect(portfolio(contracts).leader?.contract).toBe(contracts[0]);
  });

  it("distingue un catálogo vacío de un portafolio con importes cero", () => {
    expect(portfolio([])).toEqual({
      rows: [], leader: null,
      totals: {
        billed: null, contracted: null, difference: null, differencePct: null,
        execution: null, recovery: null, groups: 0,
      },
    });
  });
});
