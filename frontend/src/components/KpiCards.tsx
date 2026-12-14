import { Activity, Coins, Gauge, Layers, Pill, Wallet } from "lucide-react";
import type { Dashboard, TemporalBasis } from "../api/schema";
import { amount, count, percent, residualAmount } from "../lib/format";

export default function KpiCards({ data, basis }: { data: Dashboard; basis: TemporalBasis }) {
  const k = data.kpisGlobales;
  const f = data.resumenFinanciero;
  const e = data.exposicion;
  const facturado = data.conciliacionNiveles.contratoAgrupadores.cabecera;
  const reference = data.referenciasTemporales[basis];
  return (
    <>
      <div className="kpi-grid executive-kpis">
        <article className="card kpi kpi-billing">
          <div className="kpi-label"><Wallet size={17} /><h3>Facturación del contrato</h3></div>
          <strong className="kpi-value">{amount(facturado)}</strong>
          <span className="kpi-note">{count(k.totalEpisodiosAtendidos)} registros de atención · {count(data.auditoriaCalidadDatos.totalServiciosAnalizados)} servicios</span>
        </article>
        <article className="card kpi">
          <div className="kpi-label"><Wallet size={17} /><h3>Presupuesto reportado</h3></div>
          <strong className="kpi-value compact">{amount(f.presupuestoContractualReportado)}</strong>
        </article>
        <article className="card kpi">
          <div className="kpi-label"><Gauge size={17} /><h3>Ejecución contractual</h3></div>
          <strong className="kpi-value">{percent(f.ejecucionContractualPct)}</strong>
          <span className={`badge ${f.ejecucionContractualPct == null ? "neutral" : f.ejecucionContractualPct > 100 ? "danger" : "neutral"}`}>
            {f.ejecucionContractualPct == null ? "Sin base de cálculo" : f.ejecucionContractualPct > 100 ? "Supera el presupuesto reportado" : "Base: presupuesto reportado"}
          </span>
          <span className="kpi-note">Facturación del contrato / presupuesto reportado</span>
        </article>
        <article className="card kpi">
          <div className="kpi-label"><Layers size={17} /><h3>Valor en acostado</h3></div>
          <strong className="kpi-value compact">{amount(e.totalAcostado)}</strong>
          {e.registrosAcostado != null && <span className="kpi-caption">{count(e.registrosAcostado)} registros de ingreso</span>}
        </article>
        <article className="card kpi">
          <div className="kpi-label"><Wallet size={17} /><h3>Saldo presupuestal calculado</h3></div>
          <strong className={`kpi-value compact ${e.disponibilidadCalculada != null && e.disponibilidadCalculada < 0 ? "integrity-warning" : ""}`}>{amount(e.disponibilidadCalculada)}</strong>
          <span className="kpi-caption">Ejecución combinada: {percent(e.ejecucionCombinadaPct)}</span>
          <span className="kpi-note">Presupuesto − facturado − acostado</span>
        </article>
      </div>
      <div className="card financial-context">
        <div>
          <h3>Facturación normalizada · {basis === "dias30" ? "30 días" : "mes calendario"}</h3>
          <strong>{amount(reference?.facturacionNormalizada ?? null)}</strong>
          <p>{reference ? `Facturado / ${count(data.metadata.diasCorteAnalizados)} días consultados × ${count(reference.diasReferencia)} días de referencia.` : data.referenciasTemporales.motivoCalendario}</p>
        </div>
        <div>
          <h3>Presupuestos diferenciados</h3>
          <dl className="financial-facts">
            <div><dt>Suma de límites de agrupadores</dt><dd>{amount(f.sumaLimitesAgrupadores)}</dd></div>
            <div><dt>Representación del presupuesto</dt><dd>{percent(f.coberturaLimitesPct)}</dd></div>
            <div><dt>Presupuesto reportado − límites</dt><dd>{amount(f.diferenciaPresupuestos)}</dd></div>
          </dl>
        </div>
        <div>
          <h3>Facturado y acostado</h3>
          <dl className="financial-facts">
            <div><dt>Facturado</dt><dd>{residualAmount(facturado)}</dd></div>
            <div><dt>Acostado</dt><dd>{residualAmount(e.totalAcostado)}</dd></div>
            <div><dt>Total combinado</dt><dd>{residualAmount(e.totalCombinado)}</dd></div>
            <div><dt>Disponibilidad reportada</dt><dd>{residualAmount(e.disponibilidadReportada)}</dd></div>
            {e.diferenciaDisponibilidad != null && <div><dt>Diferencia entre disponibilidad calculada y reportada</dt><dd>{residualAmount(e.diferenciaDisponibilidad)}</dd></div>}
          </dl>
          {e.estado === "solapamiento" && <p>{e.ingresosCompartidos === 1 ? "1 ingreso figura" : `${count(e.ingresosCompartidos)} ingresos figuran`} tanto en facturado como en acostado. Se omite la suma para evitar el doble conteo.</p>}
          {e.estado === "no_disponible" && <p>Información insuficiente para calcular el total combinado.</p>}
        </div>
      </div>
      <div className="complementary-kpis">
        <article className="card kpi"><div className="kpi-label"><Coins size={17} /><h3>Recuperación reportada</h3></div><strong>{amount(k.totalRecuperadoCopagos)}</strong><span className="kpi-note">{percent(k.totalFacturadoContrato ? k.tasaRecuperacionPct : null)} del facturado. No acredita recaudo efectivo.</span></article>
        <article className="card kpi"><div className="kpi-label"><Pill size={17} /><h3>Presión de insumos</h3></div><strong>{percent(k.indicePresionInsumosGlobalPct)}</strong><span className="kpi-note">Porcentaje del valor de los servicios que corresponde a insumos y medicamentos.</span></article>
        <article className="card kpi"><div className="kpi-label"><Activity size={17} /><h3>Participación de EVENTOS</h3></div><strong>{amount(data.auditoriaCalidadDatos.gastoHuerfanoAgrupadorEventos)}</strong><span className="kpi-note">{percent(f.participacionEventosPct)} de la facturación del contrato.</span></article>
      </div>
    </>
  );
}
