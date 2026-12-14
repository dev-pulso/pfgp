import { describe, expect, it } from "vitest";
import { drillDownFixture, fixture } from "../../e2e/fixture";
import { episodesForGroup, filterServices, indexPatientNames, patientRecord, patientRows, serviceSummary } from "./patient";

describe("Pacientes del agrupador", () => {
  it("prioriza el ordinal y busca el alias sin cruzar agrupadores homónimos", () => {
    const { agrupadores, episodios } = fixture();
    const group = { ...agrupadores[0], idAgrupador: null, ordinalAgrupador: 2, nombre: "EVENTOS" };
    const rows = episodios.slice(0, 3).map((episode, index) => ({
      ...episode, agrupador: group.nombre, idAgrupador: null, ordinalAgrupador: index === 0 ? 1 : 2,
    }));
    const members = episodesForGroup(rows, group);
    expect(members).toEqual(rows.slice(1));
    expect(patientRows(members, "atencion 0003")[0].episode).toBe(rows[2]);
    expect(patientRows(members, "Episodio 0001")).toEqual([]);
    expect(episodesForGroup(rows, { ...group, ordinalAgrupador: 3 })).toEqual([]);
  });

  it("asocia nombres por ordinal, permite homónimos y usa el alias si falta el nombre", () => {
    const members = fixture().episodios.slice(0, 3);
    const names = indexPatientNames(members, [
      { consecutivoIngreso: 3, nombrePaciente: "María Pérez" },
      { consecutivoIngreso: 1, nombrePaciente: "   MARIA   PEREZ  " },
      { consecutivoIngreso: 2, nombrePaciente: "   " },
    ])!;
    const rows = patientRows(members, "maria  perez", names);
    expect(rows.map(row => row.name)).toEqual(["MARIA PEREZ", "María Pérez"]);
    expect(rows.map(row => row.ordinal)).toEqual([1, 3]);
    expect(rows.every(row => row.duplicateName)).toBe(true);
    expect(patientRows(members, "0003", names)[0]).toMatchObject({ name: "María Pérez", duplicateName: true });
    expect(patientRows(members, "0002", names)[0]).toMatchObject({ alias: "Registro de atención 0002", name: undefined });
  });

  it("rechaza nombres si falta un ordinal, está repetido o pertenece a otro agrupador", () => {
    const members = fixture().episodios.slice(0, 2);
    const patient = { consecutivoIngreso: 1, nombrePaciente: "Nombre de prueba" };
    expect(indexPatientNames(members, [patient])).toBeNull();
    expect(indexPatientNames(members, [patient, patient])).toBeNull();
    expect(indexPatientNames(members, [patient, { ...patient, consecutivoIngreso: 3 }])).toBeNull();
  });

  it("conserva los nulos del origen y admite las respuestas anteriores", () => {
    const { episodio } = drillDownFixture();
    expect(patientRecord(episodio).billed).toBe(episodio.totalFacturadoCabecera);
    expect(patientRecord({
      ...episodio, diasEstanciaReportados: 0, facturadoReportado: null,
      totalRecuperado: 0, consumoBrutoServicios: null,
    })).toMatchObject({ stay: 0, billed: null, recovered: 0, consumption: null });
  });
});

describe("Consumo del paciente", () => {
  it("toma las cinco líneas mayores de todas las páginas sin eliminar cargos repetidos", () => {
    const { servicios, episodio } = drillDownFixture();
    const charges = servicios.map((item, i) => ({
      ...item, valorTotal: i === 24 ? 25 : i, id: i >= 24 ? "repetido" : String(i),
    }));
    const { top, lines, total } = serviceSummary(charges, episodio);
    expect(top.map((line) => line.value)).toEqual([25, 25, 23, 22, 21]);
    expect(top[0].service).toBe(charges[24]);
    expect(top[1].service).toBe(charges[25]);
    expect(lines[0].service).toBe(charges[0]);
    expect(total).toBe(326);
    const filtered = filterServices(lines, "TODOS", "sintetico");
    expect(filtered.matches).toHaveLength(26);
    expect(filtered.total).toBe(326);
    expect(filterServices(lines, "CUPS", "repetido").total).toBe(25);
    expect(filterServices(lines, "TODOS", "repetido")).toMatchObject({
      matches: [lines[24], lines[25]], total: 50,
    });
  });

  it("separa IDs con el mismo nombre y normaliza nombres solo cuando falta el ID", () => {
    const { servicios: [item], episodio } = drillDownFixture();
    const charges = [
      { idAgrupador: 0, nombreAgrupador: null },
      { idAgrupador: "0", nombreAgrupador: "UCI" },
      { idAgrupador: 12, nombreAgrupador: "UCI" },
      { idAgrupador: null, nombreAgrupador: "Cirugía  general" },
      { idAgrupador: " ", nombreAgrupador: "  CIRUGIA general " },
      { idAgrupador: null, nombreAgrupador: " " },
      { idAgrupador: null, nombreAgrupador: null },
    ].map((group) => ({ ...item, ...group, cantidad: 1.25, valorTotal: 5.5 }));
    const { grouped, units, total } = serviceSummary(charges, episodio);
    expect(grouped).toHaveLength(4);
    expect(units).toBe(8.75);
    expect(total).toBe(38.5);
    expect(grouped[0]).toMatchObject({ name: "UCI", id: "0", lines: 2, units: 2.5, total: 11 });
    expect(grouped[0].share).toBeCloseTo(100 * 2 / 7);
    expect(grouped[1]).toMatchObject({ name: "Cirugía general", lines: 2 });
    expect(grouped[2]).toMatchObject({ id: "", name: "", lines: 2 });
    expect(grouped[3]).toMatchObject({ name: "UCI", id: "12", lines: 1 });
  });

  it("evita porcentajes sin base y propaga los datos ausentes sin perder ceros", () => {
    const { servicios: [item], episodio } = drillDownFixture();
    const free = { ...item, cantidadReportada: 0, valorTotalReportado: 0 };
    const missing = { ...item, cantidadReportada: null, valorTotalReportado: null, valorProductoReportado: null };
    const summary = serviceSummary([free, missing], episodio);
    expect(summary).toMatchObject({ total: null, units: null });
    expect(summary.lines[1].price).toBeNull();
    expect(summary.top).toEqual([summary.lines[0]]);
    expect(summary.grouped[0]).toMatchObject({ lines: 2, share: null, total: null, units: null });
    expect(filterServices(summary.lines, "TODOS", "").total).toBeNull();
    expect(filterServices(summary.lines, "TODOS", "").matches).toEqual(summary.lines);
    expect(serviceSummary([free], episodio).grouped[0]).toMatchObject({ total: 0, units: 0, share: null });
    expect(serviceSummary([], { ...episodio, consumoBrutoServicios: null }).total).toBeNull();
  });
});
