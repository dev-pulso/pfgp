import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import type { Contracts, Dashboard, PatientDrillDown } from "../src/api/schema";
import { fixture, catalogFixture, drillDownFixture, emptyAcostadoFixture, groupPatientsFixture } from "./fixture";

async function mock(
  page: Page,
  options: {
    status?: number;
    privacy?: boolean;
    empty?: boolean;
    delay?: number;
    contracts?: number;
    patientNames?: Record<number, string>;
    transformCatalog?: (catalog: Contracts) => void;
    transform?: (report: Dashboard) => void;
    transformDetail?: (detail: PatientDrillDown) => void;
  } = {},
) {
  let requests = 0;
  let activeReport: Dashboard | undefined;
  await page.route("**/api/v1/**", async (route) => {
    requests++;
    const url = new URL(route.request().url());
    expect(url.searchParams.get("centroId")).toBe("99");
    if (options.delay) await new Promise((r) => setTimeout(r, options.delay));
    const patients = url.pathname.match(/\/pfgp-analytics\/agrupadores\/(\d+)\/pacientes$/);
    if (patients) {
      expect(route.request().method()).toBe("GET");
      if (!activeReport) throw new Error("Se solicitaron nombres antes de abrir el informe");
      const ordinal = Number(patients[1]);
      expect(activeReport.agrupadores.some(group => group.ordinalAgrupador === ordinal)).toBe(true);
      const json = groupPatientsFixture(activeReport, ordinal, options.patientNames);
      expect(Object.fromEntries(url.searchParams)).toEqual({
        inicio: json.inicio, final: json.final, centroId: "99", idContrato: String(json.idContrato),
        corteId: json.corteId, revision: json.revision,
      });
      await route.fulfill({
        headers: { "X-PFGP-Privacy": "pacientes-v1", "Access-Control-Expose-Headers": "X-PFGP-Privacy" },
        json,
      });
      return;
    }
    const report = fixture(
      url.searchParams.get("inicio")!,
      url.searchParams.get("final")!,
      Number(url.searchParams.get("idContrato") ?? 100),
    );
    report.metadata.corteId = url.searchParams.get("corteId") ?? report.metadata.corteId;
    if (options.empty) {
      report.episodios = [];
      report.agrupadores = [];
      report.paretoCostos = [];
      report.concentracion = { totalFacturadoEpisodios: 0, cantidadEpisodios: 0, cantidadTop10: 0, top10Pct: null, cantidadTopDecil: 0, topDecilPct: null };
      report.paretoUniverso = { totalServicios: 0, valorTotal: 0, porcentajesDisponibles: false, restoTop10: 0 };
      report.conciliacion = { episodiosEvaluables: 0, episodiosConciliados: 0, episodiosConDiferencia: 0, episodiosNoEvaluables: 0, porcentajeConciliadoPct: null, montoAbsolutoSinExplicar: 0 };
      const emptyBalance = { cabecera: report.kpisGlobales.totalFacturadoContrato, sumaComponentes: 0,
        diferencia: -report.kpisGlobales.totalFacturadoContrato!, estado: "con_diferencia" as const };
      report.conciliacionNiveles = { contratoAgrupadores: emptyBalance, contratoEpisodios: emptyBalance,
        agrupadores: [], agrupadoresConciliados: 0, agrupadoresConDiferencia: 0, agrupadoresNoEvaluables: 0,
        montoAbsolutoDiferenciasAgrupadores: 0 };
    }
    options.transform?.(report);
    if (url.pathname.endsWith("/dashboard")) activeReport = report;
    const ordinal = Number(url.pathname.split("/").at(-1));
    let detail: PatientDrillDown | undefined;
    if (url.pathname.includes("/episodio/")) {
      expect(url.searchParams.get("revision")).toBe(report.metadata.revision);
      expect(url.searchParams.get("corteId")).toBeTruthy();
      detail = drillDownFixture(report.metadata.fechaInicio, report.metadata.fechaFinal, report.metadata.idContrato, ordinal);
      detail.episodio = report.episodios.find(episode => episode.consecutivoIngreso === ordinal)!;
      options.transformDetail?.(detail);
    }
    let catalog: Contracts | undefined;
    if (url.pathname.endsWith("/contratos")) {
      catalog = catalogFixture(report.metadata.fechaInicio, report.metadata.fechaFinal, options.contracts ?? 2);
      catalog.corteId = requests.toString(16).padStart(64, "0");
      options.transformCatalog?.(catalog);
    }
    await route.fulfill({
      status: options.status ?? 200,
      contentType: "application/json",
      headers:
        options.privacy === false
          ? {}
          : {
              "X-PFGP-Privacy": url.pathname.endsWith("/acostado/cargos") ? "pacientes-v1" : "aliases-v1",
              "Access-Control-Expose-Headers": "X-PFGP-Privacy",
            },
      body: JSON.stringify(
        options.status
          ? { detail: "ERROR_PRIVADO_NO_MOSTRAR" }
          : catalog ?? detail ?? (url.pathname.endsWith("/acostado/cargos")
              ? emptyAcostadoFixture(report.metadata.fechaInicio, report.metadata.fechaFinal, report.metadata.idContrato)
              : report),
      ),
    });
  });
  return () => requests;
}

async function openContract(page: Page, id = 100) {
  await page
    .getByRole("button", { name: `Ver contrato TEST-PFGP-${id}`, exact: true })
    .click();
  await expect(page.locator(".contract-code")).toHaveText(
    `CONTRATO TEST-PFGP-${id}`,
  );
  await expect(page.locator("#acostado").getByRole("heading", { name: "Sin ingresos en acostado" })).toBeVisible();
}

