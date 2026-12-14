import ReactEChartsCore from "echarts-for-react/esm/core";
import * as echarts from "echarts/core";
import { BarChart } from "echarts/charts";
import { AriaComponent, GridComponent, TooltipComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts";
import type { PortfolioRow } from "../lib/portfolio";
import { amount } from "../lib/format";

echarts.use([BarChart, GridComponent, TooltipComponent, AriaComponent, SVGRenderer]);

const series = [
  { key: "billed", name: "Facturado", color: "#4c74eb" },
  { key: "contracted", name: "Contratado", color: "#c6d0e1" },
] as const;
const decimal = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function compact(value: number | null) {
  if (value == null) return "";
  if (Math.abs(value) >= 1e9) return `$${decimal.format(value / 1e9)}B`;
  if (Math.abs(value) >= 1e6) return `$${decimal.format(value / 1e6)}M`;
  if (Math.abs(value) >= 1e3) return `$${Math.round(value / 1e3)}K`;
  return amount(value);
}

export default function PortfolioChart({ rows, dark }: { rows: PortfolioRow[]; dark: boolean }) {
  const text = dark ? "#bcc7d8" : "#637088";
  const guide = dark ? "#393941" : "#edf0f5";
  let min = 0, max = 0;
  for (const row of rows) {
    for (const value of [row.billed, row.contracted]) {
      if (value == null) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  const option: EChartsOption = {
    animation: false,
    backgroundColor: "transparent",
    aria: {
      enabled: true,
      label: { description: "Comparación por contrato. La tabla de contratos contiene los importes completos en pesos colombianos." },
    },
    textStyle: { fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" },
    grid: { left: 4, right: 4, top: 20, bottom: 26 },
    xAxis: {
      type: "category",
      data: rows.map(({ contract }) => contract.codigoContrato || "Sin código"),
      axisTick: { show: false },
      axisLine: { onZero: false, lineStyle: { color: dark ? "#484851" : "#e6eaf1" } },
      axisLabel: { interval: 0, margin: 9, color: text, fontSize: 11, width: 144, overflow: "truncate" },
    },
    yAxis: {
      type: "value",
      min,
      max: max === min ? 1 : max,
      interval: (max - min || 1) / 3,
      axisLabel: { show: false },
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { showMinLine: false, lineStyle: { color: guide, type: [3, 3] } },
    },
    tooltip: {
      trigger: "axis",
      confine: true,
      axisPointer: { type: "shadow", shadowStyle: { color: dark ? "#ffffff09" : "#4c74eb09" } },
      backgroundColor: dark ? "#25252a" : "#fff",
      borderColor: guide,
      textStyle: { color: dark ? "#f5f5f7" : "#1d1d1f", fontSize: 12 },
      extraCssText: "max-width: 245px; white-space: normal; overflow-wrap: anywhere;",
      formatter(params) {
        const item = Array.isArray(params) ? params[0] : params;
        const row = item && rows[item.dataIndex];
        if (!row) return "";
        const { codigoContrato, nombreContrato } = row.contract;
        return [
          `<b>Contrato ${echarts.format.encodeHTML(codigoContrato || "sin código")}</b>`,
          echarts.format.encodeHTML(nombreContrato),
          ...series.map(({ name, key }) => `${name} · ${amount(row[key])}`),
        ].join("<br/>");
      },
    },
    series: series.map(({ name, key, color }) => ({
      type: "bar" as const,
      name,
      data: rows.map((row) => row[key]),
      barMaxWidth: 44,
      barGap: "20%",
      itemStyle: { color, borderRadius: [5, 5, 0, 0] },
      label: {
        show: true,
        position: "top" as const,
        distance: 4,
        color: key === "billed" ? (dark ? "#99bdff" : "#4169c9") : text,
        fontSize: 10,
        formatter: ({ dataIndex }: { dataIndex: number }) => compact(rows[dataIndex][key]),
      },
    })),
  };

  return (
    <div className="portfolio-chart">
      <div className="portfolio-legend" aria-hidden>
        {series.map(({ name, color }) => (
          <span key={name}>
            <span style={{ background: color }} />
            {name}
          </span>
        ))}
      </div>
      <div className="portfolio-chart-scroll" role="region" aria-label="Facturado y contratado por contrato" aria-details="contracts-table" tabIndex={0}>
        <ReactEChartsCore
          echarts={echarts}
          option={option}
          notMerge
          opts={{ renderer: "svg" }}
          style={{ height: "100%", minWidth: 150 * rows.length }}
        />
      </div>
    </div>
  );
}
