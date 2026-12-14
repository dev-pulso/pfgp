"""Financial report built from one source response with explicit monetary bases."""
from datetime import date, datetime, timezone
import hashlib
import hmac
import json
import secrets
from app.adapters.eklipse_client import EklipseClient
from app.services.source_cuts import source_cuts, StaleReportError
from app.services.financial_calculations import (
    ZERO, TOLERANCE, decimal, legacy, complete_sum, percentage, portion,
    json_numbers, quantile, financial_summary, exposure, temporal_references, concentration,
    legacy_rows, hierarchy_reconciliation,
)

_REVISION_KEY = secrets.token_bytes(32)


class NoDataError(ValueError):
    pass


class MultipleContractsError(ValueError):
    pass


class PfgpAnalyticsService:
    def __init__(self, client: EklipseClient):
        self.client = client

    @staticmethod
    def _received_timestamp():
        return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    async def _fetch_source(self, inicio, final, centro_id):
        source = await self.client.fetch_data(inicio, final, centro_id)
        received_at = self._received_timestamp()
        if not isinstance(source, dict) or not isinstance(source.get("facturado"), list):
            raise ValueError("Estructura incompatible.")
        for key in ("facturado", "acostado"):
            records = source.get(key)
            if records is None and key == "acostado":
                continue
            if not isinstance(records, list):
                raise ValueError("Estructura incompatible.")
            identifiers = set()
            for record in records:
                identifier = record.get("idContrato") if isinstance(record, dict) else None
                if isinstance(identifier, bool) or not str(identifier).isdigit():
                    raise ValueError("Identificador inválido.")
                if int(identifier) in identifiers:
                    raise MultipleContractsError("Identificador repetido.")
                identifiers.add(int(identifier))
        return source, received_at

    @staticmethod
    def _bed(source, identifier):
        return next((c for c in (source.get("acostado") or []) if int(c["idContrato"]) == identifier), None)

    @staticmethod
    def _select(source, identifier=None):
        contracts = source["facturado"]
        if identifier is not None:
            contracts = [c for c in contracts if int(c["idContrato"]) == identifier]
        if not contracts:
            raise NoDataError("Contrato no disponible.")
        if len(contracts) > 1:
            raise MultipleContractsError("Selecciona un contrato.")
        return contracts[0]

    @staticmethod
    def _revision(contract, inicio, final, bed=None):
        # El orden de acostado no define alias y puede variar entre consultas.
        if bed is not None and isinstance(bed.get("iteracciones"), list):
            bed = {**bed, "iteracciones": sorted(
                bed["iteracciones"],
                key=lambda row: json.dumps(row, sort_keys=True, ensure_ascii=True, allow_nan=False),
            )}
        snapshot = json.dumps([inicio, final, contract, bed], sort_keys=True, ensure_ascii=True, allow_nan=False)
        return hmac.new(_REVISION_KEY, snapshot.encode(), hashlib.sha256).hexdigest()

    def _verified_contract(self, source, inicio, final, id_contrato, revision):
        contract = self._select(source, id_contrato)
        bed = self._bed(source, id_contrato)
        if not hmac.compare_digest(self._revision(contract, inicio, final, bed), revision):
            raise StaleReportError("El corte cambió.")
        return contract

    @staticmethod
    def _ordered_episodes(contract):
        # El orden estable conserva la posición de origen en empates, incluso entre agrupadores.
        rows = [
            (ordinal, group, episode)
            for ordinal, group in enumerate(legacy_rows(contract, "agrupadores"), 1)
            for episode in legacy_rows(group, "iteracciones")
        ]
        rows.sort(key=lambda row: legacy(row[2].get("totalFacturado")), reverse=True)
        return rows

    def get_group_patients(self, inicio, final, centro_id, ordinal_agrupador, id_contrato, revision, corte_id):
        source, _ = source_cuts.get(corte_id, inicio, final, centro_id)
        contract = self._verified_contract(source, inicio, final, id_contrato, revision)
        if not 1 <= ordinal_agrupador <= len(legacy_rows(contract, "agrupadores")):
            raise NoDataError("Agrupador no disponible.")
        patients = []
        for alias, (ordinal, _, episode) in enumerate(self._ordered_episodes(contract), 1):
            if ordinal != ordinal_agrupador:
                continue
            name = episode.get("nombreCompletoPaciente")
            patients.append({
                "consecutivoIngreso": alias,
                "nombrePaciente": (" ".join(name.split()) or None) if isinstance(name, str) else None,
            })
        return {
            "inicio": inicio, "final": final, "centroId": centro_id, "idContrato": id_contrato,
            "corteId": corte_id, "revision": revision, "ordinalAgrupador": ordinal_agrupador, "pacientes": patients,
        }

    def _catalog(self, source, inicio, final, centro_id, consulta_recibida_en=None):
        rows = []
        for contract in source["facturado"]:
            groups = legacy_rows(contract, "agrupadores")
            limits = complete_sum(decimal(g.get("limite")) for g in groups) if groups else None
            rows.append({
                "idContrato": int(contract["idContrato"]),
                "codigoContrato": str(contract.get("codigoContrato") or ""),
                "nombreContrato": str(contract.get("nombreContrato") or "").strip(),
                "totalFacturadoContrato": decimal(contract.get("totalFacturado")),
                "presupuestoTotalLimite": limits,
                "totalRecuperado": decimal(contract.get("totalRecuperado")),
                "cantidadIteracciones": decimal(contract.get("cantidadIteracciones")),
                "totalDiferencia": decimal(contract.get("totalDiferencia")),
                "porcentajeDiferencia": decimal(contract.get("porcentajeDiferencia")),
                "cantidadAgrupadores": len(groups),
                "resumenFinanciero": financial_summary(contract),
                "exposicion": exposure(contract, self._bed(source, int(contract["idContrato"]))),
            })
        return json_numbers({"inicio": inicio, "final": final, "centroId": centro_id,
                             "consultaRecibidaEn": consulta_recibida_en or self._received_timestamp(),
                             "totalContratos": len(rows), "contratos": rows})

    async def list_contracts(self, inicio, final, centro_id):
        source, received_at = await self._fetch_source(inicio, final, centro_id)
        catalog = self._catalog(source, inicio, final, centro_id, received_at)
        catalog["corteId"] = source_cuts.save(source, inicio, final, centro_id, received_at)
        return catalog

    async def generate_contract_report(self, inicio, final, centro_id, id_contrato=None, corte_id=None):
        if corte_id is None:
            source, received_at = await self._fetch_source(inicio, final, centro_id)
            corte_id = source_cuts.save(source, inicio, final, centro_id, received_at)
        else:
            source, received_at = source_cuts.get(corte_id, inicio, final, centro_id)
        if id_contrato is None and len(source["facturado"]) > 1:
            return {**self._catalog(source, inicio, final, centro_id, received_at), "corteId": corte_id}
        contract = self._select(source, id_contrato)
        report = self._build_report(contract, inicio, final, self._bed(source, int(contract["idContrato"])), received_at)
        report["metadata"]["corteId"] = corte_id
        return report

    @staticmethod
    def _services(raw):
        services, seen = [], set()
        for service in raw:
            identifier = str(service.get("id", ""))
            code = str(service.get("codigo", "")).strip()
            group_id, group_name = service.get("idAgrupador"), service.get("nombreAgrupador")
            if isinstance(group_id, str):
                group_id = group_id.strip() or None
            quantity = decimal(service.get("cantidad"))
            price = decimal(service.get("valorProducto"))
            total = decimal(service.get("valorTotal"))
            services.append({
                "id": identifier, "codigo": code, "nombre": str(service.get("nombre", "")).strip(),
                "idAgrupador": group_id,
                "nombreAgrupador": (group_name.strip() or None) if isinstance(group_name, str) else None,
                "tipo": "INSUMO/MEDICAMENTO" if code == "MEDICAMENTOS" else "PROCEDIMIENTO/CUPS",
                "cantidadReportada": quantity, "valorProductoReportado": price, "valorTotalReportado": total,
                "cantidad": quantity or ZERO, "valorProducto": price or ZERO, "valorTotal": total or ZERO,
                "importeEntidad": portion(service, "valorEntidad"), "importePaciente": portion(service, "valorPaciente"),
                "es_duplicado": identifier in seen, "es_cero": (total or ZERO) == 0 and (price or ZERO) > 0,
            })
            seen.add(identifier)
        return services

    @staticmethod
    def _episode_metrics(alias, ordinal, group, episode, services):
        services_available = isinstance(episode.get("servicios"), list)
        service_total = sum((s["valorTotal"] for s in services), ZERO)
        exact_billed = decimal(episode.get("totalFacturado"))
        episode_billed = exact_billed or ZERO
        episode_cme = decimal(episode.get("CMEContratado"))
        recovered = decimal(episode.get("totalRecuperado"))
        detail = complete_sum(s["valorTotalReportado"] for s in services) if services_available else None
        residual = detail - exact_billed - recovered if detail is not None and exact_billed is not None and recovered is not None else None
        meds = sum((s["valorTotal"] for s in services if s["codigo"] == "MEDICAMENTOS"), ZERO)
        reported_stay = decimal(episode.get("diasEstancia"))
        stay = int(reported_stay or ZERO)
        return {
            "idAgrupador": group.get("id"), "ordinalAgrupador": ordinal,
            "consecutivoIngreso": alias, "paciente": f"Episodio {alias:04d}",
            "agrupador": str(group.get("nombre", "")).strip(), "fechaIngreso": "",
            "diasEstancia": stay, "totalFacturadoCabecera": episode_billed,
            "diasEstanciaReportados": reported_stay, "facturadoReportado": exact_billed,
            "consumoBrutoServicios": detail,
            "totalRecuperado": recovered, "sumaServiciosDetalle": service_total,
            "discrepanciaIntegridad": service_total - episode_billed, "discrepanciaResidual": residual,
            "importeEntidadServicios": complete_sum(s["importeEntidad"] for s in services) if services_available else None,
            "importePacienteServicios": complete_sum(s["importePaciente"] for s in services) if services_available else None,
            "montoDuplicadoDetectado": sum((s["valorTotal"] for s in services if s["es_duplicado"]), ZERO),
            "cmeContratado": episode_cme,
            "ratioSeveridadCME": round(exact_billed / episode_cme, 2) if exact_billed is not None and episode_cme is not None and episode_cme > 0 else None,
            "costoDiarioEstancia": round(episode_billed / stay, 0) if stay > 0 else episode_billed,
            "gastoInsumos": meds, "indicePresionInsumosPct": percentage(meds, service_total) or ZERO,
        }

    def _build_report(self, contract, inicio, final, bed=None, consulta_recibida_en=None):
        days = max(1, (date.fromisoformat(final) - date.fromisoformat(inicio)).days + 1)
        progress = decimal(days) / 30 * 100
        groups, episodes, all_services, raw_values, raw_service_values = [], [], [], [], []
        residuals, dirty_names, pareto = [], 0, {}
        for ordinal, group in enumerate(legacy_rows(contract, "agrupadores"), start=1):
            group_ref = {"idAgrupador": group.get("id"), "ordinalAgrupador": ordinal}
            name = str(group.get("nombre", "")).strip()
            dirty_names += int("\n" in str(group.get("nombre", "")) or "\r" in str(group.get("nombre", "")))
            raw_episodes = legacy_rows(group, "iteracciones")
            values = [decimal(e.get("totalFacturado")) for e in raw_episodes]
            raw_values.extend(values)
            observations = [v for v in values if v is not None]
            count = len(raw_episodes)
            actual_billed, actual_limit = decimal(group.get("totalFacturado")), decimal(group.get("limite"))
            actual_count = decimal(group.get("cantidadEventosContratados"))
            reported_count = decimal(group.get("cantidadIteracciones"))
            weight = decimal(group.get("peso"))
            billed, limit, contracted = actual_billed or ZERO, actual_limit or ZERO, actual_count or ZERO
            iterations = int(reported_count or ZERO)
            cme = decimal(group.get("CMEContratado"))
            execution = percentage(billed, limit) or ZERO
            burn = round(execution / progress, 2) if limit > 0 else None
            valid_drivers = cme is not None and cme > 0 and actual_count is not None and actual_count > 0
            groups.append({
                **group_ref, "nombre": name, "peso": weight or ZERO, "pesoReportado": weight,
                "limitePresupuestalReportado": actual_limit, "eventosContratadosReportados": actual_count,
                "iteracionesReportadasOrigen": reported_count,
                "cmeFacturado": decimal(group.get("CMEFacturado")),
                "diferenciaEventos": decimal(group.get("diferenciaEventos")),
                "totalDiferencia": decimal(group.get("totalDiferencia")),
                "porcentajeDiferencia": decimal(group.get("porcentajeDiferencia")),
                "limitePresupuestal": limit, "totalFacturado": billed, "totalRecuperado": legacy(group.get("totalRecuperado")),
                "eventosContratados": contracted, "iteracionesReportadasAPI": iterations,
                "iteracionesRealesJSON": count, "cmeContratado": cme, "porcentajeEjecutado": execution,
                "burnRateRatio": burn, "proyeccionCierre30Dias": round(billed / days * 30, 0),
                "deficitProyectado": round(limit - billed / days * 30, 0) if limit > 0 else None,
                "discrepanciaConteoEventos": iterations - count,
                "cumplimientoFrecuenciaPct": percentage(decimal(count), contracted),
                "cmeRealPromedio": round(billed / count, 0) if count else ZERO,
                "estadoAlerta": "HUERFANO_SIN_TECHO" if limit == 0 else "DESBORDADO_CRITICO" if execution > 100 else "RIESGO_SOBRECOSTO" if burn and burn > 1 else "CONTROLADO",
                "efectoVolumen": (count - actual_count) * cme if valid_drivers else None,
                "efectoValor": actual_billed - count * cme if valid_drivers and actual_billed is not None else None,
                "diferenciaPresupuestoImplicito": actual_count * cme - actual_limit if valid_drivers and actual_limit is not None else None,
                "medianaFacturacion": quantile(observations, .5), "p90Facturacion": quantile(observations, .9),
                "cantidadObservaciones": len(observations),
            })
        for alias, (ordinal, group, episode) in enumerate(self._ordered_episodes(contract), 1):
            if not isinstance(episode.get("servicios"), list):
                raw_service_values.append(None)
            services = self._services(legacy_rows(episode, "servicios"))
            raw_service_values.extend(s["valorTotalReportado"] for s in services)
            all_services.extend(services)
            metrics = self._episode_metrics(alias, ordinal, group, episode, services)
            episodes.append(metrics)
            residuals.append(metrics["discrepanciaResidual"])
            for service in services:
                key = service["nombre"], service["tipo"]
                if key not in pareto:
                    pareto[key] = {"nombre": key[0], "tipo": key[1], "cantidad": ZERO, "valorTotal": ZERO}
                pareto[key]["cantidad"] += service["cantidad"]
                pareto[key]["valorTotal"] += service["valorTotal"]
        pareto_rows = sorted(pareto.values(), key=lambda s: (-s["valorTotal"], s["nombre"], s["tipo"]))
        service_total = sum((s["valorTotal"] for s in all_services), ZERO)
        meds_total = sum((s["valorTotal"] for s in all_services if s["codigo"] == "MEDICAMENTOS"), ZERO)
        limit_total = sum((g["limitePresupuestal"] for g in groups), ZERO)
        billed = legacy(contract.get("totalFacturado"))
        recovered = legacy(contract.get("totalRecuperado"))
        execution = percentage(billed, limit_total) or ZERO
        evaluated = [v for v in residuals if v is not None]
        differences = [v for v in evaluated if abs(v) > TOLERANCE]
        duplicate_services = [s for s in all_services if s["es_duplicado"]]
        zero_services = [s for s in all_services if s["es_cero"]]
        report = {
            "metadata": {
                "centroId": 99,
                "consultaRecibidaEn": consulta_recibida_en or self._received_timestamp(),
                "idContrato": int(contract["idContrato"]), "codigoContrato": str(contract.get("codigoContrato") or ""),
                "nombreContrato": str(contract.get("nombreContrato") or "").strip(), "fechaInicio": inicio, "fechaFinal": final,
                "diasCorteAnalizados": days, "avanceTemporalMesPct": round(progress, 2),
                "revision": self._revision(contract, inicio, final, bed),
            },
            "kpisGlobales": {
                "presupuestoTotalLimite": limit_total, "totalFacturadoContrato": billed, "totalRecuperadoCopagos": recovered,
                "tasaRecuperacionPct": percentage(recovered, billed) or ZERO, "ejecucionGlobalPct": execution,
                "burnRateGlobal": round(execution / progress, 2), "proyeccionFacturacion30Dias": round(billed / days * 30, 0),
                "indicePresionInsumosGlobalPct": percentage(meds_total, service_total) or ZERO, "totalEpisodiosAtendidos": len(episodes),
            },
            "auditoriaCalidadDatos": {
                "totalServiciosAnalizados": len(all_services), "agrupadoresConCaracteresSucios": dirty_names,
                "serviciosConIdDuplicado": len(duplicate_services),
                "montoInfladoPorDuplicidad": sum((s["valorTotal"] for s in duplicate_services), ZERO),
                "serviciosFacturadosEnCero": len(zero_services),
                "lucroCesantePorServiciosEnCero": sum((s["cantidad"] * s["valorProducto"] for s in zero_services), ZERO),
                "gastoHuerfanoAgrupadorEventos": sum((g["totalFacturado"] for g in groups if g["idAgrupador"] == 1), ZERO),
            },
            "agrupadores": groups, "episodios": episodes, "paretoCostos": pareto_rows[:20],
            "resumenFinanciero": financial_summary(contract), "exposicion": exposure(contract, bed),
            "conciliacion": {
                "episodiosEvaluables": len(evaluated), "episodiosConciliados": len(evaluated) - len(differences),
                "episodiosConDiferencia": len(differences), "episodiosNoEvaluables": len(episodes) - len(evaluated),
                "porcentajeConciliadoPct": percentage(decimal(len(evaluated) - len(differences)), decimal(len(evaluated))),
                "montoAbsolutoSinExplicar": sum((abs(v) for v in differences), ZERO) if evaluated else None,
            },
            "conciliacionNiveles": hierarchy_reconciliation(contract),
            "referenciasTemporales": temporal_references(inicio, final, decimal(contract.get("totalFacturado"))),
            "concentracion": concentration(raw_values),
            "paretoUniverso": {
                "totalServicios": len(all_services), "valorTotal": service_total,
                "porcentajesDisponibles": service_total > 0 and all(v is not None and v >= 0 for v in raw_service_values),
                "restoTop10": service_total - sum((s["valorTotal"] for s in pareto_rows[:10]), ZERO),
            },
        }
        return json_numbers(report)

    async def get_patient_drilldown(self, inicio, final, centro_id, consecutivo_ingreso, id_contrato, revision, corte_id=None):
        source, _ = (source_cuts.get(corte_id, inicio, final, centro_id) if corte_id is not None
                     else await self._fetch_source(inicio, final, centro_id))
        contract = self._verified_contract(source, inicio, final, id_contrato, revision)
        rows = self._ordered_episodes(contract)
        if not 1 <= consecutivo_ingreso <= len(rows):
            raise NoDataError("Episodio no disponible.")
        ordinal, group, episode = rows[consecutivo_ingreso - 1]
        services = self._services(legacy_rows(episode, "servicios"))
        return json_numbers({
            "inicio": inicio, "final": final, "centroId": centro_id, "idContrato": id_contrato, "revision": revision,
            "episodio": self._episode_metrics(consecutivo_ingreso, ordinal, group, episode, services),
            "auditoriaEpisodio": {
                "serviciosDuplicados": sum(s["es_duplicado"] for s in services),
                "montoDuplicado": sum((s["valorTotal"] for s in services if s["es_duplicado"]), ZERO),
                "serviciosEnCero": sum(s["es_cero"] for s in services),
            }, "servicios": services,
        })
