import { expect, test, type Page } from "@playwright/test";
import { catalogFixture, fixture } from "./fixture";
const privacyHeaders = { "X-PFGP-Privacy": "aliases-v1", "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "X-PFGP-Privacy" };

function cargos(inicio: string, final: string, idContrato: number) {
  return {
    inicio, final, centroId: 99, idContrato, baseFecha: "fechaOrden", zonaHoraria: "America/Bogota",
    consultaRecibidaEn: "2026-11-14T17:00:00Z", totalCargos: 2, registrosIngreso: 1,
    valorTotal: 250, valorInsumosMedicamentos: 50, valorServicios: 200, cargosEnCero: 0, cargosNegativos: 0,
    diario: inicio === final ? [{ fecha: inicio, cargos: 2, valorTotal: 250 }] : [
      { fecha: inicio, cargos: 1, valorTotal: 50 }, { fecha: final, cargos: 1, valorTotal: 200 },
    ],
    cargos: [
      { ordinal: 1, episodio: "Estancia 0001", fecha: inicio, codigo: "MEDICAMENTOS", nombre: "Insumo sintético", tipo: "INSUMO_MEDICAMENTO", cantidad: 2, valorUnitario: 25, valorTotal: 50 },
      { ordinal: 2, episodio: "Estancia 0001", fecha: final, codigo: "TEST-CUPS", nombre: "Procedimiento sintético", tipo: "SERVICIO", cantidad: 1, valorUnitario: 200, valorTotal: 200 },
    ],
  };
}

async function mock(page: Page, state: { mode: "success" | "disabled" | "empty"; requests: URL[] }) {
  await page.route("**/api/v1/**", async route => {
    const url = new URL(route.request().url());
    const inicio = url.searchParams.get("inicio")!, final = url.searchParams.get("final")!;
    if (url.pathname.endsWith("/acostado/cargos")) {
      state.requests.push(url);
      expect(url.searchParams.get("centroId")).toBe("99");
      if (state.mode === "disabled") {
        await route.fulfill({ status: 503, headers: privacyHeaders, json: { detail: { code: "ACOSTADO_UNAVAILABLE", message: "PROVIDER_PRIVATE" } } });
        return;
      }
      const data = cargos(inicio, final, Number(url.searchParams.get("idContrato")));
      if (state.mode === "empty") Object.assign(data, { totalCargos: 0, registrosIngreso: 0, valorTotal: 0, valorInsumosMedicamentos: 0, valorServicios: 0, diario: [], cargos: [] });
      await route.fulfill({ json: data, headers: privacyHeaders });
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

test("consults dynamic dates, filters details and refreshes without mixing ranges", async ({ page }) => {
  const state = { mode: "success" as const, requests: [] as URL[] };
  await mock(page, state);
  await page.goto("/");
  await openContract(page);
  const panel = page.locator("#acostado");
  await expect(panel.getByRole("heading", { name: "Detalle de cargos" })).toBeVisible();
  await expect(panel.getByText("$ 250", { exact: true }).first()).toBeVisible();
  await panel.screenshot({ path: test.info().outputPath("acostado-preview.png") });
  await panel.getByLabel("Tipo de cargo", { exact: true }).selectOption("SERVICIO");
  await expect(panel.getByRole("cell", { name: /Procedimiento sintético/ })).toBeVisible();
  await expect(panel.getByRole("cell", { name: /Insumo sintético/ })).toHaveCount(0);
  await page.getByLabel("Fecha inicial", { exact: true }).fill("2027-02-03");
  await page.getByLabel("Fecha final", { exact: true }).fill("2027-02-03");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await openContract(page);
  await expect(panel.getByRole("heading", { name: "Detalle de cargos" })).toBeVisible();
  expect(state.requests.at(-1)?.searchParams.get("inicio")).toBe("2027-02-03");
  expect(state.requests.at(-1)?.searchParams.get("final")).toBe("2027-02-03");
  await expect(panel.getByRole("cell", { name: /Insumo sintético/ })).toBeVisible();
});

test("unavailable source is distinct from an empty report and works on mobile", async ({ page }) => {
  const state = { mode: "disabled" as "success" | "disabled" | "empty", requests: [] as URL[] };
  await mock(page, state);
  await page.goto("/");
  await openContract(page);
  const panel = page.locator("#acostado");
  await expect(panel.getByRole("heading", { name: "Consulta por fecha pendiente de habilitar" })).toBeVisible();
  await expect(page.getByText("PROVIDER_PRIVATE")).toHaveCount(0);
  await expect(panel.getByRole("heading", { name: "Valor de los cargos" })).toHaveCount(0);
  state.mode = "empty";
  await panel.getByRole("button", { name: "Consultar cargos" }).click();
  await expect(panel.getByRole("heading", { name: "Sin cargos en este período" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
