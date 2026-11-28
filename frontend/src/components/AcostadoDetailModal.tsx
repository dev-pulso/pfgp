import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import type { AcostadoCargo, AcostadoIngreso } from "../api/acostado";
import { admissionLabel, count, residualAmount } from "../lib/format";

const pageSize = 20;
const quantity = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 4 });
const price = (value: number | null) => value == null ? "N/D" : `$ ${quantity.format(value)}`;

export default function AcostadoDetailModal({ ingreso, cargos, onClose }: {
  ingreso: AcostadoIngreso; cargos: AcostadoCargo[]; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<"agrupadores" | "servicios">("agrupadores");
  const [search, setSearch] = useState("");
  const [type, setType] = useState("TODOS");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      element?.close();
      document.body.style.overflow = overflow;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  const term = search.trim().toLocaleLowerCase("es");
  const services = cargos.filter(cargo => (type === "TODOS" || cargo.tipo === type) && `${cargo.codigo} ${cargo.nombre} ${cargo.nombreAgrupador ?? ""}`.toLocaleLowerCase("es").includes(term));
  const pages = Math.max(1, Math.ceil(services.length / pageSize));
  const activePage = Math.min(page, pages);

  return <dialog ref={dialog} className="episode-dialog drilldown-dialog acostado-dialog" aria-labelledby="acostado-detail-title" aria-describedby="acostado-detail-note"
    onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="drilldown-shell">
      <header className="dialog-head drilldown-header"><div><span className="eyebrow">DETALLE DE ACOSTADO</span><h2 id="acostado-detail-title">{admissionLabel(ingreso.consecutivoIngreso)}</h2><p>{ingreso.diasEstancia == null ? "Estancia no informada" : `${count(ingreso.diasEstancia)} días de estancia reportados`}</p></div><button className="icon-button" autoFocus aria-label="Cerrar detalle de acostado" onClick={onClose}><X size={20} /></button></header>
      <div className="drilldown-body acostado-dialog-body">
        <p className="acostado-note" id="acostado-detail-note">La fecha de servicio de los cargos de acostado no está informada.</p>
        <dl className="acostado-record-metrics"><div><dt>Valor reportado del ingreso</dt><dd>{residualAmount(ingreso.valorReportado)}</dd></div><div><dt>Suma de servicios</dt><dd>{residualAmount(ingreso.sumaServicios)}</dd></div><div><dt>Detalle − cabecera</dt><dd>{residualAmount(ingreso.diferenciaCabecera)}</dd></div></dl>
        <div className="acostado-actions" role="group" aria-label="Vista del ingreso">{(["agrupadores", "servicios"] as const).map(mode => <button key={mode} className="button secondary" aria-pressed={view === mode} onClick={() => { setView(mode); setPage(1); }}>{mode === "agrupadores" ? "Agrupadores" : "Servicios"}</button>)}</div>
        <h3>{view === "agrupadores" ? "Agrupadores del ingreso" : "Servicios del ingreso"}</h3>
        {!ingreso.detalleDisponible ? <p className="acostado-note" role="status">El detalle de servicios de este ingreso no está disponible.</p>
          : cargos.length === 0 ? <p className="acostado-note" role="status">Este ingreso no tiene servicios registrados.</p>
          : view === "agrupadores" ? <>
            <div className="table-scroll" role="region" aria-label="Agrupadores del ingreso" tabIndex={0}><table className="acostado-groups-table"><caption className="sr-only">Valores de servicios por agrupador. Importes en COP.</caption><thead><tr><th scope="col">Agrupador</th><th scope="col">ID reportado</th><th scope="col">Servicios</th><th scope="col">Valor de servicios</th></tr></thead>
              <tbody>{ingreso.agrupadores.map((group, index) => <tr key={index}><th scope="row">{group.nombre ?? "Sin agrupador informado"}</th><td>{group.idAgrupador ?? "No informado"}</td><td>{count(group.totalCargos)}</td><td className="money-cell">{residualAmount(group.valorTotal)}</td></tr>)}</tbody></table></div>
          </> : <>
            <div className="table-toolbar acostado-filters"><label className="search-field"><Search size={16} /><input type="search" aria-label="Buscar servicio de acostado" placeholder="Buscar servicio o agrupador" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label><label>Tipo <select aria-label="Tipo de cargo" value={type} onChange={event => { setType(event.target.value); setPage(1); }}><option value="TODOS">Todos</option><option value="INSUMO_MEDICAMENTO">Insumos y medicamentos</option><option value="SERVICIO">Otros servicios</option></select></label><span className="section-meta" role="status">{count(services.length)} de {count(cargos.length)} servicios</span></div>
            <div className="table-scroll" role="region" aria-label="Servicios del ingreso" tabIndex={0}><table className="acostado-services-table"><caption className="sr-only">Servicios del ingreso seleccionado. Importes en COP.</caption><thead><tr><th scope="col">Servicio</th><th scope="col">Agrupador</th><th scope="col">Fecha del cargo</th><th scope="col">Cantidad</th><th scope="col">Valor unitario</th><th scope="col">Valor total</th></tr></thead>
              <tbody>{services.slice((activePage - 1) * pageSize, activePage * pageSize).map(cargo => <tr key={cargo.ordinal}><td>{cargo.nombre || "Sin descripción"}<span className="cell-secondary">{cargo.codigo} · {cargo.tipo === "SERVICIO" ? "Otro servicio" : "Insumo / medicamento"}</span></td><td>{cargo.nombreAgrupador ?? "Sin agrupador informado"}</td><td>No informada</td><td>{cargo.cantidad == null ? "N/D" : quantity.format(cargo.cantidad)}</td><td className="money-cell">{price(cargo.valorUnitario)}</td><td className="money-cell">{residualAmount(cargo.valorTotal)}</td></tr>)}</tbody></table></div>
            {services.length === 0 && <p className="acostado-note" role="status">No hay servicios que coincidan con los filtros.</p>}
            <div className="pagination"><button className="row-action" aria-label="Servicios anteriores de acostado" disabled={activePage === 1} onClick={() => setPage(activePage - 1)}><ChevronLeft size={18} /></button><span>Página {activePage} de {pages}</span><button className="row-action" aria-label="Servicios siguientes de acostado" disabled={activePage === pages} onClick={() => setPage(activePage + 1)}><ChevronRight size={18} /></button></div>
          </>}
      </div>
    </div>
  </dialog>;
}
