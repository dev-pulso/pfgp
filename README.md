# Dashboard ejecutivo PFGP · Grupo Clínica Médicos

Catálogo de contratos y dashboard de auditoría y análisis por contrato retornado por Eklipse, con centro fijo **99**. React, TypeScript, Vite, TanStack Query, Apache ECharts (`echarts-for-react`) y Lucide; backend FastAPI existente. El frontend consulta datos reales bajo demanda: no incluye un modo demo ni un archivo de respaldo automático.

## Arranque local en Windows

Requisitos: Python 3.12 y Node.js 22.12+ o 24. Se verificó con Python 3.12.14 y Node.js 24.22.1. Ejecuta los comandos desde la raíz del proyecto.

1. Instala las dependencias del backend si no están instaladas:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

2. Crea `.env` a partir de `.env.example` **solo si no existe**. En el archivo local, completa `EKLIPSE_TOKEN` con tu token autorizado, sin el prefijo `Bearer`. No lo pegues en el chat, en la terminal ni en archivos de frontend. Conserva `HTTP_VERIFY_SSL=True` y `HOST=127.0.0.1`.

El backend usa `Authorization: Bearer …` y la confianza TLS del sistema. Si tu organización usa una CA adicional, configura el certificado autorizado mediante `SSL_CERT_FILE`; no desactives TLS para resolverlo. Nunca coloques el token en una variable `VITE_*`: esas variables son públicas en el navegador.

3. Inicia el backend en una terminal:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