async function openGroup(page: Page, name = "Hospitalización") {
  await page.getByRole("button", { name: `Ver pacientes de ${name}`, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pacientes del agrupador" })).toBeFocused();
}

test("el ordinal conserva grupo, página, foco y posición tras ordenar dos nombres iguales sin ID", async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 740 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const calls = await mock(page, {
    transform(report) {
      const [base] = report.agrupadores;
      const [balance] = report.conciliacionNiveles.agrupadores;
      report.agrupadores = Array.from({ length: 13 }, (_, i) => ({
        ...base, idAgrupador: null, ordinalAgrupador: i + 11,
        nombre: i === 12 ? "Excluido" : i < 2 ? "Sesión" : `Sesión ${i}`,
        totalFacturado: (i + 1) * 100, limitePresupuestal: i === 0 ? 0 : 500,
        eventosContratados: 3.25, iteracionesReportadasAPI: 3,
        diferenciaEventos: 0.25, totalDiferencia: 55,
      }));
      report.conciliacionNiveles.agrupadores = report.agrupadores.map(g => ({
        ...balance, idAgrupador: null, ordinalAgrupador: g.ordinalAgrupador,
        nombre: g.nombre, cabecera: g.totalFacturado,
      })).reverse();
      report.episodios = report.episodios.slice(0, 11).map((episode, i) => ({
        ...episode, idAgrupador: null, ordinalAgrupador: i === 0 ? 11 : 12, agrupador: "Sesión",
      }));
    },
    transformDetail(detail) {
      detail.servicios[24].valorTotal = 31000000;
      detail.servicios[24].nombre = "Cargo de la última página";
    },
  });
  await page.goto("/");
  const catalog = page.getByRole("button", { name: "Ver contrato TEST-PFGP-100" });
  await page.locator(".contracts-panel input[type=search]").fill("100");
  await page.locator(".contracts-table tbody td").first().click();
  await expect(page.locator(".contract-code")).toHaveText("CONTRATO TEST-PFGP-100");
  const search = page.getByRole("searchbox", { name: "Buscar agrupador" });
  await search.fill("sesion");
  const table = page.locator(".group-table");
  const footer = table.locator("tfoot td");
  const verifyTotals = async () => {
    await expect(page.locator(".group-kpis .kpi-value")).toHaveText(["$ 7.800", "$ 5.500", "36", "−3", "141,8 %"]);
    await expect(footer).toHaveText(["$ 7.800", "$ 5.500", "36 / 39", "−3", "—", "—", "$ 660", "12 %", "141,8 %", ""]);
    await expect(footer.nth(8).locator(".meter span")).toHaveAttribute("style", /width: 100%/);
  };
  await verifyTotals();
  await expect(table.locator("tbody tr")).toHaveCount(10);
  await expect(page.locator("#ejecucion-presupuestal tbody tr")).toHaveCount(13);
  await expect(page.locator("#estancia-facturacion tbody tr")).toHaveCount(11);
  await expect(page.locator(".executive-kpis")).toContainText("53,6 %");
  await table.getByRole("button", { name: "Facturado", exact: true }).click();
  await page.getByRole("button", { name: "Página siguiente de agrupadores" }).click();
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await verifyTotals();
  const row = table.locator("tbody tr").first();
  await expect(row).toContainText("10 registros recibidos");
  await expect(row).toContainText("$ 200");
  await expect(table.locator("tbody tr").last().locator("td").nth(8)).toHaveText("N/D");
  const scroller = page.locator(".group-panel .table-scroll");
  const left = await scroller.evaluate(el => { el.scrollLeft = el.scrollWidth; return el.scrollLeft; });
  const trigger = row.getByRole("button");
  await trigger.focus();
  const y = await page.evaluate(() => window.scrollY);
  await trigger.press("Enter");
  await expect(page.locator("#pacientes-title")).toBeFocused();
  await expect(page.getByRole("navigation", { name: "Ruta de navegación" })).toContainText("Sesión");
  await expect(page.locator("#pacientes")).toContainText("10 registros");
  await expect(page.locator("#pacientes")).not.toContainText("Registro de atención 0001");
  await page.getByRole("button", { name: "Paciente", exact: true }).click();
  await page.getByRole("button", { name: "Página siguiente de pacientes" }).click();
  await expect(page.locator(".episode-table tbody tr")).toHaveCount(2);
  expect(calls()).toBe(4);
  const patient = page.getByRole("button", { name: "Ver detalle de Registro de atención 0010" });
  await patient.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Registro de atención 0010" })).toBeVisible();
  await expect(dialog.locator(".top-services li")).toHaveCount(5);
  await expect(dialog.locator(".top-services li").first()).toContainText("Cargo de la última página");
  expect(calls()).toBe(5);
  await page.keyboard.press("Escape");
  await expect(patient).toBeFocused();
  await page.getByRole("button", { name: "Volver a agrupadores" }).click();
  await expect(trigger).toBeFocused();
  await expect(search).toHaveValue("sesion");
  await expect(table.locator("th[aria-sort=descending]")).toHaveText("Facturado");
  await expect(row).toContainText("$ 200");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(y, 0);
  await expect.poll(() => scroller.evaluate(el => el.scrollLeft)).toBeCloseTo(left, 0);
  await page.goForward();
  await expect(patient).toBeVisible();
  await page.route("**/pfgp-contracts/opciones?*", route => route.fulfill({
    json: { centroId: 99, contratos: [], tipos: [], agrupadores: [] },
  }));
  await page.getByRole("link", { name: "Agregar contrato" }).click();
  await expect(page.locator("#registration-title")).toBeVisible();
  await page.goBack();
  await expect(patient).toBeVisible();
  await page.getByRole("button", { name: "Volver a agrupadores" }).click();
  await expect(trigger).toBeFocused();
  await expect(search).toHaveValue("sesion");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(y, 0);
  await page.getByRole("button", { name: "Página anterior de agrupadores" }).click();
  await table.locator("tbody tr").first().click();
  await expect(page.getByText("Este agrupador no tiene registros de atención")).toBeVisible();
  await page.goBack();
  await expect(table).toBeVisible();
  await page.getByRole("button", { name: "Volver a contratos" }).click();
  await expect(catalog).toBeFocused();
  await expect(page.locator(".contracts-panel input[type=search]")).toHaveValue("100");
  expect(calls()).toBe(5);
});

test("recargar pacientes sin corte devuelve al catálogo y permite navegar de nuevo", async ({ page }) => {
  await mock(page);
  await page.goto("/#/contratos/pacientes");
  await expect(page).toHaveURL(/#\/contratos$/);
  await openContract(page);
  await openGroup(page);
  await page.getByRole("button", { name: "Volver a agrupadores" }).click();
  await expect(page.getByRole("button", { name: "Ver pacientes de Hospitalización" })).toBeFocused();
});

test("busca y ordena nombres, distingue homónimos y mantiene anónima la dispersión", async ({ page }) => {
  const calls = await mock(page, {
    patientNames: { 1: "María López", 7: "Andrés Ruiz", 13: "María López" },
  });
  await page.goto("/");
  await openContract(page);
  expect(calls()).toBe(3);
  await expect(page.locator("main")).not.toContainText("María López");
  await openGroup(page);
  const rows = page.locator(".episode-table tbody tr");
  await expect(rows.filter({ hasText: "María López" })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Ver detalle de Registro de atención 0019" })).toBeVisible();
  await page.getByRole("button", { name: "Paciente", exact: true }).click();
  await expect(rows.first()).toContainText("Andrés Ruiz");
  const search = page.getByRole("searchbox", { name: "Buscar por nombre o alias" });
  await search.fill("maria lopez");
  await expect(rows).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Ver detalle de María López · Atención 0001" })).toBeVisible();
  const other = page.getByRole("button", { name: "Ver detalle de María López · Atención 0013" });
  await expect(other).toBeVisible();
  expect(calls()).toBe(4);
  const request = page.waitForRequest("**/pfgp-analytics/episodio/13?*");
  await other.press("Enter");
  await request;
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "María López" })).toBeVisible();
  await expect(dialog.locator(".drilldown-metrics")).toContainText("$ 3.409.528");
  expect(calls()).toBe(5);
  await page.keyboard.press("Escape");
  await expect(other).toBeFocused();
  await expect(search).toHaveValue("maria lopez");
  await search.fill("0019");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Registro de atención 0019");
  await page.getByRole("button", { name: "Volver a agrupadores" }).click();
  await expect(page.locator("main")).not.toContainText("María López");
  const chart = page.locator("#estancia-facturacion");
  await chart.locator("summary").click();
  await expect(chart).not.toContainText("María López");
  await chart.getByRole("button", { name: "Registro de atención 0001" }).click();
  await expect(dialog.getByRole("heading", { name: "Registro de atención 0001" })).toBeVisible();
  await expect(dialog.locator(".top-services li")).toHaveCount(5);
  await expect(dialog).not.toContainText("María López");
  expect(calls()).toBe(6);
});

