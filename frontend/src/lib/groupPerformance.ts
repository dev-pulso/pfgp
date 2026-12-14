import type { Dashboard } from "../api/schema";
import { groupKey, normalized, reported } from "./analytics";

type Metric = number | null;

function percentage(value: Metric, limit: Metric): Metric {
  return value != null && limit != null && limit > 0 ? (value / limit) * 100 : null;
}

export function groupPerformance(data: Dashboard, search = "") {
  const query = normalized(search);
  const headers = new Map(
    data.conciliacionNiveles.agrupadores.map((item) => [groupKey(item), item.cabecera]),
  );
  const counts = new Map<string, number>();
  for (const episode of data.episodios) {
    const key = groupKey(episode);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const rows = data.agrupadores
    .filter((group) => normalized(group.nombre).includes(query))
    .map((group) => {
      const key = groupKey(group);
      const billed = headers.get(key) ?? null;
      const contracted = reported(group.limitePresupuestalReportado, group.limitePresupuestal);
      const events = reported(group.iteracionesReportadasOrigen, group.iteracionesReportadasAPI);
      const planned = reported(group.eventosContratadosReportados, group.eventosContratados);
      return {
        key,
        group,
        name: group.nombre.trim() || "Agrupador sin nombre",
        weight: reported(group.pesoReportado, group.peso),
        records: counts.get(key) ?? 0,
        billed,
        contracted,
        events,
        planned,
        eventDifference: group.diferenciaEventos ?? null,
        billedCme: group.cmeFacturado ?? null,
        contractedCme: group.cmeContratado,
        difference: group.totalDiferencia ?? null,
        differencePct: contracted != null && contracted > 0 ? group.porcentajeDiferencia ?? null : null,
        execution: percentage(billed, contracted),
      };
    });

  function sum(field: "billed" | "contracted" | "events" | "planned" | "difference") {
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
  const events = sum("events");
  const planned = sum("planned");
  const difference = sum("difference");
  const totals = {
    billed,
    contracted,
    events,
    planned,
    eventDifference: events != null && planned != null ? events - planned : null,
    difference,
    differencePct: percentage(difference, contracted),
    execution: percentage(billed, contracted),
  };
  return { rows, totals };
}

export type PerformanceRow = ReturnType<typeof groupPerformance>["rows"][number];
