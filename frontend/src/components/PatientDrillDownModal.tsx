import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Layers,
  Pill,
  RefreshCw,
  Search,
  ShieldCheck,
  Stethoscope,
  TriangleAlert,
  X,
} from "lucide-react";
import { DashboardError, fetchPatientDrillDown } from "../api/dashboard";
import type { PatientDrillDown } from "../api/schema";
import { isReconciled } from "../lib/analytics";
import { amount, count, percent, ratio, recordLabel, residualAmount } from "../lib/format";
import { filterServices, patientRecord, serviceSummary, type ServiceSummary } from "../lib/patient";
import "./patients.css";

interface DrillDownProps {
  consecutivoIngreso: number | null;
  patientName?: string;
  onClose: () => void;
  fechaInicio: string;
  fechaFinal: string;
  centroId: number;
  idContrato: number;
  codigoContrato: string;
  revision: string;
  corteId: string;
}

const filters = [
  { id: "TODOS", label: "Todos", icon: Layers },
  { id: "CUPS", label: "CUPS", icon: Stethoscope },
  { id: "MEDS", label: "Medicamentos / Insumos", icon: Pill },
] as const;
const pageSize = 20;
const tabs = ["Resumen", "Agrupadores", "Servicios"] as const;
const quantityFormat = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 4 });
const units = (quantity: number | null) => quantity == null ? "N/D" : quantityFormat.format(quantity);

export function PatientDrillDownModal({
  consecutivoIngreso,
  patientName,
  onClose,
  fechaInicio,
  fechaFinal,
  centroId,
  idContrato,
  codigoContrato,
  revision,
  corteId,
}: DrillDownProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = {
    inicio: fechaInicio,
    final: fechaFinal,
    centroId,
    idContrato,
    consecutivoIngreso: consecutivoIngreso!,
    revision,
    corteId,
  };
  const query = useQuery({
    queryKey: ["pfgp-episode", request],
    queryFn: ({ signal }) => fetchPatientDrillDown(request, signal),
    enabled: consecutivoIngreso !== null,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  useEffect(() => {
    if (consecutivoIngreso === null) return;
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
  }, [consecutivoIngreso]);

  if (consecutivoIngreso === null) return null;

  const data = query.isError || query.isFetching ? undefined : query.data;
  const title = patientName || recordLabel(consecutivoIngreso);

  return (
    <dialog
      ref={dialog}
      className="episode-dialog drilldown-dialog patient-dialog"
      aria-labelledby="drilldown-title"
      aria-describedby="drilldown-privacy"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = event.currentTarget.querySelectorAll<HTMLElement>(
          'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), [tabindex="0"], summary',
        );
        const first = controls[0];
        const last = controls[controls.length - 1];
        const target = event.shiftKey && document.activeElement === first
          ? last
          : !event.shiftKey && document.activeElement === last ? first : null;
        if (target) {
          event.preventDefault();
          target.focus();
        }
      }}
    >
      <div className="drilldown-shell">
        <header className="dialog-head drilldown-header">
          <div>
            <span className="eyebrow">Consumo del paciente · Contrato {codigoContrato}</span>
            <h2 id="drilldown-title">{title}</h2>
            <p>{data?.episodio.agrupador ?? "Detalle del corte seleccionado"}</p>
          </div>
          <button className="icon-button" aria-label="Cerrar detalle" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <p className="drilldown-privacy" id="drilldown-privacy">
          <ShieldCheck size={16} aria-hidden="true" />
          {patientName
            ? "Información confidencial. Los consumos corresponden a la atención seleccionada."
            : "Alias temporal de este informe. La identidad y la fecha de ingreso están protegidas."}
        </p>

        <div className="drilldown-body" aria-busy={query.isFetching}>
          {query.isFetching && (
            <div className="drilldown-state" role="status">
              <RefreshCw className="spinning" size={25} aria-hidden="true" />
              <h3>Cargando servicios…</h3>
              <p>Consultando los servicios de la atención seleccionada.</p>
            </div>
          )}
          {query.isError && (
            <div className="drilldown-state" role="alert">
              <TriangleAlert size={27} aria-hidden="true" />
              <h3>No pudimos abrir los servicios</h3>
              <p>{query.error instanceof DashboardError
                ? query.error.message
                : "Ocurrió un error al consultar el detalle. Vuelve a intentarlo."}</p>
              {query.error instanceof DashboardError && query.error.kind === "stale" ? (
                <button className="button secondary" onClick={onClose}>Cerrar y revisar corte</button>
              ) : (
                <button className="button secondary" onClick={() => { void query.refetch(); }}>
                  <RefreshCw size={15} aria-hidden="true" /> Reintentar detalle
                </button>
              )}
            </div>
          )}

          {data && <PatientDetail data={data} />}
        </div>
      </div>
    </dialog>
  );
}