test("si los nombres pertenecen a otro grupo conserva los alias y permite reintentar sin renovar el corte", async ({ page }) => {
  const calls = await mock(page, { patientNames: { 1: "María López" } });
  await page.route("**/pfgp-analytics/agrupadores/1/pacientes?*", async route => {
    const params = Object.fromEntries(new URL(route.request().url()).searchParams);
    const report = fixture(params.inicio, params.final, Number(params.idContrato));
    report.metadata.corteId = params.corteId;
    const json = groupPatientsFixture(report, 1, { 1: "Otro paciente" });
    json.pacientes[0].consecutivoIngreso = 2;
    await route.fulfill({
      headers: { "X-PFGP-Privacy": "pacientes-v1", "Access-Control-Expose-Headers": "X-PFGP-Privacy" },
      json,
    });
  }, { times: 1 });
  await page.goto("/");
  await openContract(page);
  await openGroup(page);
  await expect(page.locator("#pacientes")).not.toContainText("Otro paciente");
  await expect(page.getByRole("button", { name: "Abrir servicios de Registro de atención 0001" })).toBeVisible();
  await page.getByRole("button", { name: "Reintentar nombres" }).click();
  await expect(page.getByRole("button", { name: "Abrir servicios de María López" })).toBeVisible();
  await expect(page.locator("#pacientes [role=alert]")).toHaveCount(0);
  expect(calls()).toBe(4);
});

test("el corte vencido al cargar los nombres requiere actualización explícita", async ({ page }) => {
  const calls = await mock(page, { patientNames: { 1: "María López" } });
  await page.route("**/pfgp-analytics/agrupadores/1/pacientes?*", route => route.fulfill({
    status: 409, json: { detail: { code: "STALE_REPORT" } },
  }), { times: 1 });
  await page.goto("/");
  await openContract(page);
  await openGroup(page);
  const alert = page.locator("#pacientes").getByRole("alert");
  await expect(alert).toContainText("Actualizar corte");
  await expect(page.locator("#pacientes")).not.toContainText("María López");
  expect(calls()).toBe(3);
  await alert.getByRole("button", { name: "Actualizar corte" }).click();
  await expect(page.locator("#pacientes")).toHaveCount(0);
  await expect(page.locator("#acostado").getByRole("heading", { name: "Sin ingresos en acostado" })).toBeVisible();
  await openGroup(page);
  await expect(page.getByRole("button", { name: "Abrir servicios de María López" })).toBeVisible();
  expect(calls()).toBe(7);
});

test("el informe vencido requiere una actualización explícita y reinicia la selección", async ({ page }) => {
  const calls = await mock(page);
  await page.route("**/pfgp-analytics/dashboard?*", route => route.fulfill({
    status: 409, json: { detail: { code: "STALE_REPORT" } },
  }), { times: 1 });
  await page.goto("/");
  await page.getByRole("button", { name: "Ver contrato TEST-PFGP-100" }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("El corte ya no está disponible");
  expect(calls()).toBe(1);
  await alert.getByRole("button", { name: "Actualizar corte" }).click();
  const search = page.getByRole("searchbox", { name: "Buscar agrupador" });
  await search.fill("eventos");
  await openGroup(page, "EVENTOS");
  await page.getByRole("button", { name: "Actualizar corte" }).click();
  await expect(search).toHaveValue("");
  await expect(page.locator("#pacientes")).toHaveCount(0);
  await openGroup(page);
  await page.getByLabel("Fecha inicial", { exact: true }).fill("2026-05-01");
  await page.getByLabel("Fecha final", { exact: true }).fill("2026-05-04");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await expect(page.locator(".contracts-panel")).toBeVisible();
  await openContract(page, 101);
  await expect(page.locator("#pacientes")).toHaveCount(0);
});

for (const size of [{ width: 1500, height: 1120 }, { width: 390, height: 844 }]) {
  test(`agrupadores, pacientes y consumo con teclado a ${size.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mock(page, {
      patientNames: { 1: "María López", 7: "Andrés Ruiz", 13: "Elena Vargas", 19: "Daniel Torres" },
    });
    await page.goto("/");
    await openContract(page);
    if (size.width === 390) await page.getByRole("button", { name: "Activar modo oscuro" }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    const shot = (name: string) => page.screenshot({
      path: testInfo.outputPath(`${name}-${size.width}.png`), animations: "disabled",
    });
    await shot("agrupadores");
    if (size.width === 390) {
      await page.locator("#agrupadores").screenshot({ path: testInfo.outputPath("tabla-movil.png"), animations: "disabled" });
    }
    const scroller = page.locator(".group-panel .table-scroll");
    await scroller.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    const action = page.getByRole("button", { name: "Ver pacientes de Hospitalización" });
    await scroller.scrollIntoViewIfNeeded();
    await expect(action).toBeInViewport();
    await expect(page.locator(".group-table tfoot td").nth(8)).toBeInViewport();
    await action.press("Enter");
    await expect(page.locator("#pacientes-title")).toBeFocused();
    const patient = page.getByRole("button", { name: "Abrir servicios de María López" });
    await expect(patient).toBeVisible();
    await expect(page.locator(".episode-table")).toContainText("Daniel Torres");
    await page.locator("#pacientes").scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
    await shot("pacientes");
    const scan = () => new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect((await scan()).violations).toEqual([]);
    await patient.press("Enter");
    await expect(page.getByRole("dialog").getByRole("heading", { name: "María López" })).toBeVisible();
    await expect(page.locator(".top-services li")).toHaveCount(5);
    await shot("consumos");
    expect((await scan()).violations).toEqual([]);
    await page.getByRole("tab", { name: "Resumen" }).press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Agrupadores" })).toBeFocused();
    expect((await scan()).violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(patient).toBeFocused();
  });
}

test("resumen conserva el corte, las fechas, los filtros y la posición sin consultar de nuevo", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const calls = await mock(page);
  await page.goto("/");
  await page.getByLabel("Fecha inicial", { exact: true }).fill("2026-10-01");
  await page.getByLabel("Fecha final", { exact: true }).fill("2026-10-30");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await openContract(page);
  await page.getByRole("radio", { name: "Mes calendario", exact: true }).check();
  const search = page.getByRole("searchbox", { name: "Buscar agrupador" });
  await search.fill("cirugia");
  await expect(page.locator(".group-table tbody tr")).toHaveCount(1);
  const before = calls();
  const position = await page.evaluate(() => { window.scrollTo({ top: 700, behavior: "instant" }); return window.scrollY; });
  await page.getByRole("button", { name: "Ver resumen", exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  const summary = page.getByRole("region", { name: "Resumen del contrato", exact: true });
  await expect(summary).toBeVisible();
  await expect(page.getByRole("heading", { name: "Resumen del contrato", exact: true })).toBeFocused();
  await expect(summary).toContainText("1 de oct");
  await expect(summary).toContainText("30 de oct");
  await expect(summary).toContainText("TEST-PFGP-100");
  await expect(summary.locator(".summary-kpis")).toContainText("$ 107.169.161");
  await expect(summary.locator(".summary-kpis")).toContainText("$ 12.000.000");
  await expect(summary.locator(".summary-kpis")).toContainText("$ 119.169.161");
  await expect(summary).toContainText("Consulta recibida el");
  await expect(summary.locator("time")).toHaveAttribute("datetime", "2026-11-05T20:30:00Z");
  const note = summary.getByRole("note", { name: "Ten en cuenta al leer el resumen" });
  await expect(note).toContainText("el porcentaje mostrado no debe interpretarse como ejecución mensual");
  await expect(note).toContainText("El total mostrado puede incluir valores fuera del período seleccionado");
  await summary.getByText("Ver presupuesto y saldo calculado", { exact: true }).click();
  await expect(summary.locator(".summary-budget")).toContainText("$ 200.000.000");
  await expect(summary.locator(".summary-budget")).toContainText("$ 80.830.839");
  expect(calls()).toBe(before);
  await page.getByRole("button", { name: "Volver al tablero", exact: true }).click();
  await expect(summary).toHaveCount(0);
  await expect(search).toHaveValue("cirugia");
  await expect(page.locator(".group-table tbody tr")).toHaveCount(1);
  await expect(page.getByRole("radio", { name: "Mes calendario", exact: true })).toBeChecked();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(position, 0);
  expect(calls()).toBe(before);
});

test("resumen abre el gráfico correspondiente, permite volver con el navegador y cambia de contrato", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const calls = await mock(page);
  await page.goto("/");
  await openContract(page);
  const before = calls();
  await page.getByRole("button", { name: "Ver resumen", exact: true }).click();
  await page.getByRole("button", { name: "Ver registros señalados", exact: true }).click();
  await expect(page.locator("#estancia-facturacion h3")).toBeFocused();
  await expect.poll(async () => (await page.locator("#estancia-facturacion").boundingBox())?.y).toBeCloseTo(20, 0);
  await page.getByRole("button", { name: "Ver resumen", exact: true }).click();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Resumen del contrato", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ver resumen", exact: true })).toBeFocused();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Resumen del contrato", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ver agrupadores", exact: true }).click();
  await expect(page.locator("#agrupadores h2")).toBeFocused();
  expect(calls()).toBe(before);
  await page.getByRole("button", { name: "Ver resumen", exact: true }).click();
  await page.getByRole("link", { name: "Contratos", exact: true }).click();
  await openContract(page, 101);
  await page.getByRole("button", { name: "Ver resumen", exact: true }).click();
  const summary = page.locator(".contract-summary");
  await expect(summary).toContainText("TEST-PFGP-101");
  await expect(summary).not.toContainText("TEST-PFGP-100");
  await expect(summary.locator(".summary-kpis")).toContainText("$ 108.169.161");
});

for (const estado of ["solapamiento", "no_disponible"] as const) {
  test(`resumen conserva importes ausentes y ceros con estado ${estado}`, async ({ page }) => {
    const calls = await mock(page, { transform(report) {
      Object.assign(report.exposicion, { estado, totalCombinado: null, disponibilidadCalculada: null });
      report.conciliacionNiveles.contratoAgrupadores.cabecera = null;
      report.exposicion.totalAcostado = 0;
    } });
    await page.goto("/");
    await openContract(page);
    const before = calls();
    await page.getByRole("button", { name: "Ver resumen", exact: true }).click();
    const cards = page.locator(".contract-summary .kpi");
    await expect(cards.nth(0)).toContainText("No disponible");
    await expect(cards.nth(1).locator(".kpi-value")).toHaveText("$ 0");
    await expect(cards.nth(2)).toContainText("No disponible");
    await expect(cards.nth(2)).toContainText(estado === "solapamiento" ? "Así se evita contarlos dos veces" : "Faltan datos para sumar facturación y acostado");
    expect(calls()).toBe(before);
  });
}

for (const width of [1440, 390]) {
  test(`resumen accesible y sin desbordamiento a ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1100 });
    await mock(page);
    await page.goto("/");
    await openContract(page);
    await page.getByRole("button", { name: "Ver resumen", exact: true }).click();
    await page.getByText("Ver presupuesto y saldo calculado", { exact: true }).click();
    for (const appearance of ["light", "dark"]) {
      await expect(page.getByRole("heading", { name: "Resumen del contrato", exact: true })).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const scan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(scan.violations).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`summary-${width}-${appearance}.png`), fullPage: true, animations: "disabled" });
      if (appearance === "light") {
        await page.getByRole("button", { name: "Activar modo oscuro" }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
        await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {}))));
      }
    }
  });
}

