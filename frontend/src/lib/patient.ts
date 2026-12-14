import type { Episode, Group, PatientDrillDown } from "../api/schema";
import { groupKey, normalized, reported } from "./analytics";
import { recordLabel } from "./format";

export function patientRecord(episode: Episode) {
  return {
    episode,
    alias: recordLabel(episode.consecutivoIngreso),
    ordinal: episode.consecutivoIngreso,
    stay: reported(episode.diasEstanciaReportados, episode.diasEstancia),
    billed: reported(episode.facturadoReportado, episode.totalFacturadoCabecera),
    recovered: episode.totalRecuperado,
    consumption: reported(episode.consumoBrutoServicios, episode.sumaServiciosDetalle),
  };
}

export function episodesForGroup(episodes: Episode[], group: Group) {
  const key = groupKey(group);
  return episodes.filter((episode) => groupKey(episode) === key);
}

export function indexPatientNames(
  episodes: Episode[],
  patients: { consecutivoIngreso: number; nombrePaciente: string | null }[],
) {
  const names = new Map(patients.map(({ consecutivoIngreso, nombrePaciente }) =>
    [consecutivoIngreso, nombrePaciente?.trim().replace(/\s+/g, " ") || null] as const,
  ));
  // Los ordinales son globales al contrato. Nunca emparejar por posición en la tabla.
  if (names.size !== patients.length || names.size !== episodes.length ||
      episodes.some((episode) => !names.has(episode.consecutivoIngreso))) return null;
  return names;
}

export function patientRows(episodes: Episode[], search: string, names?: ReadonlyMap<number, string | null>) {
  const term = normalized(search);
  const frequency = new Map<string, number>();
  const rows = episodes.map((episode) => {
    const name = names?.get(episode.consecutivoIngreso) || undefined;
    const key = name ? normalized(name) : "";
    if (key) frequency.set(key, (frequency.get(key) ?? 0) + 1);
    return { ...patientRecord(episode), name, key };
  });
  return rows
    .filter(({ key, alias, episode }) => !term || key.includes(term) ||
      normalized(alias).includes(term) || normalized(episode.paciente).includes(term))
    .map(({ key, ...row }) => ({ ...row, duplicateName: (frequency.get(key) ?? 0) > 1 }));
}

type Service = PatientDrillDown["servicios"][number];
type ServiceGroup = {
  key: string;
  id: string;
  name: string;
  lines: number;
  units: number | null;
  total: number | null;
};

function add(sum: number | null, value: number | null) {
  return sum === null || value === null ? null : sum + value;
}

export function serviceSummary(services: Service[], episode: Episode) {
  const groups = new Map<string, ServiceGroup>();
  let total: number | null = patientRecord(episode).consumption === null ? null : 0;
  let units: number | null = 0;
  const lines = services.map((service, index) => {
    const id = String(service.idAgrupador ?? "").trim();
    const name = service.nombreAgrupador?.trim().replace(/\s+/g, " ") ?? "";
    const key = id ? `id:${id}` : name ? `name:${normalized(name)}` : "unknown";
    const group = groups.get(key) ?? { key, id, name, lines: 0, units: 0, total: 0 };
    const quantity = reported(service.cantidadReportada, service.cantidad);
    const price = reported(service.valorProductoReportado, service.valorProducto);
    const value = reported(service.valorTotalReportado, service.valorTotal);
    group.name ||= name;
    group.lines++;
    group.units = add(group.units, quantity);
    group.total = add(group.total, value);
    groups.set(key, group);
    units = add(units, quantity);
    total = add(total, value);
    // Un mismo ID de servicio puede aparecer en varias líneas del corte.
    return { service, ordinal: index + 1, group, quantity, price, value };
  });
  const top = lines.filter((line) => line.value !== null)
    .sort((a, b) => b.value! - a.value!).slice(0, 5);
  const grouped = Array.from(groups.values(), (group) => ({
    ...group,
    share: total !== null && total > 0 && group.total !== null
      ? group.total / total * 100 : null,
  })).sort((a, b) => (b.total ?? -Infinity) - (a.total ?? -Infinity));
  return { lines, top, grouped, total, units };
}

export type ServiceSummary = ReturnType<typeof serviceSummary>;
export type ServiceFilter = "TODOS" | "CUPS" | "MEDS";

export function filterServices(lines: ServiceSummary["lines"], filter: ServiceFilter, search: string) {
  const term = normalized(search);
  const matches = lines.filter(({ service, group }) => {
    if (filter === "CUPS" && service.tipo !== "PROCEDIMIENTO/CUPS") return false;
    if (filter === "MEDS" && service.tipo !== "INSUMO/MEDICAMENTO") return false;
    return !term || normalized(`${service.nombre} ${service.codigo} ${service.id} ${group.name}`).includes(term);
  });
  return {
    matches,
    total: matches.reduce<number | null>((sum, line) => add(sum, line.value), 0),
  };
}