function PatientDetail({ data }: { data: PatientDrillDown }) {
  const [tab, setTab] = useState<typeof tabs[number]>("Resumen");
  const summary = useMemo(() => serviceSummary(data.servicios, data.episodio), [data]);
  return (
    <>
      <div className="patient-tabs" role="tablist" aria-label="Consumo del paciente">
        {tabs.map((label, index) => (
          <button key={label} role="tab" id={`patient-tab-${label}`}
            aria-controls={`patient-panel-${label}`} aria-selected={tab === label}
            tabIndex={tab === label ? 0 : -1}
            onClick={(event) => {
              setTab(label);
              event.currentTarget.closest(".drilldown-body")?.scrollTo(0, 0);
            }}
            onKeyDown={(event) => {
              const next = {
                ArrowLeft: (index + tabs.length - 1) % tabs.length,
                ArrowRight: (index + 1) % tabs.length,
                Home: 0,
                End: tabs.length - 1,
              }[event.key];
              if (next === undefined) return;
              event.preventDefault();
              const button = event.currentTarget.parentElement!.querySelectorAll("button")[next];
              button.focus();
              button.click();
            }}
          >{label}</button>
        ))}
      </div>
      {tabs.map((label) => (
        <div key={label} role="tabpanel" id={`patient-panel-${label}`}
          aria-labelledby={`patient-tab-${label}`} hidden={label !== tab}
          tabIndex={tab === label ? 0 : -1}>
          {label === "Resumen" && label === tab && <PatientSummary data={data} summary={summary} />}
          {label === "Agrupadores" && label === tab && <ServiceGroups summary={summary} />}
          {label === "Servicios" && <PatientServices summary={summary} visible={label === tab}
            alias={recordLabel(data.episodio.consecutivoIngreso)} />}
        </div>
      ))}
    </>
  );
}

