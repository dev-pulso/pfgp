import { expect, test } from "@playwright/test";
import { catalogFixture, fixture, drillDownFixture, emptyAcostadoFixture, groupPatientsFixture } from "./fixture";

test("comparte el corte al navegar y solo lo renueva al actualizar o aplicar fechas", async ({ page }) => {
  let sourceCalls = 0;
  let nameCalls = 0;
  const cuts = new Map<string, string>();
  const usedCuts: string[] = [];
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/v1/**", async route => {
    const url = new URL(route.request().url());
    expect(route.request().method()).toBe("GET");
    const inicio = url.searchParams.get("inicio")!;
    const final = url.searchParams.get("final")!;
    const contract = Number(url.searchParams.get("idContrato"));
    const patients = url.pathname.match(/\/pfgp-analytics\/agrupadores\/(\d+)\/pacientes$/);
    const headers = {
      "X-PFGP-Privacy": patients || url.pathname.endsWith("/acostado/cargos") ? "pacientes-v1" : "aliases-v1",
      "Access-Control-Expose-Headers": "X-PFGP-Privacy",
    };
    if (url.pathname.endsWith("/contratos")) {
      const corteId = (++sourceCalls).toString(16).padStart(64, "0");
      cuts.set(corteId, `${inicio}/${final}`);
      await route.fulfill({ headers, json: { ...catalogFixture(inicio, final), corteId } });
      return;
    }
    const corteId = url.searchParams.get("corteId");
    expect(corteId).toBeTruthy();
    expect(cuts.get(corteId!)).toBe(`${inicio}/${final}`);
    usedCuts.push(corteId!);
    let json: unknown;
    const report = fixture(inicio, final, contract);
    report.metadata.corteId = corteId!;
    if (url.pathname.endsWith("/dashboard")) {
      json = report;
    } else if (patients) {
      nameCalls++;
      expect(patients[1]).toBe("1");
      expect(url.searchParams.get("centroId")).toBe("99");
      expect(url.searchParams.get("revision")).toBe(report.metadata.revision);
      json = groupPatientsFixture(report, Number(patients[1]), { 1: "María López" });
    } else if (url.pathname.includes("/episodio/")) {
      expect(url.searchParams.get("revision")).toBe(report.metadata.revision);
      json = drillDownFixture(inicio, final, contract, Number(url.pathname.split("/").at(-1)));
    } else {
      json = emptyAcostadoFixture(inicio, final, contract);
    }
    await route.fulfill({ headers, json });
  });
  const openContract = async (id = 100) => {
    await page.getByRole("button", { name: `Ver contrato TEST-PFGP-${id}`, exact: true }).click();
    await expect(page.locator(".contract-code")).toHaveText(`CONTRATO TEST-PFGP-${id}`);
  };
  const openBed = async () => {
    await page.getByRole("link", { name: "Acostado", exact: true }).click();
    await expect(page.locator("#acostado").getByRole("heading", { name: "Sin ingresos en acostado" })).toBeVisible();
  };
  const openEpisode = async () => {
    const before = nameCalls;
    await page.getByRole("button", { name: "Ver pacientes de Hospitalización" }).click();
    await page.getByRole("button", { name: "Ver detalle de María López" }).click();
    await expect(page.getByRole("dialog").getByRole("heading", { name: "María López" })).toBeVisible();
    await expect(page.locator(".top-services li")).toHaveCount(5);
    await page.keyboard.press("Escape");
    expect(nameCalls).toBe(before + 1);
  };
  await page.goto("/");
  await openContract();
  await openBed();
  expect(nameCalls).toBe(0);
  await expect(page.locator("#acostado").getByRole("button", { name: /Consultar acostado|Releer acostado/ })).toHaveCount(0);
  await openEpisode();
  await expect(page.locator("#simulador")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Una nueva perspectiva para tu PGP." })).toHaveCount(0);
  await expect(page.getByRole("navigation").getByRole("link", { name: /simulador|renegociación/i })).toHaveCount(0);
  await page.getByRole("button", { name: "Volver a contratos", exact: true }).click();
  await openContract(101);
  await openBed();
  expect(sourceCalls).toBe(1);
  expect(new Set(usedCuts)).toEqual(new Set(["1".padStart(64, "0")]));
  await page.getByRole("button", { name: "Actualizar corte", exact: true }).click();
  await expect(page.locator(".contract-code")).toHaveText("CONTRATO TEST-PFGP-101");
  await openBed();
  await openEpisode();
  expect(sourceCalls).toBe(2);
  expect(usedCuts.at(-1)).toBe("2".padStart(64, "0"));
  await page.getByLabel("Fecha inicial", { exact: true }).fill("2027-02-03");
  await page.getByLabel("Fecha final", { exact: true }).fill("2027-02-04");
  await page.getByRole("button", { name: "Aplicar período", exact: true }).click();
  await openContract();
  await openBed();
  expect(sourceCalls).toBe(3);
  expect(nameCalls).toBe(2);
  expect(usedCuts.at(-1)).toBe("3".padStart(64, "0"));
});
