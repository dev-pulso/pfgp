import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  ArrowLeft,
  Building2,
  BedDouble,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  CircleHelp,
  FileSearch,
  FilePlus2,
  Layers,
  LayoutDashboard,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  TriangleAlert,
} from "lucide-react";
import { useDashboard, useContracts } from "./hooks/useDashboard";
import { useAppRoute } from "./hooks/useAppRoute";
import { DashboardError } from "./api/dashboard";
import type { Episode, Group, TemporalBasis } from "./api/schema";
import { groupKey } from "./lib/analytics";
import {
  currentRange,
  count,
  percent,
  shortDate,
  validRange,
} from "./lib/format";
import { exportSummary } from "./lib/export";
import KpiCards from "./components/KpiCards";
import ChartBoundary from "./components/ChartBoundary";
import GroupPerformance from "./components/GroupPerformance";
import EpisodesTable from "./components/EpisodesTable";
import { PatientDrillDownModal } from "./components/PatientDrillDownModal";
import ContractsPanel from "./components/ContractsPanel";
import ContractRegistration from "./components/ContractRegistration";
import ContractSummary from "./components/ContractSummary";

const Charts = lazy(() => import("./components/Charts"));
const AcostadoPanel = lazy(() => import("./components/AcostadoPanel"));
const receivedDate = new Intl.DateTimeFormat("es-CO", {
  day: "numeric", month: "short", year: "numeric", timeZone: "America/Bogota",
});
const detailNavigation = [
  { id: "agrupadores", name: "Desempeño por agrupador", compact: "Agrupador", icon: Layers },
  { id: "resumen", name: "Visión ejecutiva", compact: "Visión", icon: LayoutDashboard },
  { id: "analisis", name: "Análisis financiero", compact: "Análisis", icon: ChartNoAxesCombined },
  { id: "acostado", name: "Acostado", compact: "Acostado", icon: BedDouble },
];

type ReturnPoint = { scrollY: number; focus: HTMLElement | null; section?: string };

function restorePosition(previous: ReturnPoint) {
  if (previous.section) {
    const section = document.getElementById(previous.section);
    section?.scrollIntoView({ behavior: "instant" });
    const heading = section?.querySelector<HTMLElement>("h2, h3");
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
  } else {
    window.scrollTo({ top: previous.scrollY, behavior: "instant" });
    previous.focus?.focus({ preventScroll: true });
  }
}

function Skeleton() {
  return (
    <div
      role="status"
      aria-label="Consultando informe"
      className="skeleton-layout"
    >
      <span className="sr-only">
        Consultando Eklipse. Preparando el informe.
      </span>
      <div className="skeleton skeleton-banner" />
      <div className="skeleton-kpis">
        {Array.from({ length: 5 }, (_, i) => (
          <div className="skeleton" key={i} />
        ))}
      </div>
      <div className="charts-grid">
        <div className="skeleton skeleton-chart" />
        <div className="skeleton skeleton-chart" />
      </div>
    </div>
  );
}