4. En otra terminal, inicia el frontend:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Abre [el dashboard local](http://localhost:5173). La API se consulta en `http://localhost:8000`. Para cambiar esa URL, copia `frontend/.env.example` a `frontend/.env.local` y modifica únicamente `VITE_API_BASE_URL`. Reinicia Vite después de cambiar sus variables. Reinicia el backend después de cambiar el token.

**Si tenías una versión anterior en ejecución, reinicia ambos procesos.** El frontend verifica `X-PFGP-Privacy: aliases-v1` en el catálogo, el tablero y el detalle de servicios. La consulta de nombres del agrupador y la de Acostado usan `X-PFGP-Privacy: pacientes-v1`.

## Uso

- En **Período de análisis**, el rango inicial va del primer día del mes al día actual de Bogotá. Cambia las fechas y pulsa **Aplicar período** para actualizar el informe.
- La pantalla inicial muestra **todos los contratos devueltos para el período**, con búsqueda, orden y páginas de 8. Pulsa **Ver contrato** para abrir **Desempeño por agrupador**, el resumen y los gráficos. **Volver a contratos** conserva la búsqueda y la página del listado. Cambiar las fechas vuelve al catálogo del nuevo período.
- La consulta inicial crea un **corte compartido**. Abrir contratos, consultar acostado y abrir servicios reutilizan esa misma respuesta, sin llamadas adicionales a Eklipse. Solo aplicar otras fechas o pulsar **Actualizar corte** obtiene una nueva respuesta y reinicia los detalles. Buscar, ordenar, paginar y cambiar la referencia temporal conservan el corte.
- El resumen distingue **presupuesto contractual reportado** (`totalContratado`) y suma de límites de agrupadores. La ejecución contractual usa el primero; su periodicidad continúa sin confirmar. La exposición añade `acostado` bajo el supuesto visible de que ambos bloques pertenecen al mismo corte. Si falta información o hay ingresos compartidos, la suma no se presenta como disponible.
- El selector **30 días / Mes calendario** cambia la facturación normalizada sobre el mismo corte, sin consultar de nuevo Eklipse ni modificar presupuestos. Calendario se deshabilita para rangos entre meses. La normalización es una referencia lineal, no un cierre mensual validado.
- Los gráficos incluyen sus datos en tablas accesibles. El scatter abre el detalle al seleccionar un punto; también se puede abrir desde la tabla con teclado.
- El análisis incorpora causas de desviación por volumen, valor por evento y base presupuestal; concentración de episodios; mediana/P90 por agrupador; IQR por agrupador y Pareto sobre el total completo de servicios.
- Selecciona un agrupador para ver sus pacientes. Puedes buscar por nombre o alias y ordenar por **Paciente**. Cada atención ocupa una fila, incluso si se repite el nombre. Para distinguir nombres iguales se muestra el ordinal temporal. Si falta el nombre, la fila usa el alias.
- Selecciona un nombre o **Ver detalle** para consultar el consumo de esa atención. El nombre aparece también en el encabezado del detalle abierto desde la tabla. El gráfico de estancia abre el mismo detalle con un alias. Al cerrar con Escape, el botón de cierre o el fondo, el foco vuelve al control de origen.
- El módulo se centra en facturación, acostado, agrupadores y detalle de servicios.
- En **Servicios** puedes consultar todos los cargos o filtrarlos por CUPS o medicamentos e insumos. El total incluye cada línea de los resultados, incluso si varias tienen el mismo código o ID.
- La conciliación calcula la **diferencia residual** restando al consumo bruto la facturación y la recuperación, con tolerancia de $0,01. El detalle conserva la diferencia bruta y las porciones de entidad y paciente.
- **Conciliación entre niveles** compara contrato contra agrupadores, contrato contra episodios y cada agrupador contra sus episodios. Diferencias opuestas se mantienen visibles, incluso si el total contractual concilia. Las bases ausentes se indican como **No evaluable / N/D**. El porcentaje de conciliación episodio-servicios sigue siendo una comprobación separada.
- **Exportar resumen** descarga todos los agrupadores del informe en CSV, con presupuesto, referencia temporal, recepción UTC, centro, revisión, conteos e indicadores de conciliación. Si no hay agrupadores, conserva una fila de contexto contractual. No exporta identidades ni fechas individuales y se neutralizan fórmulas de hoja de cálculo.
- Facturado muestra los nombres únicamente al consultar el agrupador y su detalle. Acostado muestra el número real de ingreso y el nombre del paciente reportados por Eklipse. Ambas vistas contienen información restringida y omiten documentos y fechas individuales. Esta versión es para uso local y carece de autenticación de usuarios del tablero.

## Acostado de la respuesta consultada

La navegación del contrato incorpora **Acostado · detalle por ingreso**, con número real de ingreso y nombre del paciente, valor reportado, suma de servicios y diferencia. La búsqueda admite nombre y número. Si faltan, muestra **Ingreso no informado** o **Nombre no informado**. El botón **Ver detalle** abre los **Agrupadores** del ingreso. En el mismo diálogo se puede pasar a **Servicios** con los datos del corte ya cargados. La clasificación usa `idAgrupador` y `nombreAgrupador` del origen; los ausentes se muestran como **Sin agrupador informado**. El origen no informa la fecha individual de los cargos: la vista advierte que no puede validar su pertenencia al período y no presenta un gráfico diario.

No requiere otra URL ni un endpoint adicional en Eklipse. Los bloques ausentes, los bloques vacíos y los importes desconocidos se distinguen explícitamente. Véanse el [contrato, detalle y límites temporales](docs/ACOSTADO_CARGOS.md).

## Configurar un contrato existente

La ruta `#/contratos/nuevo` permite seleccionar un detalle contractual existente en Eklipse y registrar su presupuesto, fechas, tipo de asociación de servicios y agrupadores PFGP. No crea el maestro contractual. El centro permanece en **99** y los contratos ya configurados no admiten una segunda configuración, incluso con fechas distintas. El presupuesto y la suma de límites pueden diferir.

Esta función necesita integrar el endpoint externo entregado en `integrations/eklipse-nestjs/`. En el backend local, `EKLIPSE_CONTRACTS_URL` debe señalar a `/v1/pfgp/contratos`; sin configuración devuelve 503. Reutiliza la credencial del backend, y el origen exige una autoridad de escritura nueva y explícita. La entrega no despliega ni escribe en la base real. Los pasos, restricciones temporales y comprobaciones previas se detallan en [Configuración PFGP de contratos existentes](docs/REGISTRO_CONTRATOS_PFGP.md).

Si el guardado queda sin confirmar, no se repite automáticamente. Se actualizan las opciones para comprobar si existe la configuración y se revisa el origen antes de decidir otro intento. Un contrato configurado puede seguir ausente del catálogo analítico si no tiene facturación en el período.

## API y estados

```text
GET /api/v1/pfgp-analytics/contratos?inicio=YYYY-MM-DD&final=YYYY-MM-DD&centroId=99
GET /api/v1/pfgp-analytics/dashboard?inicio=YYYY-MM-DD&final=YYYY-MM-DD&centroId=99&idContrato=ID&corteId=CORTE
GET /api/v1/pfgp-analytics/agrupadores/ORDINAL_GRUPO/pacientes?inicio=YYYY-MM-DD&final=YYYY-MM-DD&centroId=99&idContrato=ID&revision=REVISION&corteId=CORTE
GET /api/v1/pfgp-analytics/episodio/ORDINAL?inicio=YYYY-MM-DD&final=YYYY-MM-DD&centroId=99&idContrato=ID&revision=REVISION&corteId=CORTE
GET /api/v1/pfgp-contracts/opciones?centroId=99
POST /api/v1/pfgp-contracts
GET /health
```

Las fechas son obligatorias y deben existir en el calendario; inicio no puede superar final. El centro acepta únicamente 99. El dashboard conserva las secciones anteriores y añade `resumenFinanciero`, `exposicion`, `conciliacion`, `conciliacionNiveles`, `referenciasTemporales`, `concentracion` y `paretoUniverso`. Sus metadatos incluyen `centroId` y `consultaRecibidaEn` en ISO UTC. El catálogo devuelve `inicio`, `final`, `centroId`, `consultaRecibidaEn`, `totalContratos` y `contratos` con metadatos, importes, resumen financiero y exposición, sin episodios. Por compatibilidad, `/dashboard` sin `idContrato` conserva el informe si hay un contrato; si hay varios devuelve el catálogo, sin error ni selección automática. `episodios[].consecutivoIngreso` es un ordinal local, `paciente` es un alias y `fechaIngreso` es una cadena vacía.

El catálogo entrega `corteId`, que el frontend envía en dashboard, acostado y detalle. El backend conserva la respuesta original y su recepción en memoria; verifica que el identificador corresponda al rango y centro solicitados. Las rutas anteriores sin `corteId` mantienen su consulta directa por compatibilidad; la aplicación siempre envía el corte del catálogo. No se guardan respuestas clínicas en disco ni se envía el origen completo al navegador.

La consulta de nombres exige un corte vigente y la revisión del contrato. Devuelve solo `nombrePaciente` y el ordinal temporal `consecutivoIngreso` por cada atención del agrupador solicitado. El navegador comprueba que los ordinales coincidan con los del grupo antes de mostrar los nombres. El detalle de servicios usa el mismo ordinal y conserva su respuesta con alias, métricas, auditoría interna y campos de servicios permitidos.

Se conservan hasta **8 cortes por proceso**. Un reinicio o la expulsión del corte más antiguo devuelve `409 STALE_REPORT`; la app pide **Actualizar corte** y no consulta automáticamente el origen. El despliegue actual requiere un único worker; varios workers o réplicas necesitan un almacén compartido de cortes antes de habilitarse.

Los siguientes estados corresponden a las rutas analíticas. El registro de configuraciones devuelve 201 al guardar y distingue permisos, conflictos y escritura incierta según su [contrato de API](docs/REGISTRO_CONTRATOS_PFGP.md#flujo-local-y-api).

| Estado | Interpretación |
| --- | --- |
| 200 | Catálogo (incluso vacío) o informe seleccionado validado, con `Cache-Control: no-store`. |
| 404 | No hay datos para el contrato o rango solicitado en el detalle. |
| 409 | `DUPLICATE_CONTRACTS` o `STALE_REPORT`; el corte se verifica en el detalle. |
| 422 | Petición inválida. |
| 503 | Token ausente o rechazado por Eklipse; revisar `EKLIPSE_TOKEN` localmente. |
| 502 | Fallo de conexión o respuesta incompatible; no se devuelve la excepción del proveedor. |

## Validación

```powershell
.\.venv\Scripts\python.exe -m pytest -q
cd frontend
npm.cmd test
npm.cmd run build
npm.cmd run test:e2e
```

Las pruebas del backend requieren `pytest` (`python -m pip install pytest` en el entorno de desarrollo). Las pruebas de navegador utilizan Google Chrome instalado, inician Vite localmente e interceptan las consultas con fixtures sintéticos exclusivos de pruebas. Esos fixtures no se importan en la aplicación.

**Validación del registro de configuración PFGP:** **186 pruebas de backend, 62 unitarias de frontend y 13 del paquete NestJS aislado aprobadas**, compilaciones TypeScript y Vite correctas. El parche pasó `git apply --check` sobre el commit de referencia; los lectores parcheados en memoria conservaron separados los detalles contractuales con datos sintéticos. La comprobación manual de Chrome contra un servidor sintético verificó éxito, conflicto, resultado incierto, navegación, importes exactos y móvil sin desbordamiento horizontal; el servidor de prueba quedó detenido. Los resultados y sus límites se registran en la [guía de configuración](docs/REGISTRO_CONTRATOS_PFGP.md#pruebas-y-estado-de-la-entrega). Esta comprobación no despliega el endpoint externo ni acredita una escritura en SQL Server.

Validación de la mejora financiera **anterior a la ampliación de trazabilidad y conciliación entre niveles**, el **5 de noviembre de 2026**: **85 pruebas de backend, 25 unitarias de frontend y 17 flujos de navegador aprobados**; compilación de producción correcta. Las comprobaciones Axe cubrieron reglas WCAG 2 A/AA y 2.1 AA en tres tamaños, en claro y oscuro; se revisaron capturas sintéticas de escritorio, móvil y detalle. Esto no equivale a certificación integral de accesibilidad ni a validación clínica. Las diferencias residuales muestran dos decimales para que una discrepancia de $0,02 no se presente como cero.

**Validación actual de trazabilidad y conciliación entre niveles:** **108 pruebas de backend y 31 unitarias de frontend aprobadas**, compilación de producción correcta y respuesta del contrato 761 aceptada de extremo a extremo por Pydantic y Zod en una comprobación local sin red. El archivo de referencia se procesó en memoria: **25 agrupadores y 639 episodios** entre ambos contratos; todos los balances nuevos entre contrato, agrupadores y episodios conciliaron con diferencia cero. El timestamp generado en esta comprobación identifica la ejecución local, no una recepción actual de Eklipse.

Se verificaron manualmente con control de navegador y datos sintéticos en `http://127.0.0.1:5199`: catálogo, rango solicitado del 1 al 31 de octubre, conservación de datos al editar fechas, recepción en Bogotá, balances con diferencias opuestas (+$100/−$100) y monto absoluto $200 aunque los episodios concilien al 100 %, bases ausentes N/D, contrato conciliado, selector calendario sin consultas adicionales, CSV con contexto, signos y totales sin identidades. También se comprobó la apertura y cierre del detalle del episodio sintético 0001 y centro 99 en las solicitudes observadas. En móvil de 390 px no se observó desbordamiento global; las tablas mantienen desplazamiento propio. El modo oscuro se verificó y la pestaña de prueba quedó cerrada con el viewport restaurado. Capturas sintéticas ignoradas por Git: `frontend/test-results/audit-ui/conciliacion.jpg`, `movil.jpg` y `oscuro.jpg`.

El CSV toma **Facturado COP** de la cabecera auditada del agrupador; cuando falta, conserva el campo vacío y omite su ejecución porcentual. Esto evita convertir una cabecera ausente en el cero predeterminado de campos antiguos. El caso cuenta con prueba unitaria y la compilación se repitió después de la corrección.

La suite automatizada ampliada contiene **20 escenarios analíticos y 6 de configuración de contratos escritos, no ejecutados con el runner en esta fase**. La comprobación manual actual no se presenta como una ejecución de esos casos ni como una nueva evaluación Axe. La discrepancia con la interfaz original de Eklipse sigue pendiente de causa demostrada, según la [auditoría](docs/AUDITORIA_EKLIPSE_2026-11-05.md).

En el entorno de ejecución Windows, al terminar los 17 casos fue necesario cerrar el proceso Vite creado por la prueba para liberar el cierre del runner; la ejecución terminó con código 0. No se cerraron procesos ajenos. La causa de ese comportamiento del entorno no se atribuye a un fallo funcional del dashboard.

**Comprobación local del archivo de octubre, 5 de noviembre de 2026:** los dos contratos validaron sus esquemas y los **639 episodios conciliaron**, con cero diferencias residuales. La ejecución contractual fue **99,25 % / 35,54 %**; incluyendo `acostado`, **104,71 % / 36,45 %**; disponibilidad **−$94.602.041 / $665.862.120**, para Valledupar y Municipios respectivamente. La comprobación procesó el archivo en memoria, sin red ni persistencia de identidades. No acredita una consulta autenticada actual de Eklipse ni confirma la periodicidad presupuestal o el corte histórico de `acostado`.

La comprobación del origen encontró inicialmente un problema de confianza TLS; con certificados del sistema Eklipse respondió **401**. El cliente ya admite token Bearer. La comprobación de conexión inicial registró `token_ausente_o_rechazado`; **esa comprobación no validó un informe real**; el cambio de selección de contratos se verificó con fuentes sintéticas aisladas. No se almacenó ni imprimió información de pacientes.

Para comprobar únicamente el estado de la conexión después de configurar el token:

```powershell
.\.venv\Scripts\python.exe -B -m scripts.check_connection
```

Vite advierte que el módulo de gráficos supera 500 kB sin comprimir (aproximadamente 607 kB en esta compilación). Se carga de forma diferida y solo importa los tipos de gráfico utilizados; queda pendiente medir con volúmenes reales.

## Estructura y documentación

```text
app/                        FastAPI, configuración, adaptador Eklipse y motor existente
frontend/src/api/           Contrato Zod, tipos y transporte HTTP
frontend/src/hooks/         Consulta y cancelación con TanStack Query
frontend/src/components/    KPIs, gráficos, auditoría, tabla y diálogo
frontend/src/lib/           Formatos, IQR, Pareto y exportación
frontend/e2e/               Pruebas de navegador; datos sintéticos separados
tests/                     Pruebas del backend sin acceso a la red
scripts/check_connection.py Diagnóstico que imprime solo un estado seguro
docs/                      Cambios, alcance metodológico y pendientes
integrations/eklipse-nestjs/ Endpoint y ajuste de lectores para integrar en Eklipse
```

- [Implementación y límites del dashboard](docs/DASHBOARD_EJECUTIVO.md).
- [Cambios del backend y su impacto](docs/CAMBIOS_BACKEND.md).
- [Pendientes priorizados](docs/PENDIENTES.md).
- [Auditoría de Eklipse y comparación local](docs/AUDITORIA_EKLIPSE_2026-11-05.md).
- [Configuración PFGP de contratos existentes](docs/REGISTRO_CONTRATOS_PFGP.md).
- [Criterios visuales](DESIGN.md).
