import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import type { Dashboard } from "../src/api/schema";
import { fixture, catalogFixture, drillDownFixture, emptyAcostadoFixture } from "./fixture";

async function mock(
  page: Page,
  options: {
    status?: number;
    privacy?: boolean;
    empty?: boolean;
    delay?: number;
    contracts?: number;
    transform?: (report: Dashboard) => void;
  } = {},
) {
  let requests = 0;
  await page.route("**/api/v1/**", async (route) => {
    requests++;
    const url = new URL(route.request().url());
    expect(url.searchParams.get("centroId")).toBe("99");
    if (options.delay) await new Promise((r) => setTimeout(r, options.delay));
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
          : url.pathname.endsWith("/contratos")
            ? { ...catalogFixture(
                url.searchParams.get("inicio")!,
                url.searchParams.get("final")!,
                options.contracts ?? 2,
              ), corteId: requests.toString(16).padStart(64, "0") }
            : url.pathname.includes("/episodio/")
              ? drillDownFixture(
                  url.searchParams.get("inicio")!,
                  url.searchParams.get("final")!,
                  Number(url.searchParams.get("idContrato")),
                  Number(url.pathname.split("/").at(-1)),
                )
              : url.pathname.endsWith("/acostado/cargos")
                ? emptyAcostadoFixture(report.metadata.fechaInicio, report.metadata.fechaFinal, report.metadata.idContrato)
                : report,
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

test("resumen conserva el corte, las fechas, los filtros y la posición sin consultar de nuevo", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const calls = await mock(page);
  await page.goto("/");
  await page.getByLabel("Fecha inicial", { exact: true }).fill("2026-10-01");
  await page.getByLabel("Fecha final", { exact: true }).fill("2026-10-30");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await openContract(page);
  await page.getByRole("radio", { name: "Mes calendario", exact: true }).check();
  const search = page.getByRole("searchbox", { name: "Buscar registro de atención o agrupador" });
  await search.fill("Registro de atención");
  await page.getByRole("button", { name: "Página siguiente", exact: true }).click();
  await expect(page.getByText("Página 2 de 3", { exact: true })).toBeVisible();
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
  await expect(search).toHaveValue("Registro de atención");
  await expect(page.getByText("Página 2 de 3", { exact: true })).toBeVisible();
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
  await page.getByRole("link", { name: "Registros de atención", exact: true }).click();
  await expect(page.locator("#episodios h2")).toBeFocused();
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

test("catálogo completo, búsqueda, paginación y selección independiente", async ({
  page,
}) => {
  const calls = await mock(page, { contracts: 18 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "18 contratos disponibles" }),
  ).toBeVisible();
  await expect(page.locator(".contracts-table tbody tr")).toHaveCount(8);
  await expect(page.locator(".kpi-grid")).toHaveCount(0);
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
    page.locator(".kpi-grid").getByText("$ 124.169.161", { exact: true }),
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
    page.locator(".kpi-grid").getByText("$ 107.169.161", { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator(".kpi-grid").getByText("$ 124.169.161", { exact: true }),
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
  await expect(
    page.getByRole("heading", { name: "12 contratos disponibles" }),
  ).toBeVisible();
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
    page.locator(".kpi-grid").getByText("$ 107.169.161", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("searchbox", { name: "Buscar registro de atención o agrupador" })
    .fill("cirugia");
  await expect(page.locator(".episode-table tbody tr")).toHaveCount(4);
  await page
    .getByRole("searchbox", { name: "Buscar registro de atención o agrupador" })
    .fill("");
  await page.getByRole("button", { name: "Página siguiente" }).click();
  await expect(page.getByText("Página 2 de 3")).toBeVisible();
  expect(calls()).toBe(3);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar resumen" }).click();
  expect((await download).suggestedFilename()).toContain("pfgp-resumen");
  await page.getByLabel("Fecha inicial", { exact: true }).fill("2026-10-01");
  await page.getByLabel("Fecha final", { exact: true }).fill("2026-10-20");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await expect.poll(calls).toBe(4);
  await openContract(page);
  await page.getByRole("button", { name: "Actualizar corte" }).click();
  await expect.poll(calls).toBe(9);
});

test("drill-down accesible y sin identidades", async ({ page }) => {
  await mock(page);
  await page.goto("/");
  await openContract(page);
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
  await page.getByRole("button", { name: "Revisar registros de atención" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Solo con alertas" }),
  ).toBeChecked();
});

test("servicios drill-down: filtros, búsqueda, paginación, teclado y responsive", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const calls = await mock(page);
  await page.goto("/");
  await openContract(page);
  const opener = page.getByRole("button", { name: "Abrir servicios de Registro de atención 0001", exact: true });
  await opener.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Registro de atención 0001", exact: true })).toBeVisible();
  await expect(dialog.locator("tbody tr")).toHaveCount(20);
  await expect(dialog.getByRole("status")).toHaveText("26 de 26 servicios");
  await dialog.getByRole("button", { name: "Página siguiente de servicios" }).click();
  await expect(dialog.locator("tbody tr")).toHaveCount(6);
  await dialog.getByRole("button", { name: "CUPS", exact: true }).click();
  await expect(dialog.locator("tbody tr")).toHaveCount(13);
  await expect(dialog.getByRole("button", { name: "CUPS", exact: true })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Medicamentos / Insumos", exact: true }).click();
  await expect(dialog.locator("tbody tr")).toHaveCount(13);
  await dialog.getByRole("button", { name: "Con alertas", exact: true }).click();
  await expect(dialog.locator("tbody tr")).toHaveCount(2);
  await expect(dialog.locator("tbody").getByText("ID repetido", { exact: true })).toHaveCount(1);
  await expect(dialog.locator("tbody").getByText("Valor $0", { exact: true })).toHaveCount(1);
  const search = dialog.getByRole("searchbox", { name: "Buscar servicio por nombre, código o ID" });
  await search.fill("cups-125");
  await expect(dialog.locator("tbody tr")).toHaveCount(1);
  await search.fill("SIN_COINCIDENCIAS");
  await expect(dialog.getByRole("heading", { name: "No hay servicios que coincidan" })).toBeVisible();
  await search.fill("");
  await dialog.getByRole("button", { name: "Todos (26)", exact: true }).click();
  await expect(dialog.locator("tbody tr")).toHaveCount(20);
  expect(calls()).toBe(4);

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
    await page.screenshot({ path: testInfo.outputPath(`drilldown-${size.name}.png`), animations: "disabled" });
  }
  await dialog.getByRole("button", { name: "Cerrar detalle" }).focus();
  await page.keyboard.press("Shift+Tab");
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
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
      body: JSON.stringify(current === "error" || current === "stale" ? { detail: "ERROR_REMOTO_PRIVADO" } : data),
    });
  });
  await page.goto("/");
  await openContract(page, 101);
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
  await expect(dialog.getByRole("status")).toContainText("Cargando trazabilidad");
  await expect.poll(() => requests).toBe(3);
  await page.keyboard.press("Escape");
  mode = "normal";
  await page.getByRole("button", { name: "Abrir servicios de Registro de atención 0024", exact: true }).click();
  await expect(dialog.locator("tbody tr")).toHaveCount(20);
  await page.waitForTimeout(800);
  await expect(dialog.getByRole("heading", { name: "Registro de atención 0024", exact: true })).toBeVisible();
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
    page.getByRole("heading", { name: "No hay registros de atención que coincidan" }),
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
    await expect(
      page.getByRole("heading", { name: "Del contrato al registro de atención" }),
    ).toBeVisible();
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
  await expect(page.locator(".reconciliation-summary")).toContainText("23 conciliados de 24 evaluables");
  await expect(page.locator(".reconciliation-summary")).toContainText("$ 50.000");
  const search = page.getByRole("searchbox", { name: "Buscar registro de atención o agrupador" });
  await search.fill("Registro de atención 0001");
  await expect(page.locator(".episode-table tbody tr")).toContainText("Conciliado");
  await page.getByRole("button", { name: "Ver detalle de Registro de atención 0001", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Diferencia residual", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Recuperación reportada", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Conciliado", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await search.fill("Registro de atención 0002");
  await expect(page.locator(".episode-table tbody tr")).toContainText("Por conciliar");
  await expect(page.locator(".episode-table tbody tr")).toContainText("$ 50.000");
  await page.getByRole("checkbox", { name: "Solo con alertas" }).check();
  await expect(page.locator(".episode-table tbody tr")).toHaveCount(1);
});

test("muestra las fechas solo en Período de análisis y avisa cuando hay cambios sin aplicar", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  const catalog = page.locator(".contracts-panel");
  await expect(catalog).toBeVisible();
  await expect(catalog).not.toContainText(/Consultado el|2026/);
  const period = page.getByRole("form", { name: "Período de análisis" });
  const start = period.getByLabel("Fecha inicial", { exact: true });
  const end = period.getByLabel("Fecha final", { exact: true });
  await start.fill("2026-10-01");
  await end.fill("2026-10-31");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await openContract(page);
  await expect(start).toHaveValue("2026-10-01");
  await expect(end).toHaveValue("2026-10-31");
  await expect(page.locator(".contract-strip")).not.toContainText("2026");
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
  await expect(page.locator(".reconciliation-summary")).toContainText("100 %");
  const levels = page.locator(".level-reconciliation");
  await expect(levels.getByRole("heading", { name: "Conciliación entre niveles", exact: true })).toBeVisible();
  const contractTable = page.getByRole("region", { name: "Conciliación del contrato", exact: true });
  await expect(contractTable.getByRole("row").filter({ hasText: "Contrato → agrupadores" })).toContainText("Conciliado");
  await expect(contractTable.getByRole("row").filter({ hasText: "Contrato → registros de atención" })).toContainText("Conciliado");
  await expect(levels.locator(".level-reconciliation-total strong")).toHaveText("$ 200");
  await page.getByText("Ver conciliación monetaria por agrupador", { exact: true }).click();
  const groups = page.getByRole("region", { name: "Conciliación monetaria por agrupador", exact: true });
  const hospital = groups.getByRole("row").filter({ hasText: "Hospitalización" });
  const icu = groups.getByRole("row").filter({ hasText: "UCI adultos" });
  await expect(hospital).toContainText("Con diferencia");
  await expect(hospital.getByRole("cell", { name: "$ 100", exact: true })).toBeVisible();
  await expect(icu).toContainText("Con diferencia");
  await expect(icu.getByRole("cell", { name: "$ -100", exact: true })).toBeVisible();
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
  const contractTable = page.getByRole("region", { name: "Conciliación del contrato", exact: true });
  const incomplete = contractTable.getByRole("row").filter({ hasText: "Contrato → agrupadores" });
  await expect(incomplete).toContainText("No evaluable");
  await expect(incomplete).not.toContainText("Conciliado");
  await expect(contractTable.getByRole("row").filter({ hasText: "Contrato → registros de atención" })).toContainText("Conciliado");
  await page.getByText("Ver conciliación monetaria por agrupador", { exact: true }).click();
  const row = page.getByRole("region", { name: "Conciliación monetaria por agrupador", exact: true }).getByRole("row").filter({ hasText: "Cirugía" });
  await expect(row).toContainText("No evaluable");
  await expect(row).not.toContainText("Conciliado");
  await expect(row.locator('abbr[title="No disponible"]')).toHaveCount(2);
});
