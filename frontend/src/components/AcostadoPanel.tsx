import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BedDouble, ChevronLeft, ChevronRight, RefreshCw, Search, TriangleAlert } from "lucide-react";
import { AcostadoError, fetchAcostado } from "../api/acostado";
import type { DateRange } from "../api/schema";
import { admissionLabel, count, residualAmount } from "../lib/format";
import AcostadoDetailModal from "./AcostadoDetailModal";

const pageSize = 20;

export default function AcostadoPanel({ range, idContrato, corteId }: {
  range: DateRange; idContrato: number; corteId: string;
}) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("origen");
  const [page, setPage] = useState(1);
  const [selectedOrdinal, setSelectedOrdinal] = useState<number | null>(null);
  const query = useQuery({
    queryKey: ["pfgp-acostado", "ingresos-pacientes", 99, range.inicio, range.final, idContrato, corteId],
    queryFn: ({ signal }) => fetchAcostado(range, idContrato, signal, corteId),
    retry: false, staleTime: Infinity, gcTime: 0,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const data = query.isError || query.isFetching ? undefined : query.data;
  const rows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("es");
    const matched = new Set(data?.cargos.filter(c => `${c.nombre} ${c.codigo} ${c.nombreAgrupador ?? ""}`.toLocaleLowerCase("es").includes(term)).map(c => c.ingresoOrdinal));
    return (data?.ingresos ?? []).filter(record => !term || `${admissionLabel(record.consecutivoIngreso)} ${record.nombrePaciente ?? ""}`.toLocaleLowerCase("es").includes(term) || matched.has(record.ordinal))
      .sort((a, b) => sort === "valor"
        ? (b.valorReportado ?? -Infinity) - (a.valorReportado ?? -Infinity) || a.ordinal - b.ordinal
        : a.ordinal - b.ordinal);
  }, [data, search, sort]);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const activePage = Math.min(page, pages);
  const selected = data?.ingresos.find(record => record.ordinal === selectedOrdinal);

  return <div className="acostado-panel">
    <div className="section-heading"><div><span className="eyebrow">INGRESOS Y SERVICIOS DEL CORTE</span><h2 id="acostado-title">Acostado · detalle por ingreso</h2></div></div>
    {data && data.totalCargos > 0 && <p className="acostado-date-warning" role="note">Los cargos de acostado no tienen fecha de servicio informada y pueden corresponder a otro período.</p>}
    {query.isFetching && <div className="card state-card" role="status"><RefreshCw className="spinning" size={28} /><p>Cargando los ingresos del corte de acostado…</p></div>}
    {query.isError && <div className="card state-card" role="alert"><TriangleAlert size={28} /><h3>{query.error instanceof AcostadoError && query.error.code === "ACOSTADO_NOT_AVAILABLE" ? "Acostado no disponible" : "No pudimos consultar Acostado"}</h3><p>{query.error instanceof AcostadoError ? query.error.message : "Ocurrió un error. Pulsa Actualizar corte para volver a intentar."}</p></div>}
    {data && <>
      <div className="acostado-kpis" aria-label="Resumen de acostado">
        <article className="card"><h3>Acostado reportado</h3><strong>{residualAmount(data.valorTotal)}</strong><p>Servicios: {count(data.totalCargos)} · Registros de ingreso: {count(data.registrosIngreso)}</p></article>
        <article className="card"><h3>Insumos y medicamentos</h3><strong>{residualAmount(data.valorInsumosMedicamentos)}</strong></article>
        <article className="card"><h3>Otros servicios</h3><strong>{residualAmount(data.valorServicios)}</strong></article>
      </div>
      <p className="acostado-note">Suma del detalle: {residualAmount(data.sumaServicios)} · Detalle − cabecera del contrato: {residualAmount(data.diferenciaCabecera)}. Los totales incluyen los servicios repetidos.</p>
      <p className="acostado-note">{count(data.cargosEnCero)} servicios en cero · {count(data.cargosNegativos)} negativos · {count(data.cargosSinImporte)} sin importe · {count(data.registrosSinDetalle)} ingresos sin detalle.</p>
      {data.ingresos.length === 0 ? <div className="card state-card" role="status"><BedDouble size={28} /><h3>Sin ingresos en acostado</h3></div>
        : <div className="card acostado-detail">
          <h3>Ingresos en acostado</h3>
          <div className="table-toolbar acostado-filters">
            <label className="search-field"><Search size={16} /><input type="search" aria-label="Buscar ingreso, paciente, servicio o agrupador" placeholder="Buscar ingreso, paciente o servicio" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></label>
            <label>Orden <select aria-label="Orden de ingresos" value={sort} onChange={e => { setSort(e.target.value); setPage(1); }}><option value="origen">Orden recibido</option><option value="valor">Mayor valor reportado</option></select></label>
            <span className="section-meta" aria-live="polite">{count(rows.length)} de {count(data.registrosIngreso)} ingresos</span>
          </div>
          <div className="table-scroll" role="region" aria-label="Ingresos de Acostado" tabIndex={0}>
            <table className="acostado-ingresos-table"><caption className="sr-only">Ingresos de acostado y conciliación con sus servicios. Importes en COP.</caption>
              <thead><tr><th scope="col">Ingreso / paciente</th><th scope="col">Estancia reportada</th><th scope="col">Valor reportado</th><th scope="col">Suma de servicios</th><th scope="col">Diferencia</th><th scope="col">Servicios</th><th scope="col">Acciones</th></tr></thead>
              <tbody>{rows.slice((activePage - 1) * pageSize, activePage * pageSize).map(record => <tr key={record.ordinal}>
                <th scope="row">{admissionLabel(record.consecutivoIngreso)}<span className="cell-secondary">{record.nombrePaciente ?? "Nombre no informado"}</span></th><td>{record.diasEstancia == null ? "No disponible" : `${count(record.diasEstancia)} días`}</td><td className="money-cell">{residualAmount(record.valorReportado)}</td><td className="money-cell">{residualAmount(record.sumaServicios)}</td><td className="money-cell">{residualAmount(record.diferenciaCabecera)}</td><td>{record.detalleDisponible ? count(record.totalCargos) : "Sin detalle"}</td>
                <td>
                  <button
                    className="button secondary"
                    aria-label={`Ver detalle del ingreso ${record.consecutivoIngreso ?? "no informado"}`}
                    aria-haspopup="dialog"
                    onClick={() => setSelectedOrdinal(record.ordinal)}
                  >
                    Ver detalle
                  </button>
                </td>
              </tr>)}</tbody>
            </table>
          </div>
          {rows.length === 0 && <p className="acostado-note" role="status">No hay ingresos que coincidan con la búsqueda.</p>}
          <p className="acostado-note">Diferencia = suma de servicios − valor reportado por ingreso.</p>
          <div className="pagination"><button className="row-action" aria-label="Ingresos anteriores" disabled={activePage === 1} onClick={() => setPage(activePage - 1)}><ChevronLeft size={18} /></button><span aria-live="polite">Página {activePage} de {pages}</span><button className="row-action" aria-label="Ingresos siguientes" disabled={activePage === pages} onClick={() => setPage(activePage + 1)}><ChevronRight size={18} /></button></div>
        </div>}
    </>}
    {data && selected && <AcostadoDetailModal key={`${corteId}-${selected.ordinal}`} ingreso={selected} cargos={data.cargos.filter(cargo => cargo.ingresoOrdinal === selected.ordinal)} onClose={() => setSelectedOrdinal(null)} />}
  </div>;
}
