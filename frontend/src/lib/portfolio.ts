import type { Contracts } from "../api/schema";
import { reported } from "./analytics";

function percentage(value: number | null, budget: number | null) {
  return value != null && budget != null && budget > 0 ? (value / budget) * 100 : null;
}

export function portfolio(contracts: Contracts["contratos"]) {
  const rows = contracts.map((contract) => {
    const billed = contract.totalFacturadoContrato;
    const contracted = contract.resumenFinanciero.presupuestoContractualReportado;
    // Solo los catálogos anteriores omiten los campos de diferencia.
    const difference = reported(
      contract.totalDiferencia,
      billed != null && contracted != null ? Math.abs(contracted - billed) : null,
    );
    return {
      contract,
      billed,
      contracted,
      difference,
      differencePct: contracted != null && contracted > 0
        ? reported(contract.porcentajeDiferencia, percentage(difference, contracted))
        : null,
      execution: percentage(billed, contracted),
      recovery: contract.totalRecuperado,
      iterations: contract.cantidadIteracciones ?? null,
    };
  });

  function sum(field: "billed" | "contracted" | "difference" | "recovery") {
    if (!rows.length) return null;
    let total = 0;
    for (const row of rows) {
      const value = row[field];
      if (value == null) return null;
      total += value;
    }
    return total;
  }

  const billed = sum("billed");
  const contracted = sum("contracted");
  const difference = sum("difference");
  const totals = {
    billed,
    contracted,
    difference,
    differencePct: percentage(difference, contracted),
    execution: percentage(billed, contracted),
    recovery: sum("recovery"),
    groups: contracts.reduce((sum, contract) => sum + contract.cantidadAgrupadores, 0),
  };
  let leader: typeof rows[number] | null = null;
  for (const row of rows) {
    if (row.execution != null && (leader?.execution == null || row.execution > leader.execution)) {
      leader = row;
    }
  }
  return { rows, totals, leader };
}

export type Portfolio = ReturnType<typeof portfolio>;
export type PortfolioRow = Portfolio["rows"][number];
