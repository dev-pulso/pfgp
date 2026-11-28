import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { catalogFixture, fixture } from "./fixture";
import type { AcostadoReport } from "../src/api/acostado";
const privacyHeaders = { "X-PFGP-Privacy": "aliases-v1", "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "X-PFGP-Privacy" };

function received(inicio: string, final: string, idContrato: number): AcostadoReport {
  return {
    inicio, final, centroId: 99, idContrato, fuente: "acostado", fechaCargosValidada: false,
    consultaRecibidaEn: "2026-11-17T17:00:00Z", totalCargos: 3, registrosIngreso: 2, registrosSinDetalle: 0,
    valorTotal: 970, sumaServicios: 950, diferenciaCabecera: -20, valorInsumosMedicamentos: 50, valorServicios: 900,
    cargosEnCero: 0, cargosNegativos: 0, cargosSinImporte: 0,
    cargos: [
      { ordinal: 1, ingresoOrdinal: 1, episodio: "Estancia 0001", fecha: null, diasEstancia: 5, codigo: "MEDICAMENTOS", nombre: "Insumo sintético", tipo: "INSUMO_MEDICAMENTO", cantidad: 2, valorUnitario: 25, valorTotal: 50, idAgrupador: 2, nombreAgrupador: "HOSPITALIZACION" },
      { ordinal: 2, ingresoOrdinal: 1, episodio: "Estancia 0001", fecha: null, diasEstancia: 5, codigo: "TEST-CUPS", nombre: "Procedimiento sintético", tipo: "SERVICIO", cantidad: 1, valorUnitario: 200, valorTotal: 200, idAgrupador: null, nombreAgrupador: null },
      { ordinal: 3, ingresoOrdinal: 2, episodio: "Estancia 0002", fecha: null, diasEstancia: 8, codigo: "OTHER-CUPS", nombre: "Servicio exclusivo del segundo ingreso", tipo: "SERVICIO", cantidad: 1, valorUnitario: 700, valorTotal: 700, idAgrupador: 1, nombreAgrupador: "EVENTOS" },
    ],
    ingresos: [
      { consecutivoIngreso: 1122001, nombrePaciente: "PACIENTE SINTETICO UNO", ordinal: 1, episodio: "Estancia 0001", diasEstancia: 5, valorReportado: 250, sumaServicios: 250, diferenciaCabecera: 0, totalCargos: 2, detalleDisponible: true,
        agrupadores: [{ idAgrupador: 2, nombre: "HOSPITALIZACION", totalCargos: 1, valorTotal: 50 }, { idAgrupador: null, nombre: null, totalCargos: 1, valorTotal: 200 }] },
      { consecutivoIngreso: 1122002, nombrePaciente: "PACIENTE SINTETICO DOS", ordinal: 2, episodio: "Estancia 0002", diasEstancia: 8, valorReportado: 720, sumaServicios: 700, diferenciaCabecera: -20, totalCargos: 1, detalleDisponible: true,
        agrupadores: [{ idAgrupador: 1, nombre: "EVENTOS", totalCargos: 1, valorTotal: 700 }] },
    ],
  };
}

type State = { mode: "success" | "absent" | "empty" | "missing" | "many"; requests: URL[]; calls: URL[] };
async function mock(page: Page, state: State) {
  await page.route("**/api/v1/**", async route => {
    const url = new URL(route.request().url());
    state.calls.push(url);
    const inicio = url.searchParams.get("inicio")!, final = url.searchParams.get("final")!;
    if (url.pathname.endsWith("/acostado/cargos")) {
      state.requests.push(url);
      expect(url.searchParams.get("centroId")).toBe("99");
      expect(url.searchParams.get("corteId")).toBe("c".repeat(64));
      if (state.mode === "absent") {
        await route.fulfill({ status: 404, headers: privacyHeaders, json: { detail: { code: "ACOSTADO_NOT_AVAILABLE", message: "PROVIDER_PRIVATE" } } });
        return;
      }
      const data = received(inicio, final, Number(url.searchParams.get("idContrato")));
      if (state.mode === "empty") Object.assign(data, { totalCargos: 0, registrosIngreso: 0, valorTotal: 0, sumaServicios: 0, diferenciaCabecera: 0, valorInsumosMedicamentos: 0, valorServicios: 0, cargos: [], ingresos: [] });
      if (state.mode === "missing") {
        Object.assign(data, { totalCargos: 0, registrosSinDetalle: 1, sumaServicios: null, diferenciaCabecera: null, valorInsumosMedicamentos: null, valorServicios: null, cargos: [] });
        data.ingresos[0] = { ...data.ingresos[0], totalCargos: 0, detalleDisponible: false, sumaServicios: null, diferenciaCabecera: null, agrupadores: [] };
        data.ingresos[0].consecutivoIngreso = null;
        data.ingresos[0].nombrePaciente = null;
        data.ingresos[1] = { ...data.ingresos[1], totalCargos: 0, sumaServicios: 0, diferenciaCabecera: -720, agrupadores: [] };
      }
      if (state.mode === "many") {
        data.cargos = Array.from({ length: 26 }, (_, index) => ({ ...data.cargos[0], ordinal: index + 1, nombre: `Insumo sintético ${index + 1}` }));
        data.ingresos[0] = { ...data.ingresos[0], totalCargos: 26, sumaServicios: 1300, diferenciaCabecera: 1050, agrupadores: [{ idAgrupador: 2, nombre: "HOSPITALIZACION", totalCargos: 26, valorTotal: 1300 }] };
        data.ingresos = Array.from({ length: 22 }, (_, index) => ({ ...data.ingresos[0], ordinal: index + 1, consecutivoIngreso: 1122001 + index, episodio: `Estancia ${String(index + 1).padStart(4, "0")}`,
          ...(index ? { totalCargos: 0, valorReportado: 0, sumaServicios: 0, diferenciaCabecera: 0, agrupadores: [] } : {}) }));
        Object.assign(data, { totalCargos: 26, registrosIngreso: 22, valorTotal: 250, sumaServicios: 1300, diferenciaCabecera: 1050, valorInsumosMedicamentos: 1300, valorServicios: 0 });
      }
      await route.fulfill({ json: data, headers: { ...privacyHeaders, "X-PFGP-Privacy": "pacientes-v1" } });
    } else if (url.pathname.endsWith("/contratos")) {
      await route.fulfill({ json: catalogFixture(inicio, final), headers: privacyHeaders });
    } else if (url.pathname.endsWith("/dashboard")) {
      await route.fulfill({ json: fixture(inicio, final, Number(url.searchParams.get("idContrato"))), headers: privacyHeaders });
    } else await route.abort();
  });
}

async function openContract(page: Page) {
  await page.getByRole("button", { name: "Ver contrato TEST-PFGP-100", exact: true }).click();
  await page.getByRole("link", { name: "Acostado", exact: true }).click();
}

test("opens admission groups and services from the same cut without additional requests", async ({ page }) => {
  const state: State = { mode: "success", requests: [], calls: [] };
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mock(page, state);
  await page.goto("/");
  await page.getByRole("button", { name: "Ver contrato TEST-PFGP-100", exact: true }).click();
  const panel = page.locator("#acostado");
  await expect(panel.getByRole("heading", { name: "Ingresos en acostado" })).toBeVisible();
  expect(state.requests).toHaveLength(1);
  const before = state.calls.length;
  await expect(panel.getByRole("note")).toContainText("pueden corresponder a otro período");
  await expect(panel.getByRole("button", { name: /Consultar acostado|Releer acostado/ })).toHaveCount(0);
  const table = panel.getByRole("region", { name: "Ingresos de Acostado", exact: true });
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await expect(table.getByRole("button")).toHaveCount(2);
  await expect(table.getByRole("row").filter({ hasText: "Ingreso 1122001" })).toContainText("PACIENTE SINTETICO UNO");
  await expect(table.getByRole("row").filter({ hasText: "Ingreso 1122002" })).toContainText("PACIENTE SINTETICO DOS");
  await expect(panel.getByText("Estancia 0001", { exact: true })).toHaveCount(0);
  await expect(table.getByRole("row").filter({ hasText: "Ingreso 1122002" })).toContainText("$ -20");
  await page.getByRole("link", { name: "Acostado", exact: true }).click();
  await expect(panel.getByRole("heading", { name: "Ingresos en acostado" })).toBeInViewport();
  await panel.screenshot({ path: test.info().outputPath("acostado-ingresos.png") });
  const opener = table.getByRole("button", { name: "Ver detalle del ingreso 1122001", exact: true });
  await opener.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Ingreso 1122001", exact: true })).toBeVisible();
  await expect(dialog.getByRole("rowheader", { name: "HOSPITALIZACION", exact: true })).toBeVisible();
  await expect(dialog.getByRole("rowheader", { name: "Sin agrupador informado", exact: true })).toBeVisible();
  await expect(dialog.getByText("EVENTOS", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cerrar detalle de acostado" })).toBeFocused();
  await dialog.screenshot({ path: test.info().outputPath("acostado-agrupadores.png") });
  await dialog.getByRole("button", { name: "Servicios", exact: true }).click();
  await expect(dialog.getByRole("cell", { name: "No informada", exact: true })).toHaveCount(2);
  await expect(dialog.getByText("Servicio exclusivo del segundo ingreso")).toHaveCount(0);
  await dialog.getByLabel("Tipo de cargo", { exact: true }).selectOption("SERVICIO");
  await expect(dialog.getByRole("cell", { name: /Procedimiento sintético/ })).toBeVisible();
  await expect(dialog.getByRole("cell", { name: /Insumo sintético/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await table.getByRole("button", { name: "Ver detalle del ingreso 1122002", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Agrupadores", exact: true })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Servicios", exact: true }).click();
  await expect(dialog.getByRole("cell", { name: /Servicio exclusivo del segundo ingreso/ })).toBeVisible();
  await expect(dialog.getByRole("cell", { name: /Procedimiento sintético/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await panel.getByRole("searchbox").fill("1122002");
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(table).toContainText("Ingreso 1122002");
  await panel.getByRole("searchbox").fill("sintetico uno");
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(table).toContainText("Ingreso 1122001");
  await expect(table).not.toContainText("PACIENTE SINTETICO DOS");
  expect(state.calls).toHaveLength(before);
  await page.getByLabel("Fecha inicial", { exact: true }).fill("2027-02-03");
  await page.getByLabel("Fecha final", { exact: true }).fill("2027-02-03");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await openContract(page);
  await expect(panel.getByRole("heading", { name: "Ingresos en acostado" })).toBeVisible();
  expect(state.requests.at(-1)?.searchParams.get("inicio")).toBe("2027-02-03");
  expect(state.requests.at(-1)?.searchParams.get("final")).toBe("2027-02-03");
  await expect(panel.getByRole("searchbox")).toHaveValue("");
});

test("distinguishes absent and empty blocks", async ({ page }) => {
  const state: State = { mode: "absent", requests: [], calls: [] };
  await mock(page, state);
  await page.goto("/");
  await openContract(page);
  const panel = page.locator("#acostado");
  await expect(panel.getByRole("heading", { name: "Acostado no disponible" })).toBeVisible();
  await expect(page.getByText("PROVIDER_PRIVATE")).toHaveCount(0);
  state.mode = "empty";
  await page.getByRole("button", { name: "Actualizar corte", exact: true }).click();
  await expect(panel.getByRole("heading", { name: "Sin ingresos en acostado" })).toBeVisible();
});

test("retains admissions with missing or explicitly empty services", async ({ page }) => {
  const state: State = { mode: "missing", requests: [], calls: [] };
  await mock(page, state);
  await page.goto("/");
  await openContract(page);
  const panel = page.locator("#acostado");
  await expect(panel.locator("tbody tr")).toHaveCount(2);
  await expect(panel.getByRole("row").filter({ hasText: "Ingreso no informado" })).toContainText("Sin detalle");
  await expect(panel.getByRole("row").filter({ hasText: "Ingreso no informado" })).toContainText("Nombre no informado");
  await panel.getByRole("button", { name: "Ver detalle del ingreso no informado", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Ingreso no informado", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("El detalle de servicios de este ingreso no está disponible.");
  await page.keyboard.press("Escape");
  await panel.getByRole("button", { name: "Ver detalle del ingreso 1122002", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Este ingreso no tiene servicios registrados.");
  expect(state.requests).toHaveLength(1);
});

test("paginates admissions and services, supports mobile and accessible dialogs", async ({ page }) => {
  const state: State = { mode: "many", requests: [], calls: [] };
  await mock(page, state);
  await page.goto("/");
  await openContract(page);
  const panel = page.locator("#acostado");
  await expect(panel.locator("tbody tr")).toHaveCount(20);
  await panel.getByRole("button", { name: "Ingresos siguientes", exact: true }).click();
  await expect(panel.locator("tbody tr")).toHaveCount(2);
  await panel.getByRole("button", { name: "Ingresos anteriores", exact: true }).click();
  expect((await new AxeBuilder({ page }).include("#acostado").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
  await panel.getByRole("button", { name: "Ver detalle del ingreso 1122001", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Servicios", exact: true }).click();
  await expect(dialog.locator("tbody tr")).toHaveCount(20);
  await dialog.getByRole("button", { name: "Servicios siguientes de acostado", exact: true }).click();
  await expect(dialog.locator("tbody tr")).toHaveCount(6);
  await dialog.getByRole("searchbox").fill("Insumo sintético 26");
  await expect(dialog.locator("tbody tr")).toHaveCount(1);
  expect((await new AxeBuilder({ page }).include(".acostado-dialog").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await dialog.getByRole("cell", { name: /Insumo sintético 26/ }).scrollIntoViewIfNeeded();
  await dialog.screenshot({ path: test.info().outputPath("acostado-servicios-mobile.png") });
  await page.keyboard.press("Escape");
  expect(state.requests).toHaveLength(1);
});