for (const estado of ["disponible", "solapamiento", "no_disponible"] as const) {
  test(`facturado y acostado muestra los importes del contrato con estado ${estado}`, async ({ page }) => {
    await mock(page, { transform(report) {
      if (estado === "disponible") return;
      Object.assign(report.exposicion, {
        estado, totalCombinado: null, ejecucionCombinadaPct: null,
        disponibilidadCalculada: null, diferenciaDisponibilidad: null,
        ingresosCompartidos: estado === "solapamiento" ? 1 : 0,
      });
      if (estado === "no_disponible") {
        report.conciliacionNiveles.contratoAgrupadores.cabecera = null;
        report.kpisGlobales.totalFacturadoContrato = 0;
        report.exposicion.totalAcostado = 0;
      }
    } });
    await page.goto("/");
    await openContract(page);
    const card = page.locator(".financial-context > div").filter({ has: page.getByRole("heading", { name: "Facturado y acostado", exact: true }) });
    const value = (label: string) => card.getByText(label, { exact: true }).locator("..").locator("dd");
    await expect(value("Facturado")).toHaveText(estado === "no_disponible" ? "No disponible" : "$ 107.169.161");
    await expect(value("Acostado")).toHaveText(estado === "no_disponible" ? "$ 0" : "$ 12.000.000");
    await expect(value("Total combinado")).toHaveText(estado === "disponible" ? "$ 119.169.161" : "No disponible");
    await expect(value("Disponibilidad reportada")).toHaveText("$ 80.830.839");
    if (estado === "solapamiento") await expect(card).toContainText("1 ingreso figura tanto en facturado como en acostado");
    await expect(page.locator("main")).not.toContainText(/pendiente[s]? de confirmar|se asume|reinicia el backend/i);
  });
}

