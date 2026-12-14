import { useMemo, useState } from "react";
import {
  ArrowDown, ArrowDownUp, ArrowUp, ArrowUpRight, ChartNoAxesColumn, ChevronLeft,
  ChevronRight, CircleDollarSign, Gauge, MoveHorizontal, Search, Users, Wallet,
} from "lucide-react";
import type { Dashboard, Group } from "../api/schema";
import { amount, count, percent } from "../lib/format";
import { groupPerformance, type PerformanceRow } from "../lib/groupPerformance";
import "./GroupPerformance.css";

const pageSize = 10;
const columns = [
  ["name", "Agrupador"],
  ["billed", "Facturado"],
  ["contracted", "Contratado"],
  ["events", "Eventos realizados / contratados"],
  ["eventDifference", "Dif. eventos"],
  ["billedCme", "CME facturado"],
  ["contractedCme", "CME contratado"],
  ["difference", "Dif. $"],
  ["differencePct", "Dif. %"],
  ["execution", "Ejecutado"],
] as const;
type SortKey = typeof columns[number][0];
type Sort = { key: SortKey; ascending: boolean };
type Props = {
  data: Dashboard;
  onSelect: (group: Group, trigger: HTMLButtonElement) => void;
};

const signed = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1, signDisplay: "exceptZero" });
const signedEvents = (n: number | null) => n == null ? "N/D" : signed.format(n).replace("-", "−");
const number = (n: number | null) => n == null ? "N/D" : count(n);
const money = (n: number | null) => n == null ? "N/D" : amount(n);
const rate = (n: number | null) => n == null ? "N/D" : percent(n);

function Execution({ value }: { value: number | null }) {
  if (value == null) return "N/D";
  return (
    <div className={value > 100 ? "group-progress excess" : "group-progress"}>
      {rate(value)}
      <div className="meter" aria-hidden="true">
        <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
    </div>
  );
}

function compare(a: PerformanceRow, b: PerformanceRow, sort: Sort) {
  const left = a[sort.key], right = b[sort.key];
  if (left == null) return right == null ? 0 : 1;
  if (right == null) return -1;
  const order = typeof left === "number" && typeof right === "number"
    ? left - right
    : String(left).localeCompare(String(right), "es", { numeric: true });
  return order * (sort.ascending ? 1 : -1);
}