function PatientServices({ summary, visible, alias }: {
  summary: ServiceSummary;
  visible: boolean;
  alias: string;
}) {
  const [filterType, setFilterType] = useState<typeof filters[number]["id"]>("TODOS");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const { matches: services, total } = useMemo(
    () => filterServices(summary.lines, filterType, searchTerm), [summary, filterType, searchTerm],
  );
  const pages = Math.max(1, Math.ceil(services.length / pageSize));
  const activePage = Math.min(page, pages);
  if (!visible) return null;

  return (
    <>
      <div className="drilldown-toolbar">
        <div className="drilldown-filters" role="group" aria-label="Filtrar servicios por tipo">
          {filters.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              aria-pressed={filterType === id}
              onClick={() => { setFilterType(id); setPage(1); }}
            >
              <Icon size={15} aria-hidden="true" />
              {label}{id === "TODOS" ? ` (${count(summary.lines.length)})` : ""}
            </button>
          ))}
        </div>
        <label className="search-field">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Buscar servicio por nombre, código o ID"
            placeholder="Buscar servicio, código o ID…"
            value={searchTerm}
            onChange={(event) => { setSearchTerm(event.target.value); setPage(1); }}
          />
        </label>
      </div>

      <div
        className="table-scroll drilldown-table-scroll"
        role="region"
        tabIndex={0}
        aria-label="Servicios, tabla desplazable"
      >
        <table className="drilldown-table">
          <caption className="sr-only">Servicios de {alias}. Importes en COP.</caption>
          <thead>
            <tr>
              <th scope="col">Código / ID</th>
              <th scope="col">Servicio</th>
              <th scope="col">Agrupador</th>
              <th scope="col">Cantidad</th>
              <th scope="col">Valor unitario</th>
              <th scope="col">Entidad</th>
              <th scope="col">Paciente</th>
              <th scope="col">Total cargado</th>
            </tr>
          </thead>
          <tbody>
            {services.slice((activePage - 1) * pageSize, activePage * pageSize).map(({ service, ordinal, group, quantity, price, value }) => (
              <tr key={ordinal}>
                <td>
                  <strong>{service.codigo || "Sin código"}</strong>
                  <span className="cell-secondary">{service.id ? `ID ${service.id}` : "Sin ID"}</span>
                </td>
                <td>
                  {service.nombre || "Sin descripción"}
                  <span className="cell-secondary">{service.tipo}</span>
                </td>
                <td><ServiceGroupLabel name={group.name} id={group.id} /></td>
                <td>{units(quantity)}</td>
                <td className="money-cell">{amount(price)}</td>
                <td className="money-cell">{amount(service.importeEntidad)}</td>
                <td className="money-cell">{amount(service.importePaciente)}</td>
                <td className="money-cell">{amount(value)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={7}>Total de los resultados filtrados</th>
              <td className="money-cell">{amount(summary.lines.length ? total : summary.total)}</td>
            </tr>
          </tfoot>
        </table>
        {services.length === 0 && (
          <div className="inline-empty" role="status">
            <Search size={24} aria-hidden="true" />
            <h3>{summary.lines.length ? "No hay servicios que coincidan" : "Este registro de atención no tiene servicios reportados"}</h3>
            {summary.lines.length > 0 && <p>Prueba otro término o selecciona Todos.</p>}
          </div>
        )}
      </div>
      <div className="table-footer">
        <span role="status">{count(services.length)} de {count(summary.lines.length)} servicios</span>
        <div className="pagination">
          <button
            className="icon-button"
            aria-label="Página anterior de servicios"
            disabled={activePage <= 1}
            onClick={() => setPage(activePage - 1)}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <span>Página {activePage} de {pages}</span>
          <button
            className="icon-button"
            aria-label="Página siguiente de servicios"
            disabled={activePage >= pages}
            onClick={() => setPage(activePage + 1)}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <p className="drilldown-method">
        Los insumos y medicamentos se identifican por el código MEDICAMENTOS. El filtro CUPS agrupa los demás servicios.
      </p>
    </>
  );
}

function PatientSummary({ data, summary }: { data: PatientDrillDown; summary: ServiceSummary }) {
  const { episodio: episode } = data;
  const { stay, billed, recovered } = patientRecord(episode);
  const { lines, grouped, top, total } = summary;
  const residual = episode.discrepanciaResidual;
  return (
    <>
      <dl className="drilldown-metrics">
        <div>
          <dt>Consumo total de servicios</dt>
          <dd>{amount(total)}</dd>
          <dd className="drilldown-caption">
            {count(lines.length)} {lines.length === 1 ? "línea de servicio" : "líneas de servicio"} ·{" "}
            {count(grouped.length)} {grouped.length === 1 ? "agrupador" : "agrupadores"}
          </dd>
        </div>
        <div>
          <dt>Facturación de cabecera</dt>
          <dd>{amount(billed)}</dd>
          <dd className="drilldown-caption">
            {stay == null ? "Estancia no informada" : `${count(stay)} ${stay === 1 ? "día" : "días"} de estancia`}
          </dd>
        </div>
        <div>
          <dt>Recuperación reportada</dt>
          <dd>{amount(recovered)}</dd>
          <dd className="drilldown-caption">No acredita recaudo efectivo.</dd>
        </div>
        <div>
          <dt>CME contratado</dt>
          <dd>{amount(episode.cmeContratado)}</dd>
          <dd className="drilldown-caption">
            Facturado / CME · <strong>{ratio(billed == null ? null : episode.ratioSeveridadCME)}</strong>
          </dd>
        </div>
      </dl>

      <section className="patient-consumption" aria-labelledby="top-services-title">
        <h3 id="top-services-title">Principales consumos</h3>
        {top.length > 0 ? (
          <ol className="top-services">
            {top.map(({ ordinal, service, quantity, value }, index) => (
              <li key={ordinal}>
                <span className="service-rank" aria-hidden>{index + 1}</span>
                <div>
                  <strong>{service.nombre || "Sin descripción"}</strong>
                  <span className="cell-secondary">
                    {service.codigo || "Sin código"} · Cantidad {units(quantity)}
                  </span>
                </div>
                <strong className="money-cell">{amount(value)}</strong>
              </li>
            ))}
          </ol>
        ) : (
          <div className="inline-empty" role="status">
            <h3>{lines.length ? "No hay importes reportados" : "Este registro de atención no tiene servicios reportados"}</h3>
          </div>
        )}
        <details className="patient-reconciliation">
          <summary>Conciliación y distribución de los cargos</summary>
          <dl>
            <div>
              <dt>Diferencia bruta con la cabecera</dt>
              <dd>{amount(total == null || billed == null ? null : total - billed)}</dd>
            </div>
            <div>
              <dt>Diferencia residual</dt>
              <dd>{isReconciled(residual) ? "Conciliado" : residualAmount(residual)}</dd>
            </div>
            <div><dt>Porción entidad del detalle</dt><dd>{amount(episode.importeEntidadServicios)}</dd></div>
            <div><dt>Porción paciente del detalle</dt><dd>{amount(episode.importePacienteServicios)}</dd></div>
          </dl>
          <p className="footnote">
            El residual resta la facturación y la recuperación al consumo bruto. La tolerancia es de $ 0,01.
            Cada porción suma la cantidad por el valor unitario correspondiente.
          </p>
        </details>
      </section>
    </>
  );
}

function ServiceGroupLabel({ name, id }: { name: string; id: string }) {
  return (
    <>
      {name || (id ? `Agrupador ${id}` : "Sin agrupador informado")}
      {name && id && <span className="cell-secondary">ID {id}</span>}
    </>
  );
}

function ServiceGroups({ summary }: { summary: ServiceSummary }) {
  const { grouped, lines, total } = summary;
  return (
    <section className="patient-consumption">
      <h3>Agrupadores de servicios</h3>
      <p className="footnote">
        El agrupador de cada servicio puede diferir del agrupador del registro de atención.
        La participación se calcula sobre el consumo bruto.
      </p>
      {grouped.length ? (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Agrupadores de servicios, tabla desplazable">
          <table className="patient-groups">
            <caption className="sr-only">Consumo bruto por agrupador de servicios. Importes en COP.</caption>
            <thead>
              <tr>
                <th scope="col">Agrupador</th>
                <th scope="col">Líneas</th>
                <th scope="col">Unidades</th>
                <th scope="col">Total cargado</th>
                <th scope="col">Participación</th>
              </tr>
            </thead>
            <tbody>
              {grouped.map(({ key, name, id, lines, units: quantity, total, share }) => (
                <tr key={key}>
                  <td><ServiceGroupLabel name={name} id={id} /></td>
                  <td>{count(lines)}</td>
                  <td>{units(quantity)}</td>
                  <td className="money-cell">{amount(total)}</td>
                  <td>
                    {share != null && <span className="patient-share" aria-hidden>
                      <span style={{ width: `${Math.max(0, Math.min(100, share))}%` }} />
                    </span>}
                    {share == null ? "N/D" : percent(share)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td>{count(lines.length)}</td>
                <td>{units(summary.units)}</td>
                <td className="money-cell">{amount(total)}</td>
                <td>{total != null && total > 0 ? percent(100) : "N/D"}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : <p className="inline-empty" role="status">Este registro de atención no tiene servicios reportados.</p>}
    </section>
  );
}