test("portafolio contractual con comparativo, lectura ejecutiva y totales independientes de la búsqueda", async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.clock.setFixedTime(new Date("2026-11-05T20:30:00Z"));
  await page.setViewportSize({ width: 1860, height: 1020 });
  const calls = await mock(page, {
    transformCatalog({ contratos: [first, second] }) {
      Object.assign(first, {
        codigoContrato: "9101", nombreContrato: "PGP RED DE SALUD DEMO · PLAN INTEGRAL [ZONA NORTE]",
        totalFacturadoContrato: 1_800_000_000, totalRecuperado: 44_000_000, cantidadAgrupadores: 12,
        cantidadIteracciones: 480, totalDiferencia: 200_000_000, porcentajeDiferencia: 10,
      });
      first.resumenFinanciero.presupuestoContractualReportado = 2_000_000_000;
      Object.assign(second, {
        codigoContrato: "9102", nombreContrato: "PGP RED DE SALUD DEMO · PLAN INTEGRAL [ZONA SUR]",
        totalFacturadoContrato: 300_000_000, totalRecuperado: 5_000_000, cantidadAgrupadores: 6,
        cantidadIteracciones: 67, totalDiferencia: 700_000_000, porcentajeDiferencia: 70,
      });
      second.resumenFinanciero.presupuestoContractualReportado = 1_000_000_000;
    },
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Vista ejecutiva de facturado" })).toBeVisible();
  const values = ["$ 2.100.000.000", "$ 3.000.000.000", "$ 900.000.000", "30 %", "70 %"];
  const indicators = page.locator(".portfolio-kpis strong");
  await expect(indicators).toHaveText(values);
  await expect(page.locator(".portfolio-chart svg")).toBeVisible();
  await expect(page.locator(".portfolio-insight h3")).toHaveText("El contrato 9101 lidera la ejecución");
  await expect(page.locator(".portfolio-insight dd")).toHaveText(["$ 49.000.000", "18"]);
  await expect(page.locator(".contracts-table .cell-secondary").first()).toHaveText("480 iteraciones · 12 agrupadores");
  const footer = page.locator(".contracts-table tfoot");
  await expect(footer.locator("td")).toHaveText([...values, "$ 49.000.000", ""], { useInnerText: true });
  for (const [name, width] of [["escritorio", 1860], ["oscuro", 1440], ["movil", 390]] as const) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 1020 });
    if (name === "oscuro") await page.getByRole("button", { name: "Activar modo oscuro" }).click();
    if (name === "movil") await page.getByRole("button", { name: "Activar modo claro" }).click();
    await expect(page.locator(".portfolio-chart svg")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect.soft(results.violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`portafolio-${name}.png`), fullPage: true, animations: "disabled" });
  }
  await page.getByRole("searchbox", { name: "Buscar contrato por nombre, código o ID" }).fill("9102");
  await expect(page.locator(".contracts-table tbody tr")).toHaveCount(1);
  await expect(indicators).toHaveText(values);
  await expect(footer).toContainText("Total portafolio · 2");
  await expect(footer).toContainText("$ 2.100.000.000");
  expect(calls()).toBe(1);
});

test("el portafolio conserva nulos, importes cero y ejecuciones por encima del 100 % al ordenar con teclado", async ({ page }) => {
  const calls = await mock(page, {
    transformCatalog({ contratos: [first, second] }) {
      Object.assign(first, { totalFacturadoContrato: 0, totalRecuperado: null, cantidadIteracciones: 0 });
      first.resumenFinanciero.presupuestoContractualReportado = null;
      second.totalFacturadoContrato = 250_000_000;
    },
  });
  await page.goto("/");
  await expect(page.locator(".portfolio-kpis strong")).toHaveText(["$ 250.000.000", "N/D", "N/D", "N/D", "N/D"]);
  const rows = page.locator(".contracts-table tbody tr");
  await expect(rows.first()).toContainText("0 iteraciones");
  await expect(rows.first().locator(".money-cell")).toHaveText("$ 0", { useInnerText: true });
  await expect(rows.first().locator(".portfolio-progress")).toHaveText("N/D");
  await page.getByRole("combobox", { name: "Ordenar por" }).selectOption("facturado");
  const execution = rows.first().locator(".portfolio-progress");
  await expect(execution).toHaveText("125 %");
  await expect(execution.locator(".meter span")).toHaveAttribute("style", "width: 100%;");
  await expect(page.locator(".portfolio-insight h3")).toContainText("TEST-PFGP-101");
  const action = rows.first().getByRole("button", { name: "Ver contrato TEST-PFGP-101" });
  await action.press("Enter");
  await expect(page.locator(".contract-code")).toHaveText("CONTRATO TEST-PFGP-101");
  await expect(page.locator("#acostado").getByRole("heading", { name: "Sin ingresos en acostado" })).toBeVisible();
  await page.getByRole("button", { name: "Volver a contratos" }).click();
  await expect(action).toBeFocused();
  expect(calls()).toBe(3);
});