export default function App() {
  const route = useAppRoute();
  const isRegistering = route === "new-contract";
  const [hasOpenedRegistration, setHasOpenedRegistration] = useState(isRegistering);
  const queryClient = useQueryClient();
  const [range, setRange] = useState(() => currentRange());
  const [draft, setDraft] = useState(range);
  const [dateError, setDateError] = useState("");
  const [dark, setDark] = useState(() => {
    try {
      return (
        localStorage.getItem("pfgp-theme") === "dark" ||
        (!localStorage.getItem("pfgp-theme") &&
          matchMedia("(prefers-color-scheme: dark)").matches)
      );
    } catch {
      return false;
    }
  });
  const [active, setActive] = useState("contratos");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [episode, setEpisode] = useState<(Pick<Episode, "consecutivoIngreso"> & { patientName?: string }) | null>(null);
  const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null);
  const [exported, setExported] = useState(false);
  const [basis, setBasis] = useState<TemporalBasis>("dias30");
  const catalogReturn = useRef<ReturnPoint | null>(null);
  const dashboardReturn = useRef<ReturnPoint | null>(null);
  const previousRoute = useRef(route);
  const contractsQuery = useContracts(range, !isRegistering);
  const dashboardQuery = useDashboard(range, selectedId, contractsQuery.data?.corteId, !isRegistering && !contractsQuery.isFetching);
  const query = selectedId === null || contractsQuery.isFetching || contractsQuery.isError ? contractsQuery : dashboardQuery;
  const data = selectedId === null || contractsQuery.isFetching || contractsQuery.isError ||
    dashboardQuery.data?.metadata.corteId !== contractsQuery.data?.corteId ? undefined : dashboardQuery.data;
  const reference = data?.referenciasTemporales[basis];
  const isSummary = route === "contract-summary" && selectedId !== null;
  const selectedGroup = data?.agrupadores.find(group => groupKey(group) === selectedGroupKey);
  const patientGroup = route === "group-patients" ? selectedGroup : undefined;
  const navigation = [
    { id: "contratos", name: "Contratos", compact: "Contratos", icon: FileSearch },
    { id: "nuevo-contrato", name: "Agregar contrato", compact: "Agregar", icon: FilePlus2 },
    ...(selectedId === null || isRegistering ? [] : detailNavigation),
  ];
  const activeNavigation = isRegistering ? "nuevo-contrato" : active;
  const dirty = draft.inicio !== range.inicio || draft.final !== range.final;
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    try {
      localStorage.setItem("pfgp-theme", dark ? "dark" : "light");
    } catch {
      /* Tema en memoria si el navegador bloquea almacenamiento. */
    }
  }, [dark]);
  useEffect(() => {
    setEpisode(null);
    setExported(false);
    if (data && !data.referenciasTemporales.calendario) setBasis("dias30");
  }, [data, selectedId]);
  useLayoutEffect(() => {
    if (selectedId !== null) document.getElementById("contract-title")?.focus({ preventScroll: true });
  }, [selectedId]);
  useEffect(() => {
    if (!isRegistering) return;
    setHasOpenedRegistration(true);
    setEpisode(null);
    setExported(false);
    void queryClient.cancelQueries({ predicate: (item) => item.queryKey[0] === "pfgp-contracts" || item.queryKey[0] === "pfgp-dashboard" || item.queryKey[0] === "pfgp-acostado" });
  }, [isRegistering, queryClient]);
  useEffect(() => {
    if (isRegistering || isSummary || patientGroup) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
      },
      { rootMargin: "-10% 0px -65% 0px" },
    );
    navigation.forEach((n) => {
      const element = document.getElementById(n.id);
      if (element) observer.observe(element);
    });
    return () => observer.disconnect();
  }, [data, selectedId, contractsQuery.data, isRegistering, isSummary, patientGroup]);
  useLayoutEffect(() => {
    const from = previousRoute.current;
    previousRoute.current = route;
    if (isRegistering) return;
    // Los alias y la selección solo existen en el corte abierto en esta pestaña.
    if ((route === "group-patients" && !selectedGroupKey) ||
        (route === "contract-summary" && selectedId === null)) {
      window.location.replace("#/contratos");
      return;
    }
    setEpisode(null);
    if (isSummary || patientGroup) {
      window.scrollTo({ top: 0, behavior: "instant" });
      const titleId = isSummary ? "contract-summary-title" : "pacientes-title";
      document.getElementById(titleId)?.focus({ preventScroll: true });
    } else if (route === "dashboard" && (from === "group-patients" || from === "contract-summary") && dashboardReturn.current) {
      restorePosition(dashboardReturn.current);
      dashboardReturn.current.section = undefined;
    } else if (route === "dashboard" && selectedId === null && catalogReturn.current) {
      restorePosition(catalogReturn.current);
      catalogReturn.current = null;
    }
  }, [route, isSummary, isRegistering, patientGroup, selectedId, selectedGroupKey]);
  function openSummary() {
    dashboardReturn.current = {
      scrollY: window.scrollY,
      focus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    };
    setEpisode(null);
    window.location.hash = "/contratos/resumen";
  }
  function returnToDashboard(section?: string) {
    if (section) setActive(section);
    if (dashboardReturn.current) {
      dashboardReturn.current.section = section;
      window.history.back();
    } else {
      const destination = section ?? "agrupadores";
      dashboardReturn.current = { scrollY: 0, focus: null, section: destination };
      window.location.hash = destination;
    }
  }
  function clearSelection() {
    setEpisode(null);
    setSelectedGroupKey(null);
    dashboardReturn.current = null;
  }
  function openContract(id: number, trigger: HTMLButtonElement) {
    clearSelection();
    catalogReturn.current = { scrollY: window.scrollY, focus: trigger };
    setSelectedId(id);
    setActive("agrupadores");
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function openGroup(group: Group, trigger: HTMLButtonElement) {
    dashboardReturn.current = { scrollY: window.scrollY, focus: trigger };
    setSelectedGroupKey(groupKey(group));
    setActive("agrupadores");
    window.location.hash = "/contratos/pacientes";
  }
  function backToContracts() {
    clearSelection();
    setSelectedId(null);
    setActive("contratos");
    if (route !== "dashboard") window.location.hash = "/contratos";
    if (!catalogReturn.current) window.scrollTo({ top: 0, behavior: "instant" });
  }
  function navigate(id: string) {
    if (id === "contratos") {
      backToContracts();
      return;
    }
    if (isSummary || patientGroup) {
      returnToDashboard(patientGroup && id === "agrupadores" ? undefined : id);
      return;
    }
    setActive(id);
    document.getElementById(id)?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  function refresh() {
    clearSelection();
    if (route === "group-patients") window.location.hash = "/contratos";
    if (selectedId !== null) setActive("agrupadores");
    void contractsQuery.refetch();
  }

  const isCatalog = selectedId === null && !isRegistering;
  const periodForm = (
    <div className={isCatalog ? "filter-card portfolio-period" : "card filter-card"}>
      <form
        aria-labelledby="analysis-period-title"
        onSubmit={(e) => {
          e.preventDefault();
          if (!validRange(draft.inicio, draft.final)) {
            setDateError(
              "Selecciona fechas válidas; el inicio debe ser anterior o igual al final.",
            );
            return;
          }
          setDateError("");
          setEpisode(null);
          if (dirty) {
            catalogReturn.current = null;
            backToContracts();
            setRange({ ...draft });
          }
        }}
      >
        <div className="filter-caption">
          <CalendarDays size={20} />
          <div>
            <strong id="analysis-period-title">Período de análisis</strong>
            {data && <span>{shortDate(range.inicio)} – {shortDate(range.final)}</span>}
          </div>
        </div>
        <label>
          Fecha inicial
          <input
            type="date"
            required
            value={draft.inicio}
            aria-invalid={!!dateError}
            aria-describedby={dateError ? "date-error" : undefined}
            onChange={(e) =>
              setDraft({ ...draft, inicio: e.target.value })
            }
          />
        </label>
        <span className="date-arrow">
          <ArrowRight size={16} />
        </span>
        <label>
          Fecha final
          <input
            type="date"
            required
            value={draft.final}
            aria-invalid={!!dateError}
            aria-describedby={dateError ? "date-error" : undefined}
            onChange={(e) =>
              setDraft({ ...draft, final: e.target.value })
            }
          />
        </label>
        <button type="submit" className="button primary" disabled={!dirty}>
          <span>{dirty ? "Aplicar período" : "Consultar"}</span>
          <ArrowRight size={16} />
        </button>
      </form>
      {dateError && (
        <p id="date-error" className="form-error" role="alert">
          {dateError}
        </p>
      )}
      {dirty && (
        <p className="filter-notice" role="status">
          Hay fechas sin aplicar. Pulsa «Aplicar período» para actualizar el informe.
        </p>
      )}
    </div>
  );

  return (
    <div className={isCatalog ? "app-shell portfolio-view" : "app-shell"}>
      <a href="#main-content" className="skip-link" onClick={(event) => {
        event.preventDefault();
        document.getElementById("main-content")?.focus();
      }}>
        Saltar al contenido
      </a>
      <aside className="sidebar">
        <a
          className="brand"
          href="#contratos"
          aria-label="Grupo Clínica Médicos, inicio"
          onClick={(e) => {
            e.preventDefault();
            backToContracts();
          }}
        >
          <span className="brand-symbol">
            <Building2 size={25} strokeWidth={1.6} />
          </span>
          <span>
            Grupo Clínica<strong>Médicos</strong>
          </span>
        </a>
        <div className="workspace-label">INTELIGENCIA FINANCIERA</div>
        <nav aria-label="Navegación principal">
          {navigation.map(({ id, name, compact, icon: Icon }) => (
            <a
              key={id}
              aria-label={name}
              title={name}
              href={id === "nuevo-contrato" ? "#/contratos/nuevo" : `#${id}`}
              className={!isSummary && activeNavigation === id ? "nav-item active" : "nav-item"}
              aria-current={!isSummary && activeNavigation === id ? "page" : undefined}
              onClick={(e) => {
                if (id === "nuevo-contrato") return;
                e.preventDefault();
                navigate(id);
              }}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span className="nav-label">{name}</span>
              <span className="nav-compact">{compact}</span>
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="platform-label">
            <Activity size={19} />
            <strong>Eklipse</strong>
            <span>PFGP</span>
          </div>
          <p>Pago Fijo Global Prospectivo</p>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          {isCatalog ? periodForm : (
            <nav className="breadcrumb" aria-label="Ruta de navegación">
              <span>Contratos PFGP</span>
              <ChevronRight size={14} />
              {patientGroup && data ? (
                <>
                  <button className="text-button" onClick={() => returnToDashboard()}>
                    Contrato {data.metadata.codigoContrato}
                  </button>
                  <ChevronRight size={14} />
                  <strong aria-current="page">{patientGroup.nombre} · Pacientes</strong>
                </>
              ) : (
                <strong>{isSummary ? "Resumen del contrato" : navigation.find((n) => n.id === activeNavigation)?.name}</strong>
              )}
            </nav>
          )}
          <div className="topbar-tools">
            {isCatalog && contractsQuery.data && !contractsQuery.isError && (
              <button className="text-button refresh-cut" disabled={contractsQuery.isFetching} onClick={refresh}>
                <RefreshCw size={14} className={contractsQuery.isFetching ? "spinning" : ""} />
                {contractsQuery.isFetching ? "Actualizando corte…" : "Actualizar corte"}
              </button>
            )}
            <span className="privacy-label">
              <ShieldCheck size={15} />
              Vista ejecutiva protegida
            </span>
            <button
              className="icon-button theme-button"
              aria-label={dark ? "Activar modo claro" : "Activar modo oscuro"}
              onClick={() => setDark((v) => !v)}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          {(isRegistering || hasOpenedRegistration) && (
            <div hidden={!isRegistering}><ContractRegistration onReturn={backToContracts} /></div>
          )}
          <div hidden={isRegistering}>
            {isSummary && (
              data && !query.isError ? (
                <ContractSummary data={data} basis={basis} onBack={() => returnToDashboard()} onNavigate={returnToDashboard} />
              ) : (
                <div className="card state-card" role="status">
                  <h1>Resumen no disponible</h1>
                  <p>Vuelve al tablero para revisar el estado de la consulta.</p>
                  <button className="button secondary" onClick={() => returnToDashboard()}>Volver al tablero</button>
                </div>
              )
            )}
            <div hidden={isSummary}>
              {selectedId !== null && (
                <div className="contract-links">
                  {patientGroup && (
                    <button className="text-button" onClick={() => returnToDashboard()}>
                      <ArrowLeft size={16} />Volver a agrupadores
                    </button>
                  )}
                  <button className="text-button" onClick={backToContracts}>
                    <ArrowLeft size={16} />Volver a contratos
                  </button>
                  {data && !query.isError && (
                    <button className="text-button refresh-cut" disabled={query.isFetching} onClick={refresh}>
                      <RefreshCw size={14} className={query.isFetching ? "spinning" : ""} />
                      {query.isFetching ? "Actualizando corte…" : "Actualizar corte"}
                    </button>
                  )}
                </div>
              )}
              <section id={selectedId === null ? "contratos" : "contrato"} className="section-anchor">
                {selectedId === null ? (
                  <div className="page-heading portfolio-heading">
                    <div>
                      <div className="eyebrow">CONTROL DE CONTRATOS · PGP</div>
                      <h1>Vista ejecutiva de facturado</h1>
                      <p>Seguimiento financiero de contratos, brechas y avance de ejecución.</p>
                    </div>
                    {contractsQuery.data && !contractsQuery.isError && (
                      <div className="portfolio-update">
                        <span className="eyebrow">Actualización</span>
                        <time dateTime={contractsQuery.data.consultaRecibidaEn}>
                          {receivedDate.format(new Date(contractsQuery.data.consultaRecibidaEn))}
                        </time>
                        <span>Consulta recibida de Eklipse</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="page-heading contract-heading">
                    <div>
                      <span className="eyebrow contract-code">
                        {data ? `CONTRATO ${data.metadata.codigoContrato || "SIN CÓDIGO"}` : "CONTRATO PFGP"}
                      </span>
                      <h1 tabIndex={-1} id="contract-title">
                        {data ? data.metadata.nombreContrato || "Contrato sin nombre reportado" : "Detalle del contrato"}
                      </h1>
                    </div>
                    {!patientGroup && (
                      <div className="page-actions">
                        <button className="button secondary" disabled={!data || query.isFetching || query.isError} onClick={openSummary}>
                          <LayoutDashboard size={16} />Ver resumen
                        </button>
                        <button
                          className="button secondary export-button"
                          disabled={!data || query.isFetching || query.isError}
                          onClick={() => {
                            if (data) {
                              exportSummary(data, basis);
                              setExported(true);
                            }
                          }}
                        >
                          <ArrowDownToLine size={16} />Exportar resumen
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {selectedId !== null && periodForm}
                <span className="sr-only" role="status">
                  {exported
                    ? "Resumen de agrupadores exportado. No incluye registros de atención."
                    : ""}
                </span>
                {(query.isPending || contractsQuery.isFetching) && <Skeleton />}
                {query.isError && (
                  <div className="card state-card" role="alert">
                    {query.error instanceof DashboardError &&
                    query.error.kind === "empty" ? (
                      <CalendarDays size={32} />
                    ) : (
                      <TriangleAlert size={32} />
                    )}
                    <h2>
                      {query.error instanceof DashboardError &&
                      query.error.kind === "empty"
                        ? selectedId === null
                          ? "Este período aún no tiene datos"
                          : "No hay datos para este contrato"
                        : "No pudimos preparar el informe"}
                    </h2>
                    <p>
                      {query.error instanceof DashboardError
                        ? query.error.message
                        : "Ocurrió un error al consultar el informe. Vuelve a intentarlo."}
                    </p>
                    <button className="button secondary" onClick={refresh}>
                      <RefreshCw size={16} />
                      {query.error instanceof DashboardError && query.error.kind === "stale" ? "Actualizar corte" : "Volver a consultar"}
                    </button>
                  </div>
                )}
                {contractsQuery.data && !contractsQuery.isError && (
                  <div hidden={selectedId !== null}>
                    <ContractsPanel
                      key={`${range.inicio}-${range.final}`}
                      catalog={contractsQuery.data}
                      onSelect={openContract}
                      active={isCatalog}
                      dark={dark}
                      refreshing={contractsQuery.isFetching}
                    />
                  </div>
                )}
              </section>
              {data && !query.isError && (
                <>
                  {selectedGroup && (
                    <EpisodesTable
                      key={`${data.metadata.corteId}-${groupKey(selectedGroup)}`}
                      active={!!patientGroup}
                      group={selectedGroup}
                      metadata={data.metadata}
                      episodes={data.episodios}
                      onRefresh={refresh}
                      onSelect={({ consecutivoIngreso }, patientName) => setEpisode({ consecutivoIngreso, patientName })}
                    />
                  )}
                  <div hidden={!!patientGroup}>
                    <GroupPerformance
                      key={`${selectedId}-${data.metadata.corteId}`}
                      data={data}
                      onSelect={openGroup}
                    />
                    <section id="resumen" className="section-anchor" aria-labelledby="executive-title">
                      <div className="section-heading">
                        <div>
                          <span className="eyebrow">CONTRATO COMPLETO</span>
                          <h2 id="executive-title">Visión ejecutiva</h2>
                        </div>
                      </div>
                      <div className="temporal-toolbar">
                        <fieldset className="temporal-selector">
                          <legend>Referencia temporal</legend>
                          {(["dias30", "calendario"] as const).map((value) => (
                            <label key={value}>
                              <input type="radio" name="referencia-temporal" value={value} checked={basis === value}
                                disabled={value === "calendario" && data.referenciasTemporales.calendario === null}
                                onChange={() => { setBasis(value); setExported(false); }} />
                              {value === "dias30" ? "30 días" : "Mes calendario"}
                            </label>
                          ))}
                        </fieldset>
                        {data.referenciasTemporales.motivoCalendario && <p>{data.referenciasTemporales.motivoCalendario}</p>}
                        <div className="cut-progress">
                          <div>
                            <span>Avance de referencia</span>
                            <strong>
                              {percent(reference?.avanceReferenciaPct ?? null)}
                            </strong>
                          </div>
                          <div
                            className="meter"
                            role="progressbar"
                            aria-label={`Días consultados sobre referencia ${basis === "dias30" ? "de 30 días" : "calendario"}`}
                            aria-valuenow={Math.max(
                              0,
                              Math.min(100, reference?.avanceReferenciaPct ?? 0),
                            )}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuetext={percent(
                              reference?.avanceReferenciaPct ?? null,
                            )}
                          >
                            <span
                              style={{
                                width: `${Math.max(0, Math.min(100, reference?.avanceReferenciaPct ?? 0))}%`,
                              }}
                            />
                          </div>
                          <small>{reference ? `Días consultados / ${count(reference.diasReferencia)} · referencia temporal` : "Referencia calendario no disponible"}</small>
                        </div>
                      </div>
                      <KpiCards data={data} basis={basis} />
                    </section>
                    <ChartBoundary key={`${selectedId}-${query.dataUpdatedAt}`}>
                      <Suspense
                        fallback={
                          <div
                            className="skeleton skeleton-chart"
                            role="status"
                            aria-label="Cargando gráficos"
                          />
                        }
                      >
                        <Charts data={data} dark={dark} onSelect={setEpisode} basis={basis} />
                      </Suspense>
                    </ChartBoundary>
                    <section id="acostado" className="section-anchor" aria-labelledby="acostado-title">
                      <Suspense fallback={<p role="status">Preparando la vista de Acostado…</p>}>
                        <AcostadoPanel
                          key={`acostado-${selectedId}-${data.metadata.corteId}`}
                          range={range}
                          idContrato={data.metadata.idContrato}
                          corteId={data.metadata.corteId}
                        />
                      </Suspense>
                    </section>
                    <details id="metodologia" className="card methodology">
                      <summary>
                        <CircleHelp size={18} />
                        <span>Cómo interpretar este informe</span>
                      </summary>
                      <div>
                        <p>
                          Los importes se expresan en pesos colombianos (COP). El detalle de
                          cada atención incluye los servicios y el total de sus cargos.
                        </p>
                        <p>
                          La ejecución de los agrupadores compara la facturación de sus cabeceras con
                          sus límites. La ejecución contractual usa la facturación y el presupuesto
                          reportados para el contrato completo.
                        </p>
                        <p>
                          La facturación normalizada divide el facturado entre los días
                          consultados y lo multiplica por 30 o por los días del mes.
                          La referencia calendario solo está disponible dentro de un
                          mismo mes.
                        </p>
                        <p>
                          La recuperación corresponde al importe registrado en el contrato.
                          Para comprobar el recaudo efectivo, consulta los registros de pago.
                        </p>
                        <p>
                          El Pareto compara cada servicio con el valor bruto de todos los
                          servicios. La concentración compara el facturado de los registros de atención.
                        </p>
                      </div>
                    </details>
                  </div>
                </>
              )}
            </div>
          </div>
          <footer className="page-footer">
            <span>
              Grupo Clínica Médicos <span className="footer-separator">/</span>{" "}
              Inteligencia financiera
            </span>
          </footer>
        </main>
      </div>
      {!isRegistering && episode && data && !query.isError && (
        <PatientDrillDownModal
          key={`${selectedId}-${episode.consecutivoIngreso}-${data.metadata.corteId}`}
          consecutivoIngreso={episode.consecutivoIngreso}
          patientName={patientGroup ? episode.patientName : undefined}
          codigoContrato={data.metadata.codigoContrato}
          onClose={() => setEpisode(null)}
          fechaInicio={range.inicio}
          fechaFinal={range.final}
          centroId={99}
          idContrato={data.metadata.idContrato}
          revision={data.metadata.revision}
          corteId={data.metadata.corteId}
        />
      )}
    </div>
  );
}
