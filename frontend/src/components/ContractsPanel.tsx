import { lazy, memo, Suspense, useMemo, useState } from "react";
import {
  Activity, ArrowUpRight, ChartColumn, ChevronLeft, ChevronRight, CircleDollarSign,
  FileChartColumn, FileSearch, Search, ShieldCheck, Sparkle, WalletCards,
} from "lucide-react";
import type { Contracts } from "../api/schema";
import { normalized } from "../lib/analytics";
import { amount, count, percent } from "../lib/format";
import { portfolio, type Portfolio, type PortfolioRow } from "../lib/portfolio";
import ChartBoundary from "./ChartBoundary";
import "./ContractsPanel.css";

const PortfolioChart = lazy(() => import("./PortfolioChart"));
const pageSize = 8;
const money = (value: number | null) => value == null ? "N/D" : amount(value);
const rate = (value: number | null) => value == null ? "N/D" : percent(value);

const PortfolioOverview = memo(function PortfolioOverview({ report, dark }: { report: Portfolio; dark: boolean }) {
  const { totals, rows, leader } = report;
  const cards = [
    { Icon: CircleDollarSign, label: "Total facturado", value: money(totals.billed), note: "Suma de contratos cargados" },
    { Icon: WalletCards, label: "Total contratado", value: money(totals.contracted), note: "Presupuesto contractual reportado" },
    { Icon: ChartColumn, label: "Diferencia en $", value: money(totals.difference), note: "Brecha facturado vs. contratado" },
    { Icon: Activity, label: "Diferencia en %", value: rate(totals.differencePct), note: "Variación ponderada del portafolio" },
    { Icon: ShieldCheck, label: "Ejecutado", value: rate(totals.execution), note: "Avance financiero agregado" },
  ];
  return (
    <>
      <div className="portfolio-kpis">
        {cards.map(({ Icon, label, value, note }) => (
          <article className="card" key={label}>
            <h2><span className="portfolio-icon"><Icon size={16} /></span>{label}</h2>
            <strong>{value}</strong>
            <p>{note}</p>
          </article>
        ))}
      </div>
      <div className="portfolio-overview">
        <section className="card portfolio-comparison" aria-labelledby="comparison-title">
          <div className="portfolio-panel-heading">
            <span className="portfolio-icon"><ChartColumn size={16} /></span>
            <div>
              <h2 id="comparison-title">Facturado frente a contratado</h2>
              <p>Comparativo por contrato</p>
            </div>
          </div>
          <ChartBoundary>
            <Suspense fallback={<div className="skeleton portfolio-chart-loading" role="status" aria-label="Cargando comparativo" />}>
              <PortfolioChart rows={rows} dark={dark} />
            </Suspense>
          </ChartBoundary>
        </section>
        <section className="card portfolio-insight" aria-labelledby="insight-title">
          <h2 className="eyebrow" id="insight-title">Lectura ejecutiva<Sparkle size={15} fill="currentColor" aria-hidden /></h2>
          {leader ? (
            <div>
              <h3>El contrato <span>{leader.contract.codigoContrato || "sin código"}</span> {rows.length > 1 ? "lidera la ejecución" : "en el período"}</h3>
              <p>{leader.contract.nombreContrato || "El contrato"} registra un avance del <strong>{rate(leader.execution)}</strong>, con {money(leader.billed)} facturados.</p>
            </div>
          ) : (
            <p>Faltan datos de facturación o presupuestos positivos para comparar la ejecución.</p>
          )}
          <dl>
            <div><dt>Recuperación total</dt><dd>{money(totals.recovery)}</dd></div>
            <div><dt>Agrupadores</dt><dd>{count(totals.groups)}</dd></div>
          </dl>
          <p className="portfolio-hint">Selecciona un contrato para revisar su detalle por agrupador.</p>
        </section>
      </div>
    </>
  );
});

function PortfolioCells({ row }: { row: PortfolioRow | Portfolio["totals"] }) {
  const { billed, contracted, difference, differencePct, execution, recovery } = row;
  return (
    <>
      <td className="money-cell"><span className="catalog-mobile-label">Total facturado</span>{money(billed)}</td>
      <td><span className="catalog-mobile-label">Total contratado</span>{money(contracted)}</td>
      <td><span className="catalog-mobile-label">Diferencia $</span>{money(difference)}</td>
      <td>
        <span className="catalog-mobile-label">Diferencia %</span>
        {differencePct == null ? "N/D" : (
          <span className={execution != null && execution > 100 ? "portfolio-badge over" : "portfolio-badge"}>
            {rate(differencePct)}
          </span>
        )}
      </td>
      <td>
        <span className="catalog-mobile-label">Ejecutado</span>
        <div className={execution != null && execution > 100 ? "portfolio-progress over" : "portfolio-progress"}>
          {execution != null && (
            <div className="meter" aria-hidden="true">
              <span style={{ width: `${Math.max(0, Math.min(execution, 100))}%` }} />
            </div>
          )}
          {rate(execution)}
        </div>
      </td>
      <td><span className="catalog-mobile-label">Recuperación</span>{money(recovery)}</td>
    </>
  );
}