test("catálogo completo, búsqueda, paginación y selección independiente", async ({
  page,
}) => {
  const calls = await mock(page, { contracts: 18 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Contratos facturados" }),
  ).toBeVisible();
  await expect(page.locator(".portfolio-toolbar")).toContainText("18 contratos visibles");
  await expect(page.locator(".contracts-table tbody tr")).toHaveCount(8);
  await expect(page.locator(".portfolio-kpis article")).toHaveCount(5);
  await expect(page.locator(".executive-kpis")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Página siguiente de contratos" })
    .click();
  await page
    .getByRole("button", { name: "Página siguiente de contratos" })
    .click();
  await expect(page.locator(".contracts-table tbody tr")).toHaveCount(2);
  await page
    .getByRole("searchbox", { name: "Buscar contrato por nombre, código o ID" })
    .fill("TEST-PFGP-117");
  await expect(page.locator(".contracts-table tbody tr")).toHaveCount(1);
  expect(calls()).toBe(1);
  await openContract(page, 117);
  await expect(
    page.locator(".executive-kpis").getByText("$ 124.169.161", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Volver a contratos" }).click();
  await expect(
    page.getByRole("searchbox", {
      name: "Buscar contrato por nombre, código o ID",
    }),
  ).toHaveValue("TEST-PFGP-117");
  await page
    .getByRole("searchbox", { name: "Buscar contrato por nombre, código o ID" })
    .fill("TEST-PFGP-100");
  await openContract(page, 100);
  await expect(
    page.locator(".executive-kpis").getByText("$ 107.169.161", { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator(".executive-kpis").getByText("$ 124.169.161", { exact: true }),
  ).toHaveCount(0);
  expect(calls()).toBe(5);
});

test("catálogo vacío y móvil accesible con botón de apertura", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mock(page, { contracts: 0 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "No hay contratos en este período" }),
  ).toBeVisible();
  await page.unroute("**/api/v1/**");
  await mock(page, { contracts: 12 });
  await page.getByRole("button", { name: "Actualizar corte" }).click();
  await expect(page.locator(".portfolio-toolbar")).toContainText("12 contratos visibles");
  await expect(page.locator(".portfolio-chart svg")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("catalog-mobile.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.screenshot({
    path: testInfo.outputPath("catalog-desktop.png"),
    fullPage: true,
    animations: "disabled",
  });
});

test("consulta, filtros, exportación y una sola extracción al explorar", async ({
  page,
}) => {
  const calls = await mock(page);
  await page.goto("/");
  await openContract(page);
  await expect(
    page.getByRole("heading", { name: "Contrato sintético de validación" }),
  ).toBeVisible();
  await expect(
    page.locator(".executive-kpis").getByText("$ 107.169.161", { exact: true }),
  ).toBeVisible();
  await page.getByRole("searchbox", { name: "Buscar agrupador" }).fill("cirugia");
  await expect(page.locator(".group-table tbody tr")).toHaveCount(1);
  await openGroup(page, "Cirugía");
  await expect(page.locator(".episode-table tbody tr")).toHaveCount(4);
  await page.getByRole("button", { name: "Volver a agrupadores" }).click();
  await expect(page.getByRole("searchbox", { name: "Buscar agrupador" })).toHaveValue("cirugia");
  expect(calls()).toBe(4);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar resumen" }).click();
  expect((await download).suggestedFilename()).toContain("pfgp-resumen");
  await page.getByLabel("Fecha inicial", { exact: true }).fill("2026-10-01");
  await page.getByLabel("Fecha final", { exact: true }).fill("2026-10-20");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await expect.poll(calls).toBe(5);
  await openContract(page);
  await page.getByRole("button", { name: "Actualizar corte" }).click();
  await expect.poll(calls).toBe(10);
});

test("drill-down accesible y sin identidades", async ({ page }) => {
  await mock(page);
  await page.goto("/");
  await openContract(page);
  await openGroup(page);
  await page
    .getByRole("button", { name: "Ver detalle de Registro de atención 0001", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".drilldown-metrics > div").filter({ has: page.getByText("Facturación de cabecera", { exact: true }) })).toContainText("$ 28.750.000");
  await expect(dialog.getByText("5,75×", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cerrar detalle" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Ver detalle de Registro de atención 0001",
      exact: true,
    }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Volver a agrupadores" }).click();
  const chart = page.locator("#estancia-facturacion");
  await chart.locator("summary").click();
  const point = chart.getByRole("button", { name: "Registro de atención 0001" });
  await point.press("Enter");
  await expect(dialog.getByRole("heading", { name: "Principales consumos" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(point).toBeFocused();
  await chart.locator("summary").click();
  const symbol = chart.locator("svg path[fill-opacity='0.8']").first();
  await symbol.click();
  await expect(dialog.getByRole("heading", { name: "Principales consumos" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chart).toBeFocused();
});

test("servicios drill-down: filtros, búsqueda, paginación, teclado y responsive", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const calls = await mock(page, { patientNames: { 1: "María López" } });
  await page.goto("/");
  await openContract(page);
  await openGroup(page);
  const opener = page.getByRole("button", { name: "Abrir servicios de María López", exact: true });
  await opener.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "María López", exact: true })).toBeVisible();
  await expect(dialog.getByRole("tab", { name: "Resumen" })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.locator(".top-services li")).toHaveCount(5);
  await expect(dialog.locator(".drilldown-metrics")).toContainText("26 líneas de servicio");
  await expect(dialog.locator(".drilldown-metrics")).toContainText("$ 29.000.000");
  await expect(dialog.locator(".drilldown-finding, .integrity-warning")).toHaveCount(0);
  await expect(dialog).not.toContainText(/alertas?|auditoría|repiten? un ID|repetidos?|duplicados?/i);
  const summaryTab = dialog.getByRole("tab", { name: "Resumen" });
  await summaryTab.press("ArrowRight");
  await expect(dialog.getByRole("tab", { name: "Agrupadores" })).toBeFocused();
  await expect(dialog.locator(".patient-groups tbody tr")).toHaveCount(3);
  await expect(dialog.locator(".patient-groups tbody tr").first()).toContainText("Farmacia");
  await expect(dialog.locator(".patient-groups tbody tr").first()).toContainText("$ 27.800.000");
  await expect(dialog.locator(".patient-groups tbody tr").last()).toContainText("Sin agrupador informado");
  await expect(dialog.locator(".patient-groups tfoot")).toContainText("100 %");
  await dialog.getByRole("tab", { name: "Servicios", exact: true }).click();
  const region = dialog.getByRole("region", { name: "Servicios, tabla desplazable", exact: true });
  const rows = region.locator("tbody tr");
  const total = region.locator("tfoot td:last-child");
  const badges = region.locator(".badge, .drilldown-badges, .drilldown-flagged, .integrity-warning");
  await expect(region.getByRole("columnheader")).toHaveText([
    "Código / ID", "Servicio", "Agrupador", "Cantidad", "Valor unitario", "Entidad", "Paciente", "Total cargado",
  ]);
  await expect(region.locator("tfoot th")).toHaveAttribute("colspan", "7");
  await expect(dialog.getByRole("button", { name: /alerta/i })).toHaveCount(0);
  await expect(dialog.getByRole("group", { name: /alerta/i })).toHaveCount(0);
  await expect(dialog).not.toContainText(/alertas?|auditoría|ID repetido|Valor \$0/i);
  await expect(badges).toHaveCount(0);
  await expect(rows).toHaveCount(20);
  await expect(total).toHaveText("$ 29.000.000");
  const sameId = rows.filter({ has: page.getByText("ID 1", { exact: true }) });
  await expect(sameId).toHaveCount(2);
  await expect(sameId.locator("td:nth-child(2)")).toContainText(["Servicio sintético 2", "Servicio sintético 3"]);
  await expect(sameId.locator("td:last-child")).toHaveText(["$ 100.000", "$ 100.000"]);
  await expect(dialog.getByRole("status")).toHaveText("26 de 26 servicios");
  await dialog.getByRole("button", { name: "Página siguiente de servicios" }).click();
  await expect(rows).toHaveCount(6);
  await expect(rows.filter({ hasText: "CUPS-125" }).locator("td:last-child")).toHaveText("$ 0");
  await expect(total).toHaveText("$ 29.000.000");
  await expect(badges).toHaveCount(0);
  await expect(region).not.toContainText(/alertas?|Valor \$0/i);
  await dialog.getByRole("button", { name: "CUPS", exact: true }).click();
  await expect(rows).toHaveCount(13);
  await expect(total).toHaveText("$ 1.200.000");
  await expect(dialog.getByRole("button", { name: "CUPS", exact: true })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Medicamentos / Insumos", exact: true }).click();
  await expect(rows).toHaveCount(13);
  await expect(total).toHaveText("$ 27.800.000");
  const search = dialog.getByRole("searchbox", { name: "Buscar servicio por nombre, código o ID" });
  await search.fill("Servicio sintético 3");
  await expect(rows).toHaveCount(1);
  await expect(total).toHaveText("$ 100.000");
  await dialog.getByRole("button", { name: "Todos (26)", exact: true }).click();
  await search.fill("cups-125");
  await expect(rows).toHaveCount(1);
  await expect(total).toHaveText("$ 0");
  await search.fill("SIN_COINCIDENCIAS");
  await expect(dialog.getByRole("heading", { name: "No hay servicios que coincidan" })).toBeVisible();
  await search.fill("");
  await expect(rows).toHaveCount(20);
  await expect(total).toHaveText("$ 29.000.000");
  expect(calls()).toBe(5);

  for (const size of [
    { name: "desktop", width: 1440, height: 1100 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "mobile-dark", width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    if (size.name === "mobile-dark") {
      await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    }
    await dialog.locator(".drilldown-body").evaluate((element) => element.scrollTo(0, 0));
    expect(await dialog.evaluate((element) => element.getBoundingClientRect().right <= innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).include("dialog").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
    if (size.name === "desktop") {
      await dialog.screenshot({ path: testInfo.outputPath("servicios-sin-alertas.png"), animations: "disabled" });
    }
    await page.screenshot({ path: testInfo.outputPath(`drilldown-${size.name}.png`), animations: "disabled" });
  }
  await dialog.getByRole("button", { name: "Cerrar detalle" }).focus();
  await page.keyboard.press("Shift+Tab");
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await dialog.getByRole("tab", { name: "Servicios", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Todos (26)", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(search).toHaveValue("");
});

test("servicios drill-down: error, reintento, vacío, cancelación y corte cambiado", async ({ page }) => {
  await mock(page);
  let mode: "error" | "empty" | "slow" | "normal" | "stale" = "error";
  let requests = 0;
  await page.route("**/api/v1/pfgp-analytics/episodio/**", async (route) => {
    requests++;
    const current = mode;
    const url = new URL(route.request().url());
    const data = drillDownFixture(
      url.searchParams.get("inicio")!, url.searchParams.get("final")!,
      Number(url.searchParams.get("idContrato")), Number(url.pathname.split("/").at(-1)),
    );
    if (current === "slow") {
      data.servicios[0].nombre = "NO_MOSTRAR_EPISODIO_ANTERIOR";
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
    if (current === "empty") data.servicios = [];
    await route.fulfill({
      status: current === "error" ? 502 : current === "stale" ? 409 : 200,
      contentType: "application/json",
      headers: { "X-PFGP-Privacy": "aliases-v1", "Access-Control-Expose-Headers": "X-PFGP-Privacy" },
      body: JSON.stringify(current === "stale" ? { detail: { code: "STALE_REPORT" } } : current === "error" ? { detail: "ERROR_REMOTO_PRIVADO" } : data),
    });
  });
  await page.goto("/");
  await openContract(page, 101);
  await openGroup(page);
  const opener = page.getByRole("button", { name: "Ver detalle de Registro de atención 0001", exact: true });
  await opener.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("No se pudo consultar Eklipse");
  await expect(dialog.getByText("ERROR_REMOTO_PRIVADO")).toHaveCount(0);
  mode = "empty";
  await dialog.getByRole("button", { name: "Reintentar detalle" }).click();
  await expect(dialog.getByRole("heading", { name: "Este registro de atención no tiene servicios reportados" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cerrar detalle" }).click();
  mode = "slow";
  await opener.click();
  await expect(dialog.getByRole("status")).toContainText("Cargando servicios");
  await expect.poll(() => requests).toBe(3);
  await page.keyboard.press("Escape");
  mode = "normal";
  await page.getByRole("button", { name: "Abrir servicios de Registro de atención 0019", exact: true }).click();
  await dialog.getByRole("tab", { name: "Servicios", exact: true }).click();
  await expect(dialog.locator("tbody tr")).toHaveCount(20);
  await page.waitForTimeout(800);
  await expect(dialog.getByRole("heading", { name: "Registro de atención 0019", exact: true })).toBeVisible();
  await expect(dialog.getByText("NO_MOSTRAR_EPISODIO_ANTERIOR")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cerrar detalle" }).click();
  mode = "stale";
  await opener.click();
  await expect(dialog.getByRole("alert")).toContainText("Actualizar corte");
  await expect(dialog.getByRole("button", { name: "Reintentar detalle" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cerrar y revisar corte" }).click();
  await expect(dialog).toHaveCount(0);
});

test("rechaza backend sin contrato de privacidad", async ({ page }) => {
  await mock(page, { privacy: false });
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("No se pudo abrir el informe de forma segura");
  await expect(
    page.getByRole("heading", { name: "Contrato sintético de validación" }),
  ).toHaveCount(0);
});

test("error seguro y estado vacío sin datos de reemplazo", async ({ page }) => {
  await mock(page, { status: 502 });
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText(
    "No se pudo consultar Eklipse",
  );
  await expect(page.getByText("ERROR_PRIVADO_NO_MOSTRAR")).toHaveCount(0);
  await page.unroute("**/api/v1/**");
  await mock(page, { status: 404 });
  await page.getByRole("button", { name: "Volver a consultar" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Este período aún no tiene datos",
  );
  await page.unroute("**/api/v1/**");
  await mock(page, { status: 503 });
  await page.getByRole("button", { name: "Volver a consultar" }).click();
  await expect(page.getByRole("alert")).toContainText("El acceso a los informes de Eklipse no está disponible");
  await expect(page.getByRole("alert")).not.toContainText(/EKLIPSE_TOKEN|backend|\.env/);
  await expect(page.getByText("ERROR_PRIVADO_NO_MOSTRAR")).toHaveCount(0);
});

test("skeleton y cancelación al cambiar rápidamente de período", async ({
  page,
}) => {
  await mock(page, { delay: 800 });
  await page.goto("/");
  await expect(
    page.getByRole("status", { name: "Consultando informe" }),
  ).toBeVisible();
  await page.getByLabel("Fecha inicial", { exact: true }).fill("2026-09-01");
  await page.getByLabel("Fecha final", { exact: true }).fill("2026-09-30");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await openContract(page);
  await expect(page.getByLabel("Fecha inicial", { exact: true })).toHaveValue("2026-09-01");
  await expect(page.getByLabel("Fecha final", { exact: true })).toHaveValue("2026-09-30");
  await expect(
    page.getByRole("status", { name: "Consultando informe" }),
  ).toHaveCount(0);
});

test("colecciones vacías no dibujan datos ficticios", async ({ page }) => {
  await mock(page, { empty: true });
  await page.goto("/");
  await openContract(page);
  await expect(
    page.getByText("No hay observaciones suficientes para este gráfico."),
  ).toHaveCount(6);
  await expect(
    page.getByRole("heading", { name: "No hay agrupadores en este contrato" }),
  ).toBeVisible();
});

for (const size of [
  { name: "desktop", width: 1440, height: 1100 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test(`gráficos, contraste y responsive ${size.name}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(size);
    await mock(page);
    await page.goto("/");
    await openContract(page);
    await expect(page.locator(".chart-card svg")).toHaveCount(6);
    await expect(page.locator(".chart-card .chart-data table")).toHaveCount(6);
    await expect(page.getByRole("heading", { name: "Desempeño por agrupador" })).toBeVisible();
    await expect(page.locator("#auditoria, #episodios")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Auditoría de datos|Registros de atención/ })).toHaveCount(0);
    const overflow = await page.evaluate(() => ({
      width: innerWidth,
      actual: document.documentElement.scrollWidth,
      nodes: Array.from(document.querySelectorAll("body *"))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.right > innerWidth + 1 && r.width > 0;
        })
        .slice(0, 22)
        .map((el) => ({
          tag: el.tagName,
          cls: el.className.toString(),
          right: el.getBoundingClientRect().right,
        })),
    }));
    expect(overflow.actual, JSON.stringify(overflow)).toBeLessThanOrEqual(
      overflow.width,
    );
    const light = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(light.violations).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`${size.name}-light.png`),
      fullPage: true,
      animations: "disabled",
    });
    await page.getByRole("button", { name: "Activar modo oscuro" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.evaluate(() =>
      Promise.all(
        document.getAnimations().map((a) => a.finished.catch(() => {})),
      ),
    );
    const dark = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(dark.violations).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`${size.name}-dark.png`),
      fullPage: true,
      animations: "disabled",
    });
  });
}

test("referencias temporales y CSV cambian sobre el mismo corte", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  await page.getByLabel("Fecha inicial", { exact: true }).fill("2026-10-01");
  await page.getByLabel("Fecha final", { exact: true }).fill("2026-10-30");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await openContract(page);
  const before = calls();
  await expect(page.getByRole("radio", { name: "30 días", exact: true })).toBeChecked();
  const normalized = page.locator(".financial-context > div").filter({ has: page.getByRole("heading", { name: "Facturación normalizada · 30 días" }) });
  await expect(normalized).toContainText("$ 107.169.161");
  await page.getByRole("radio", { name: "Mes calendario", exact: true }).check();
  await expect(page.getByRole("heading", { name: "Facturación normalizada · mes calendario" })).toBeVisible();
  await expect(page.locator(".financial-context > div").filter({ has: page.getByRole("heading", { name: "Facturación normalizada · mes calendario" }) })).toContainText("$ 110.741.466");
  expect(calls()).toBe(before);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar resumen" }).click();
  const file = await (await download).path();
  const csv = await readFile(file!, "utf8");
  expect(csv).toContain('"Mes calendario";"31"');
  expect(csv).toContain('"200000000"');
  expect(csv).toContain("Presupuesto contractual reportado COP");
  expect(csv).toContain("Recepción de respuesta UTC");
  expect(csv).toContain('"2026-11-05T20:30:00Z"');
  expect(csv).toContain("Estado contrato frente a agrupadores");
  expect(csv).toContain("Estado agrupador frente a registros de atención");
  expect(csv).toContain("Suma absoluta diferencias de agrupadores COP");
  expect(csv).not.toContain("Episodio 0001");
  expect(calls()).toBe(before);
  await page.getByRole("radio", { name: "30 días", exact: true }).check();
  expect(calls()).toBe(before);
});

test("calendario no disponible entre meses y conciliación residual", async ({ page }) => {
  await mock(page);
  await page.goto("/");
  await page.getByLabel("Fecha inicial", { exact: true }).fill("2026-09-25");
  await page.getByLabel("Fecha final", { exact: true }).fill("2026-10-30");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await openContract(page);
  await expect(page.getByRole("radio", { name: "Mes calendario", exact: true })).toBeDisabled();
  await expect(page.getByRole("radio", { name: "30 días", exact: true })).toBeChecked();
  await expect(page.getByText("El rango abarca más de un mes calendario.")).toBeVisible();
  await openGroup(page);
  const search = page.getByRole("searchbox", { name: "Buscar por nombre o alias" });
  await search.fill("Registro de atención 0001");
  await expect(page.locator(".episode-table tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Ver detalle de Registro de atención 0001", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator(".patient-reconciliation summary").click();
  await expect(dialog.getByText("Diferencia residual", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Recuperación reportada", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Conciliado", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Volver a agrupadores" }).click();
  await openGroup(page, "UCI adultos");
  await search.fill("0002");
  await expect(page.locator(".episode-table tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Ver detalle de Registro de atención 0002" }).click();
  await dialog.locator(".patient-reconciliation summary").click();
  await expect(dialog.getByText("Diferencia residual", { exact: true }).locator("..")).toContainText("$ 50.000");
  await expect(dialog.locator(".patient-reconciliation .integrity-warning")).toHaveCount(0);
});

test("distingue la actualización del período de análisis y avisa cuando hay cambios sin aplicar", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  const catalog = page.locator(".contracts-panel");
  await expect(catalog).toBeVisible();
  await expect(page.locator(".portfolio-update time")).toHaveAttribute("datetime", "2026-11-05T20:30:00Z");
  const period = page.getByRole("form", { name: "Período de análisis" });
  const start = period.getByLabel("Fecha inicial", { exact: true });
  const end = period.getByLabel("Fecha final", { exact: true });
  await start.fill("2026-10-01");
  await end.fill("2026-10-31");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await openContract(page);
  await expect(start).toHaveValue("2026-10-01");
  await expect(end).toHaveValue("2026-10-31");
  await expect(page.locator(".contract-heading")).not.toContainText("2026");
  await expect(page.getByText(/Consultado el/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Actualizar corte", exact: true })).toBeVisible();
  const before = calls();
  await start.fill("2026-11-01");
  await end.fill("2026-11-05");
  await expect(page.locator(".filter-notice")).toContainText("Hay fechas sin aplicar");
  await expect(page.locator(".filter-notice")).not.toContainText("2026");
  await page.getByRole("radio", { name: "Mes calendario", exact: true }).check();
  expect(calls()).toBe(before);
  await expect(page.locator(".executive-kpis")).toContainText("24 registros de atención");
  await expect(page.locator(".executive-kpis")).toContainText("1.284 servicios");
});

test("conciliación por niveles conserva diferencias opuestas aunque los episodios concilien", async ({ page }) => {
  await mock(page, { transform: (report) => {
    report.episodios.forEach((episode) => {
      episode.discrepanciaResidual = 0;
      episode.sumaServiciosDetalle = episode.totalFacturadoCabecera! + episode.totalRecuperado!;
      episode.importeEntidadServicios = episode.totalFacturadoCabecera;
    });
    report.conciliacion = { episodiosEvaluables: 24, episodiosConciliados: 24, episodiosConDiferencia: 0,
      episodiosNoEvaluables: 0, porcentajeConciliadoPct: 100, montoAbsolutoSinExplicar: 0 };
    for (const [index, difference] of [[0, 100], [1, -100]]) {
      const balance = report.conciliacionNiveles.agrupadores[index];
      balance.cabecera = balance.sumaComponentes! - difference;
      balance.diferencia = difference;
      balance.estado = "con_diferencia";
      report.agrupadores[index].totalFacturado = balance.cabecera;
    }
    report.conciliacionNiveles.agrupadoresConciliados = 4;
    report.conciliacionNiveles.agrupadoresConDiferencia = 2;
    report.conciliacionNiveles.montoAbsolutoDiferenciasAgrupadores = 200;
  } });
  await page.goto("/");
  await openContract(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar resumen" }).click();
  const path = await (await download).path();
  const csv = await readFile(path!, "utf8");
  const [header, ...rows] = csv.split("\r\n").map(line => line.split(";").map(cell => cell.slice(1, -1)));
  const value = (row: number, title: string) => rows[row][header.indexOf(title)];
  expect(value(0, "Registros de atención conciliados %")).toBe("100");
  expect(value(0, "Estado contrato frente a agrupadores")).toBe("conciliado");
  expect(value(0, "Estado contrato frente a registros de atención")).toBe("conciliado");
  expect(value(0, "Diferencia registros de atención menos agrupador COP")).toBe("100");
  expect(value(1, "Diferencia registros de atención menos agrupador COP")).toBe("-100");
  expect(value(0, "Suma absoluta diferencias de agrupadores COP")).toBe("200");
});

test("conciliación por niveles identifica bases ausentes sin presentar ceros conciliados", async ({ page }) => {
  await mock(page, { transform: (report) => {
    report.agrupadores[2].totalFacturado = null;
    report.conciliacionNiveles.agrupadores[2].cabecera = null;
    report.conciliacionNiveles.agrupadores[2].diferencia = null;
    report.conciliacionNiveles.agrupadores[2].estado = "no_evaluable";
    report.conciliacionNiveles.contratoAgrupadores.sumaComponentes = null;
    report.conciliacionNiveles.contratoAgrupadores.diferencia = null;
    report.conciliacionNiveles.contratoAgrupadores.estado = "no_evaluable";
    report.conciliacionNiveles.agrupadoresConciliados = 5;
    report.conciliacionNiveles.agrupadoresNoEvaluables = 1;
    report.conciliacionNiveles.montoAbsolutoDiferenciasAgrupadores = null;
  } });
  await page.goto("/");
  await openContract(page);
  await expect(page.locator(".group-kpis .kpi-value").first()).toHaveText("N/D");
  await expect(page.locator(".group-table tfoot td").first()).toHaveText("N/D");
  const row = page.locator(".group-table tbody tr").filter({ hasText: "Cirugía" });
  await expect(row.locator("td").first()).toHaveText("N/D");
  await expect(row.locator("td").nth(8)).toHaveText("N/D");
});
