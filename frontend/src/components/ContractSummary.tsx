import { ArrowLeft, ArrowRight, BedDouble, Layers, Wallet } from "lucide-react";
import type { Dashboard, TemporalBasis } from "../api/schema";
import { groupsAheadOfReference, groupsAboveContractedCme, outlierIds } from "../lib/analytics";
import { amount, count, percent, shortDate } from "../lib/format";

export default function ContractSummary({ data, basis, onBack, onNavigate }: {
  data: Dashboard;
  basis: TemporalBasis;
  onBack: () => void;
  onNavigate: (section: string) => void;
}) {
  const { metadata, exposicion: exposure, auditoriaCalidadDatos: audit } = data;
  const reference = data.referenciasTemporales[basis];
  const ahead = groupsAheadOfReference(data.agrupadores, reference?.avanceReferenciaPct);
  const aboveCme = groupsAboveContractedCme(data.agrupadores);
  const outliers = outlierIds(data.episodios);
  const receivedAt = new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium", timeStyle: "medium", timeZone: "America/Bogota",
  }).format(new Date(metadata.consultaRecibidaEn));
  const findings = [
    {
      title: reference
        ? `${count(ahead.length)} ${ahead.length === 1 ? "categoría de atención supera" : "categorías de atención superan"} la referencia del período`
        : "La referencia del período no está disponible",
      detail: reference
        ? `Se señalan las categorías cuya facturación supera el ${percent(reference.avanceReferenciaPct)} de su límite. Esta referencia depende de los días consultados. Confirma el período de esos límites antes de interpretar la comparación.`
        : data.referenciasTemporales.motivoCalendario,
      action: "Ver ejecución presupuestal", section: "ejecucion-presupuestal",
    },
    {
      title: `${count(aboveCme.length)} ${aboveCme.length === 1 ? "categoría de atención con" : "categorías de atención con"} facturación promedio mayor que la referencia contratada`,
      detail: "Compara lo facturado en promedio por registro de atención con el valor contratado de referencia (CME). Este promedio mide facturación, no el costo de prestar la atención.",
      action: "Ver facturación promedio", section: "facturacion-promedio",
    },
    {
      title: `${count(outliers.size)} ${outliers.size === 1 ? "registro" : "registros"} de atención con facturación inusual`,
      detail: "Señala valores altos frente a otros registros de la misma categoría, con al menos cuatro valores disponibles para comparar. Revisa sus servicios: un valor inusual no implica un error.",
      action: "Ver registros señalados", section: "estancia-facturacion",
    },
    {
      title: `Líneas de servicios con identificador repetido: ${count(audit.serviciosConIdDuplicado)}`,
      detail: `Valor asociado: ${amount(audit.montoInfladoPorDuplicidad)}. Comprueba si las repeticiones corresponden a servicios duplicados antes de ajustar la facturación.`,
      action: "Revisar identificadores", section: "auditoria",
    },
    {
      title: `Líneas de servicios facturadas en cero: ${count(audit.serviciosFacturadosEnCero)}`,
      detail: `Valor potencial: ${amount(audit.lucroCesantePorServiciosEnCero)}, calculado como cantidad por valor unitario. Revisa por qué se registró el total en cero; este importe no confirma un cobro pendiente.`,
      action: "Revisar valores en cero", section: "auditoria",
    },
  ];

  return (
    <section className="contract-summary" aria-labelledby="contract-summary-title">
      <button className="text-button back-contracts" onClick={onBack}><ArrowLeft size={16} />Volver al tablero</button>
      <div className="page-heading">
        <div>
          <div className="eyebrow"><span className="blue-dot" />LECTURA DEL CONTRATO</div>
          <h1 id="contract-summary-title" tabIndex={-1}>Resumen del contrato</h1>
          <p>Consulta la facturación, el acostado reportado y los puntos que conviene revisar. Son los mismos datos del tablero.</p>
        </div>
      </div>
      <div className="card summary-context">
        <span className="contract-code">CONTRATO {metadata.codigoContrato}</span>
        <h2>{metadata.nombreContrato || "Contrato sin nombre reportado"}</h2>
        <p>{shortDate(metadata.fechaInicio)} — {shortDate(metadata.fechaFinal)} </p>
        <p>Consulta recibida el <time dateTime={metadata.consultaRecibidaEn}>{receivedAt}</time> (hora de Bogotá).</p>
        <p className="muted">Esta fecha indica cuándo se recibió la información de Eklipse, no cuándo se actualizaron sus datos.</p>
      </div>

      <div className="kpi-grid summary-kpis">
        <article className="card kpi">
          <div className="kpi-label"><Wallet size={17} /><h3>Facturación reportada</h3></div>
          <strong className="kpi-value">{amount(data.conciliacionNiveles.contratoAgrupadores.cabecera)}</strong>
          <span className="kpi-note">Registros de atención: {count(data.kpisGlobales.totalEpisodiosAtendidos)} · Servicios registrados: {count(audit.totalServiciosAnalizados)}. Facturar no confirma que se haya recibido el pago.</span>
        </article>
        <article className="card kpi">
          <div className="kpi-label"><BedDouble size={17} /><h3>Acostado reportado</h3></div>
          <strong className="kpi-value">{amount(exposure.totalAcostado)}</strong>
          <span className="kpi-note">Registros de ingreso: {count(exposure.registrosAcostado)}. Abre el detalle para consultar sus servicios e importes.</span>
        </article>
        <article className="card kpi">
          <div className="kpi-label"><Layers size={17} /><h3>Total combinado reportado</h3></div>
          <strong className="kpi-value">{amount(exposure.totalCombinado)}</strong>
          <span className="kpi-note">{exposure.estado === "solapamiento"
            ? "No se muestra la suma porque hay ingresos incluidos tanto en facturación como en acostado. Así se evita contarlos dos veces."
            : exposure.estado === "no_disponible"
              ? "Faltan datos para sumar facturación y acostado."
              : "Suma de facturación y acostado. Falta confirmar que ambos valores correspondan al mismo período."}</span>
        </article>
      </div>

      <div className="summary-notice" role="note" aria-labelledby="summary-note-title">
        <h2 id="summary-note-title">Ten en cuenta al leer el resumen</h2>
        <p><strong>Presupuesto:</strong> está pendiente confirmar el período que cubre este valor. Hasta entonces, el porcentaje mostrado no debe interpretarse como ejecución mensual.</p>
        <p><strong>Acostado:</strong> las fechas de los cargos no están disponibles. El total mostrado puede incluir valores fuera del período seleccionado.</p>
      </div>

      <section className="summary-findings" aria-labelledby="summary-findings-title">
        <div className="section-heading"><div><span className="eyebrow">PUNTOS DE REVISIÓN</span><h2 id="summary-findings-title">Dónde empezar la revisión</h2></div></div>
        <div className="card">
          {findings.map((finding) => (
            <article className="summary-finding" key={finding.section + finding.action}>
              <div><h3>{finding.title}</h3><p>{finding.detail}</p></div>
              <button className="button secondary" onClick={() => onNavigate(finding.section)}>{finding.action}<ArrowRight size={15} /></button>
            </article>
          ))}
        </div>
      </section>

      <details className="card disclosure summary-budget">
        <summary>Ver presupuesto y saldo calculado</summary>
        <dl className="financial-facts">
          <div><dt>Presupuesto reportado</dt><dd>{amount(data.resumenFinanciero.presupuestoContractualReportado)}</dd></div>
          <div><dt>Total de límites por categoría</dt><dd>{amount(data.resumenFinanciero.sumaLimitesAgrupadores)}</dd></div>
          <div><dt>% facturado del presupuesto</dt><dd>{percent(data.resumenFinanciero.ejecucionContractualPct)}</dd></div>
          <div><dt>Saldo presupuestal calculado</dt><dd>{amount(exposure.disponibilidadCalculada)}</dd></div>
        </dl>
        <p>Se obtiene al restar al presupuesto la facturación y el acostado. Es un saldo frente al presupuesto; no indica dinero en caja ni ganancia.</p>
      </details>
      <div className="summary-detail-actions">
        <button className="button secondary" onClick={() => onNavigate("episodios")}>Ver registros de atención<ArrowRight size={15} /></button>
        <button className="button secondary" onClick={() => onNavigate("acostado")}>Ver detalle de acostado<ArrowRight size={15} /></button>
      </div>
    </section>
  );
}
