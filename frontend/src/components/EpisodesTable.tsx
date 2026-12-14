import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Search,
  ShieldCheck,
} from "lucide-react";
import { DashboardError, fetchGroupPatientNames } from "../api/dashboard";
import type { Dashboard, Episode, Group } from "../api/schema";
import { episodesForGroup, indexPatientNames, patientRows } from "../lib/patient";
import { amount, count } from "../lib/format";
import "./patients.css";

type Sort = "name" | "stay" | "billed" | "recovered" | "consumption";
const pageSize = 8;
const patientOrder = new Intl.Collator("es-CO", { sensitivity: "base", numeric: true });

export default function EpisodesTable({
  active,
  episodes,
  group,
  metadata,
  onRefresh,
  onSelect,
}: {
  active: boolean;
  episodes: Episode[];
  group: Group;
  metadata: Dashboard["metadata"];
  onRefresh: () => void;
  onSelect: (episode: Episode, patientName?: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<Sort>("billed");
  const [ascending, setAscending] = useState(false);
  const members = useMemo(() => episodesForGroup(episodes, group), [episodes, group]);
  const request = {
    inicio: metadata.fechaInicio,
    final: metadata.fechaFinal,
    centroId: metadata.centroId,
    idContrato: metadata.idContrato,
    corteId: metadata.corteId,
    revision: metadata.revision,
    ordinalAgrupador: group.ordinalAgrupador,
  };
  const names = useQuery({
    queryKey: ["pfgp-group-patients", request],
    enabled: active && members.length > 0 && group.ordinalAgrupador != null,
    queryFn: async ({ signal }) => {
      const { pacientes } = await fetchGroupPatientNames({
        ...request, ordinalAgrupador: group.ordinalAgrupador!,
      }, signal);
      const index = indexPatientNames(members, pacientes);
      if (!index) throw new DashboardError("invalid", "Los nombres no corresponden al agrupador seleccionado.");
      return index;
    },
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const stale = names.error instanceof DashboardError && names.error.kind === "stale";
  const rows = useMemo(
    () => patientRows(members, search, names.data).sort((a, b) => {
      const direction = ascending ? 1 : -1;
      if (sort === "name") {
        const cmp = patientOrder.compare(a.name ?? a.alias, b.name ?? b.alias);
        return (cmp || a.ordinal - b.ordinal) * direction;
      }
      const av = a[sort], bv = b[sort];
      if (av == null) return bv == null ? 0 : 1;
      if (bv == null) return -1;
      return (av - bv) * direction;
    }),
    [members, search, names.data, sort, ascending],
  );
  if (!active) return null;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const activePage = Math.min(page, pages);
  const offset = (activePage - 1) * pageSize;
  function changeSort(key: Sort) {
    setSort(key);
    setAscending(sort === key ? !ascending : key === "name");
    setPage(1);
  }
  const sortHeader = (key: Sort, text: string) => (
    <th
      scope="col"
      aria-sort={
        sort === key ? (ascending ? "ascending" : "descending") : undefined
      }
    >
      <button onClick={() => changeSort(key)}>
        {text}
        {sort !== key ? <ArrowDownUp size={13} aria-hidden /> :
          ascending ? <ArrowUp size={13} aria-hidden /> : <ArrowDown size={13} aria-hidden />}
      </button>
    </th>
  );
  return (
    <section id="pacientes" className="section-anchor" aria-labelledby="pacientes-title">
      <div className="section-heading">
        <div>
          <span className="eyebrow">{group.nombre.trim() || "Agrupador sin nombre"}</span>
          <h2 id="pacientes-title" tabIndex={-1}>Pacientes del agrupador</h2>
        </div>
        <span className="privacy-label">
          <ShieldCheck size={15} aria-hidden />
          Datos confidenciales
        </span>
      </div>
      {names.isError && (
        <div className="card patient-names-notice" role="alert">
          <span>{stale
            ? "El corte ya no está disponible. Actualízalo para consultar los pacientes."
            : "No pudimos cargar los nombres. Se muestran los alias del informe."}</span>
          {stale
            ? <button className="button secondary" onClick={onRefresh}>Actualizar corte</button>
            : <button className="button secondary" onClick={() => void names.refetch()}>Reintentar nombres</button>}
        </div>
      )}
      {names.isLoading && <div className="card inline-empty" role="status">Consultando pacientes…</div>}
      {!stale && !names.isLoading && (
        <div className="card episodes-card">
          <div className="table-toolbar">
            <label className="search-field">
              <Search size={17} aria-hidden />
              <input
                type="search"
                aria-label="Buscar por nombre o alias"
                placeholder="Buscar por nombre o alias…"
                autoComplete="off"
                spellCheck={false}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </label>
            <span className="section-meta" aria-live="polite">
              {count(rows.length)} {rows.length === 1 ? "registro" : "registros"}
            </span>
          </div>
          <div
            className="table-scroll"
            tabIndex={0}
            role="region"
            aria-label="Pacientes del agrupador, tabla desplazable"
          >
            <table className="episode-table">
              <caption className="sr-only">
                Registros de atención de {group.nombre}. Selecciona un paciente para consultar su consumo.
              </caption>
              <thead>
                <tr>
                  {sortHeader("name", "Paciente")}
                  {sortHeader("stay", "Estancia")}
                  {sortHeader("billed", "Facturado")}
                  {sortHeader("recovered", "Recuperación reportada")}
                  {sortHeader("consumption", "Consumo bruto de servicios")}
                  <th scope="col">Acción</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(offset, offset + pageSize).map(({ episode, name, alias, duplicateName, stay, billed, recovered, consumption }) => {
                  const label = name ?? alias;
                  const attention = duplicateName ? `Atención ${String(episode.consecutivoIngreso).padStart(4, "0")}` : "";
                  const accessibleLabel = attention ? `${label} · ${attention}` : label;
                  return (
                    <tr
                      key={episode.consecutivoIngreso}
                      onClick={(event) => {
                        const opener = (event.target as Element).closest("button") ?? event.currentTarget.querySelector("button");
                        opener?.focus({ preventScroll: true });
                        onSelect(episode, name);
                      }}
                    >
                      <td>
                        <button
                          className="text-button episode-open"
                          aria-haspopup="dialog"
                          aria-label={`Abrir servicios de ${accessibleLabel}`}
                        >
                          {label}
                          {attention && <span className="cell-secondary">{attention}</span>}
                        </button>
                      </td>
                      <td>{stay == null ? "N/D" : `${count(stay)} ${stay === 1 ? "día" : "días"}`}</td>
                      <td className="money-cell">{amount(billed)}</td>
                      <td className="money-cell">{amount(recovered)}</td>
                      <td className="money-cell">{amount(consumption)}</td>
                      <td>
                        <button
                          className="row-action"
                          aria-label={`Ver detalle de ${accessibleLabel}`}
                          aria-haspopup="dialog"
                        >
                          <ArrowUpRight size={18} aria-hidden />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && (
            <div className="inline-empty" role="status">
              <Search size={24} aria-hidden />
              <h3>{search.trim() ? "No hay registros de atención que coincidan" : "Este agrupador no tiene registros de atención"}</h3>
              {search.trim() && <p>Prueba con otro nombre o alias.</p>}
            </div>
          )}
          {rows.length > 0 && <div className="table-footer">
            <span>
              {offset + 1}–{Math.min(offset + pageSize, rows.length)} de {count(rows.length)}
            </span>
            <div className="pagination">
              <button
                className="icon-button"
                aria-label="Página anterior de pacientes"
                disabled={activePage <= 1}
                onClick={() => setPage(activePage - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <span>
                Página {activePage} de {pages}
              </span>
              <button
                className="icon-button"
                aria-label="Página siguiente de pacientes"
                disabled={activePage >= pages}
                onClick={() => setPage(activePage + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>}
        </div>
      )}
      {!stale && <p className="footnote">
        Cada fila corresponde a una atención. Un paciente puede aparecer varias veces.
        Si falta el nombre, se muestra un alias temporal. El consumo bruto suma los cargos
        de servicios y la recuperación reportada no acredita un recaudo efectivo.
      </p>}
    </section>
  );
}