export default function GroupPerformance({ data, onSelect }: Props) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort | null>(null);
  const [page, setPage] = useState(1);
  const { rows, totals } = useMemo(() => groupPerformance(data, search), [data, search]);
  const ordered = useMemo(
    () => sort ? [...rows].sort((a, b) => compare(a, b, sort)) : rows,
    [rows, sort],
  );
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages);
  const start = (current - 1) * pageSize;
  const cards = [
    { Icon: CircleDollarSign, label: "Facturado", value: money(totals.billed), note: "Total de agrupadores visibles" },
    { Icon: Wallet, label: "Contratado", value: money(totals.contracted), note: "Límite contractual distribuido" },
    { Icon: Users, label: "Eventos realizados", value: number(totals.events), note: `${number(totals.planned)} eventos contratados` },
    { Icon: ChartNoAxesColumn, label: "Diferencia eventos", value: signedEvents(totals.eventDifference), note: "Realizados menos contratados" },
    { Icon: Gauge, label: "Ejecutado", value: rate(totals.execution), note: "Avance de agrupadores" },
  ];

  function changeSort(key: SortKey) {
    setSort({ key, ascending: sort?.key === key ? !sort.ascending : key === "name" });
    setPage(1);
  }

  return (
    <section id="agrupadores" className="section-anchor group-performance" aria-labelledby="group-title">
      <div className="section-heading">
        <div>
          <h2 id="group-title" tabIndex={-1}>Desempeño por agrupador</h2>
          <p className="section-meta">El avance se calcula sobre los límites de los agrupadores. La ejecución contractual usa el presupuesto reportado.</p>
        </div>
        <label className="search-field">
          <Search size={16} />
          <input
            type="search"
            aria-label="Buscar agrupador"
            placeholder="Buscar agrupador…"
            value={search}
            onChange={(event) => { setSearch(event.target.value); setPage(1); }}
          />
        </label>
      </div>
      <div className="kpi-grid group-kpis">
        {cards.map(({ Icon, label, value, note }) => (
          <article key={label} className="card kpi">
            <div className="kpi-label"><Icon size={16} /><h3>{label}</h3></div>
            <strong className="kpi-value">{value}</strong>
            <span className="kpi-note">{note}</span>
          </article>
        ))}
      </div>
      <div className="card group-panel">
        <div className="group-toolbar">
          <strong role="status">{count(rows.length)} de {count(data.agrupadores.length)} agrupadores</strong>
          <span>Selecciona una fila para ver sus pacientes.</span>
          <span className="group-scroll-hint"><MoveHorizontal size={14} />Desplaza la tabla para ver más columnas.</span>
        </div>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Tabla de agrupadores, desplazable horizontalmente">
          <table className="group-table" aria-labelledby="group-title" aria-describedby="group-notes">
            <thead>
              <tr>
                {columns.map(([key, label]) => {
                  const active = sort?.key === key;
                  const Icon = !active ? ArrowDownUp : sort.ascending ? ArrowUp : ArrowDown;
                  return (
                    <th key={key} scope="col" aria-sort={active ? (sort.ascending ? "ascending" : "descending") : undefined}>
                      <button type="button" onClick={() => changeSort(key)}>
                        <span>{label}</span><Icon size={12} />
                      </button>
                    </th>
                  );
                })}
                <th scope="col">Acción</th>
              </tr>
            </thead>
            <tbody>
              {ordered.slice(start, start + pageSize).map((row) => (
                <tr key={row.key} onClick={(event) => {
                  const trigger = event.currentTarget.querySelector("button");
                  if (trigger) onSelect(row.group, trigger);
                }}>
                  <th scope="row" id={`group-${row.key}`}>
                    {row.name}
                    <span className="cell-secondary">
                      Peso {number(row.weight)} · {count(row.records)} {row.records === 1 ? "registro recibido" : "registros recibidos"}
                    </span>
                  </th>
                  <td className="money-cell">{money(row.billed)}</td>
                  <td>{money(row.contracted)}</td>
                  <td>
                    <strong>{number(row.events)}</strong><span className="muted"> / {number(row.planned)}</span>
                    {row.events != null && row.events !== row.records && (
                      <span className="cell-secondary">{number(row.events)} eventos reportados</span>
                    )}
                  </td>
                  <td>
                    {number(row.eventDifference)}
                    {row.events != null && row.planned != null && row.events < row.planned &&
                      row.eventDifference != null && row.eventDifference > 0 &&
                      <span className="cell-secondary">Absoluta</span>}
                  </td>
                  <td>{money(row.billedCme)}</td>
                  <td>{money(row.contractedCme)}</td>
                  <td>{money(row.difference)}</td>
                  <td>{rate(row.differencePct)}</td>
                  <td><Execution value={row.execution} /></td>
                  <td>
                    <button
                      type="button"
                      className="row-action"
                      aria-label={`Ver pacientes de ${row.name}`}
                      aria-describedby={`group-${row.key}`}
                    >
                      <ArrowUpRight size={17} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total agrupadores</th>
                <td>{money(totals.billed)}</td>
                <td>{money(totals.contracted)}</td>
                <td>{number(totals.events)} / {number(totals.planned)}</td>
                <td>{signedEvents(totals.eventDifference)}</td>
                <td>—</td>
                <td>—</td>
                <td>{money(totals.difference)}</td>
                <td>{rate(totals.differencePct)}</td>
                <td><Execution value={totals.execution} /></td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        {!rows.length && (
          <div className="inline-empty">
            <h3>{data.agrupadores.length ? "No hay agrupadores que coincidan" : "No hay agrupadores en este contrato"}</h3>
            {search && <button className="text-button" onClick={() => setSearch("")}>Limpiar búsqueda</button>}
          </div>
        )}
        <div className="table-footer">
          <span>{rows.length ? `${start + 1}–${Math.min(start + pageSize, rows.length)}` : "0"} de {count(rows.length)} agrupadores</span>
          <div className="pagination">
            <button className="icon-button" aria-label="Página anterior de agrupadores" disabled={current === 1} onClick={() => setPage(current - 1)}>
              <ChevronLeft size={16} />
            </button>
            <span>Página {current} de {pages}</span>
            <button className="icon-button" aria-label="Página siguiente de agrupadores" disabled={current === pages} onClick={() => setPage(current + 1)}>
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>
      <p className="footnote" id="group-notes">
        Cada fila conserva las diferencias y el CME reportados. El total de «Dif. eventos» se calcula con signo.
        {" "}«Dif. $» suma las diferencias reportadas y puede diferir del saldo neto. «Dif. %» compara esa suma con los límites.
      </p>
    </section>
  );
}