export default function ContractsPanel({ catalog, onSelect, active, dark, refreshing }: {
  catalog: Contracts;
  onSelect: (id: number, trigger: HTMLButtonElement) => void;
  active: boolean;
  dark: boolean;
  refreshing: boolean;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [order, setOrder] = useState("codigo");
  const report = useMemo(() => portfolio(catalog.contratos), [catalog.contratos]);
  const rows = useMemo(() => {
    const query = normalized(search);
    return report.rows
      .filter(({ contract: c }) =>
        normalized(`${c.idContrato} ${c.codigoContrato} ${c.nombreContrato}`).includes(query),
      )
      .sort((a, b) => {
        if (order === "facturado") {
          if (a.billed == null) return b.billed == null ? 0 : 1;
          if (b.billed == null) return -1;
          return b.billed - a.billed;
        }
        const field = order === "codigo" ? "codigoContrato" : "nombreContrato";
        return a.contract[field].localeCompare(b.contract[field], "es", { numeric: true });
      });
  }, [report, search, order]);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages);
  const offset = (current - 1) * pageSize;

  if (!catalog.totalContratos) return (
    <div className="card inline-empty" role="status">
      <FileSearch size={25} />
      <h2>No hay contratos en este período</h2>
      <p>Selecciona otro rango de fechas y vuelve a consultar.</p>
    </div>
  );

  return (
    <div className="contracts-panel">
      {active && <PortfolioOverview report={report} dark={dark} />}
      <section className="card portfolio-table-card" aria-labelledby="contracts-title">
        <div className="portfolio-toolbar">
          <div className="portfolio-panel-heading">
            <span className="portfolio-icon"><FileChartColumn size={16} /></span>
            <div>
              <h2 id="contracts-title">Contratos facturados</h2>
              <p role="status">
                {count(rows.length)} {rows.length === 1 ? "contrato visible" : "contratos visibles"} · Selecciona una fila para ver el detalle
              </p>
            </div>
          </div>
          <label className="search-field">
            <Search size={15} />
            <input
              type="search"
              aria-label="Buscar contrato por nombre, código o ID"
              placeholder="Buscar contrato…"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
            />
          </label>
          <label className="catalog-order">
            <span className="sr-only">Ordenar por</span>
            <select value={order} onChange={(event) => { setOrder(event.target.value); setPage(1); }}>
              <option value="codigo">Código</option>
              <option value="nombre">Nombre</option>
              <option value="facturado">Mayor facturación</option>
            </select>
          </label>
        </div>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Lista de contratos, desplazable horizontalmente">
          <table id="contracts-table" className="contracts-table">
            <caption className="sr-only">
              Importes en pesos colombianos. La búsqueda filtra las filas. Los indicadores y el total corresponden al portafolio completo.
            </caption>
            <thead>
              <tr>
                <th scope="col">Contrato</th>
                <th scope="col">Total facturado</th>
                <th scope="col">Total contratado</th>
                <th scope="col">Diferencia $</th>
                <th scope="col">Diferencia %</th>
                <th scope="col">Ejecutado</th>
                <th scope="col">Recuperación</th>
                <th scope="col"><span className="sr-only">Acción</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(offset, offset + pageSize).map((row) => {
                const c = row.contract;
                return (
                  <tr key={c.idContrato} onClick={(event) => {
                    const trigger = event.currentTarget.querySelector("button");
                    if (trigger && !refreshing) onSelect(c.idContrato, trigger);
                  }}>
                    <td>
                      <span className="catalog-code">{c.codigoContrato || "Sin código"}</span>
                      <strong>{c.nombreContrato || "Contrato sin nombre reportado"}</strong>
                      <span className="cell-secondary">
                        {row.iterations == null ? "N/D" : count(row.iterations)} {row.iterations === 1 ? "iteración" : "iteraciones"} ·{" "}
                        {count(c.cantidadAgrupadores)} {c.cantidadAgrupadores === 1 ? "agrupador" : "agrupadores"}
                      </span>
                    </td>
                    <PortfolioCells row={row} />
                    <td>
                      <button type="button" className="contract-open" disabled={refreshing}
                        aria-label={`Ver contrato ${c.codigoContrato || c.nombreContrato || "sin código"}`}>
                        <span>Ver contrato</span><ArrowUpRight size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {!!rows.length && (
              <tfoot>
                <tr>
                  <th scope="row">Total portafolio{search.trim() && ` · ${count(catalog.totalContratos)}`}</th>
                  <PortfolioCells row={report.totals} />
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {!rows.length && (
          <div className="inline-empty">
            <FileSearch size={25} />
            <h3>No hay contratos que coincidan</h3>
            <button className="text-button" onClick={() => { setSearch(""); setPage(1); }}>Limpiar búsqueda</button>
          </div>
        )}
        {pages > 1 && (
          <div className="table-footer">
            <span>{offset + 1}–{Math.min(offset + pageSize, rows.length)} de {count(rows.length)} contratos</span>
            <div className="pagination">
              <button className="icon-button" aria-label="Página anterior de contratos" disabled={current === 1} onClick={() => setPage(current - 1)}>
                <ChevronLeft size={16} />
              </button>
              <span>Página {current} de {pages}</span>
              <button className="icon-button" aria-label="Página siguiente de contratos" disabled={current === pages} onClick={() => setPage(current + 1)}>
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
