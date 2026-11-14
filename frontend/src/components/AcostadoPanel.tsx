import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BedDouble, ChevronLeft, ChevronRight, RefreshCw, Search, TriangleAlert } from "lucide-react";
import ReactEChartsCore from "echarts-for-react/esm/core";
import * as echarts from "echarts/core";
import { BarChart } from "echarts/charts";
import { AriaComponent, GridComponent, TooltipComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { AcostadoError, fetchAcostado } from "../api/acostado";
import type { DateRange } from "../api/schema";
import { count, receivedAtBogota, residualAmount, shortDate, shortMoney } from "../lib/format";

echarts.use([BarChart, AriaComponent, GridComponent, TooltipComponent, SVGRenderer]);
const pageSize = 20;
const quantity = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 4 });
const unitPrice = (value: number) => `$ ${quantity.format(value)}`;

export default function AcostadoPanel({ range, idContrato, enabled, dark }: {
  range: DateRange; idContrato: number; enabled: boolean; dark: boolean;
}) {
  const [search, setSearch] = useState("");
  const [type, setType] = useState("TODOS");
  const [sort, setSort] = useState<"fecha" | "valor">("fecha");
  const [page, setPage] = useState(1);
  const [dailyPage, setDailyPage] = useState(1);
  const query = useQuery({
    queryKey: ["pfgp-acostado", 99, range.inicio, range.final, idContrato],
    queryFn: ({ signal }) => fetchAcostado(range, idContrato, signal),
    enabled, retry: false, staleTime: Infinity, gcTime: 0,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const data = query.isError || query.isFetching ? undefined : query.data;
  const rows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("es");
    return (data?.cargos ?? []).filter(c => (type === "TODOS" || c.tipo === type) &&
      `${c.episodio} ${c.nombre} ${c.codigo} ${c.fecha}`.toLocaleLowerCase("es").includes(term))
      .sort((a, b) => sort === "valor" ? b.valorTotal - a.valorTotal || a.ordinal - b.ordinal : b.fecha.localeCompare(a.fecha) || a.ordinal - b.ordinal);
  }, [data, search, type, sort]);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const activePage = Math.min(page, pages);
  const dailyPages = Math.max(1, Math.ceil((data?.diario.length ?? 0) / pageSize));
  const activeDailyPage = Math.min(dailyPage, dailyPages);

  return <div className="acostado-panel">
    <div className="section-heading">
      <div><span className="eyebrow">CARGOS DURANTE LA ESTANCIA</span><h2 id="acostado-title">Acostado · cargos del período</h2></div>
      <button className="button secondary" disabled={query.isFetching} onClick={() => void query.refetch()}>
        <RefreshCw size={16} className={query.isFetching ? "spinning" : ""} />
        {data ? "Actualizar cargos" : "Consultar cargos"}
      </button>
    </div>
    <div className="acostado-provenance">
      <dl><div><dt>Rango solicitado</dt><dd>{shortDate(range.inicio)} — {shortDate(range.final)}</dd></div>
        <div><dt>Consulta recibida</dt><dd>{receivedAtBogota(data?.consultaRecibidaEn)}</dd></div></dl>
      <p>Fecha de orden del cargo, hora de Bogotá. Incluye ambos días completos y cargos de estancias que ya finalizaron. Los cargos pueden estar facturados actualmente; este total no equivale a pendiente por facturar y no se suma a la facturación del contrato.</p>
    </div>
    {query.isFetching && <div className="card state-card" role="status"><RefreshCw className="spinning" size={28} /><p>Consultando los cargos del período seleccionado…</p></div>}
    {query.isError && <div className="card state-card" role="alert"><TriangleAlert size={28} />
      <h3>{query.error instanceof AcostadoError && query.error.code === "ACOSTADO_UNAVAILABLE" ? "Consulta por fecha pendiente de habilitar" : "No pudimos consultar Acostado"}</h3>
      <p>{query.error instanceof AcostadoError ? query.error.message : "Ocurrió un error. Vuelve a consultar."}</p>
    </div>}
    {!query.isFetching && !query.isError && !data && <div className="card state-card"><BedDouble size={28} /><p>Consulta los cargos para conocer qué se generó durante las fechas aplicadas al informe.</p></div>}
    {data && <>
      <div className="acostado-kpis" aria-label="Resumen de cargos del período">
        <article className="card"><h3>Valor de los cargos</h3><strong>{residualAmount(data.valorTotal)}</strong><p>Cargos: {count(data.totalCargos)} · Registros de ingreso: {count(data.registrosIngreso)}</p></article>
        <article className="card"><h3>Insumos y medicamentos</h3><strong>{residualAmount(data.valorInsumosMedicamentos)}</strong><p>Según la clasificación del origen</p></article>
        <article className="card"><h3>Servicios</h3><strong>{residualAmount(data.valorServicios)}</strong><p>Clasificados como servicio en el origen</p></article>
      </div>
      <p className="acostado-note">{count(data.cargosEnCero)} cargos en cero · {count(data.cargosNegativos)} cargos negativos. Los ajustes se conservan con su signo. Los alias identifican registros únicamente dentro de esta consulta.</p>
      {data.totalCargos === 0 ? <div className="card state-card" role="status"><BedDouble size={28} /><h3>Sin cargos en este período</h3><p>El origen confirmó una consulta sin cargos para este contrato y rango.</p></div> : <>
        <article className="card chart-card">
          <div className="chart-head"><span className="eyebrow">EVOLUCIÓN DIARIA</span><h3>Cargos por día con actividad</h3></div>
          <ReactEChartsCore echarts={echarts} notMerge opts={{ renderer: "svg" }} style={{ height: 280 }} option={{
            animation: false, aria: { enabled: true, label: { description: "Valor de los cargos por fecha de orden. Desglose completo en Ver importes diarios." } },
            grid: { top: 20, left: 20, right: 20, bottom: 30, containLabel: true },
            tooltip: { trigger: "axis", confine: true, renderMode: "richText", valueFormatter: (value: unknown) => residualAmount(Number(value)) },
            xAxis: { type: "category", data: data.diario.map(d => d.fecha), axisLabel: { color: dark ? "#b6b6c0" : "#62626d" } },
            yAxis: { type: "value", axisLabel: { formatter: shortMoney, color: dark ? "#b6b6c0" : "#62626d" }, splitLine: { lineStyle: { color: dark ? "#33333a" : "#ececf0" } } },
            series: [{ type: "bar", name: "Valor COP", data: data.diario.map(d => d.valorTotal), itemStyle: { color: dark ? "#57a8ff" : "#0066cc" }, barMaxWidth: 32 }],
          }} />
          <details className="chart-data"><summary>Ver importes diarios</summary>
            <div className="table-scroll"><table><caption className="sr-only">Importes por fecha de orden</caption>
              <thead><tr><th>Fecha de orden</th><th>Cargos</th><th>Valor COP</th></tr></thead>
              <tbody>{data.diario.slice((activeDailyPage - 1) * pageSize, activeDailyPage * pageSize).map(d => <tr key={d.fecha}><td>{shortDate(d.fecha)}</td><td>{count(d.cargos)}</td><td>{residualAmount(d.valorTotal)}</td></tr>)}</tbody>
            </table></div>
            <div className="pagination"><button className="row-action" aria-label="Días anteriores" disabled={activeDailyPage === 1} onClick={() => setDailyPage(activeDailyPage - 1)}><ChevronLeft size={18} /></button>
              <span>Página {activeDailyPage} de {dailyPages}</span><button className="row-action" aria-label="Días siguientes" disabled={activeDailyPage === dailyPages} onClick={() => setDailyPage(activeDailyPage + 1)}><ChevronRight size={18} /></button></div>
          </details>
        </article>
        <div className="card acostado-detail">
          <h3>Detalle de cargos</h3>
          <div className="table-toolbar acostado-filters">
            <label className="search-field"><Search size={16} /><input type="search" aria-label="Buscar cargo, servicio o alias" placeholder="Buscar cargo, servicio o alias" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></label>
            <label>Tipo <select aria-label="Tipo de cargo" value={type} onChange={e => { setType(e.target.value); setPage(1); }}><option value="TODOS">Todos</option><option value="INSUMO_MEDICAMENTO">Insumos y medicamentos</option><option value="SERVICIO">Servicios</option></select></label>
            <label>Orden <select aria-label="Orden de cargos" value={sort} onChange={e => { setSort(e.target.value as typeof sort); setPage(1); }}><option value="fecha">Fecha más reciente</option><option value="valor">Mayor valor</option></select></label>
            <span className="section-meta" aria-live="polite">{count(rows.length)} de {count(data.totalCargos)} cargos</span>
          </div>
          <div className="table-scroll" role="region" aria-label="Detalle de cargos de Acostado" tabIndex={0}>
            <table className="acostado-table"><caption className="sr-only">Cargos por fecha de orden, importes en COP</caption>
              <thead><tr><th>Cargo / alias</th><th>Fecha de orden</th><th>Servicio o insumo</th><th>Cantidad</th><th>Valor unitario</th><th>Valor total</th></tr></thead>
              <tbody>{rows.slice((activePage - 1) * pageSize, activePage * pageSize).map(c => <tr key={c.ordinal}>
                <td>Cargo {String(c.ordinal).padStart(4, "0")}<span className="cell-secondary">{c.episodio}</span></td>
                <td>{shortDate(c.fecha)}</td><td>{c.nombre || "Sin descripción"}<span className="cell-secondary">{c.codigo} · {c.tipo === "SERVICIO" ? "Servicio" : "Insumo / medicamento"}</span></td>
                <td>{quantity.format(c.cantidad)}</td><td className="money-cell">{unitPrice(c.valorUnitario)}</td><td className="money-cell">{residualAmount(c.valorTotal)}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {rows.length === 0 && <p className="acostado-note" role="status">No hay cargos que coincidan con los filtros.</p>}
          <div className="pagination"><button className="row-action" aria-label="Cargos anteriores" disabled={activePage === 1} onClick={() => setPage(activePage - 1)}><ChevronLeft size={18} /></button>
            <span aria-live="polite">Página {activePage} de {pages}</span><button className="row-action" aria-label="Cargos siguientes" disabled={activePage === pages} onClick={() => setPage(activePage + 1)}><ChevronRight size={18} /></button></div>
        </div>
      </>}
    </>}
  </div>;
}
