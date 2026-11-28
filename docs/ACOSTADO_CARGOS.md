# Acostado · ingresos, agrupadores y servicios

La vista usa el bloque `acostado` de la respuesta inicial de **`EKLIPSE_BASE_URL`**, conservada en el backend con el `corteId` del catálogo. Abrir o releer acostado no consulta de nuevo Eklipse. Solo aplicar otras fechas o pulsar **Actualizar corte** renueva el origen. No necesita otra URL, un endpoint adicional en Eklipse ni un despliegue NestJS para funcionar.

La lista por ingreso se carga automáticamente al abrir el contrato; no hay un botón de consulta adicional. La carga solicita al backend el bloque del corte conservado, sin nuevas llamadas a Eklipse. Cada ingreso tiene un botón **Ver detalle**. El diálogo abre en **Agrupadores** y permite cambiar a **Servicios** con los datos ya cargados.

## Fechas y alcance

Las fechas aplicadas del panel se envían al origen con `centroId=99`. Se selecciona exclusivamente el bloque cuyo `idContrato` corresponde al contrato abierto. Los metadatos conservan ese **rango solicitado**, sin afirmar que las filas de acostado estén filtradas por fecha del cargo.

La respuesta revisada no incluye fecha individual en los servicios. La vista indica: **El origen no informa la fecha de cada cargo. No se puede validar que los servicios correspondan al rango seleccionado.** Las fechas de ingreso y de estancia no se utilizan como sustituto; no se distribuyen importes por día ni se dibuja un gráfico diario. La estancia reportada se presenta como métrica del ingreso, sin convertirla en una fecha del servicio.

Por ejemplo, las consultas de octubre y noviembre pueden devolver los mismos importes de acostado. La vista muestra el detalle que llegó en cada respuesta, no un saldo histórico ni cargos acreditados al período solicitado.

## Detalle e importes

Se conserva cada fila de `iteracciones[].servicios[]`, incluidas las repeticiones de ID. La lista muestra `consecutivoIngreso`, el número real reportado por Eklipse, junto al nombre de `nombreCompletoPaciente`. La búsqueda acepta número y nombre. Si faltan, se indica **Ingreso no informado** o **Nombre no informado**, sin inventar datos. Los ordinales y alias internos se conservan para relacionar filas dentro del corte y no se muestran. No se publican documentos, códigos de cama ni fechas individuales de ingreso.

Cada fila de `iteracciones` se presenta como un registro de ingreso, sin fusionar filas por identificador real. La tabla muestra días de estancia, `totalFacturado` del ingreso como **Valor reportado**, suma de `servicios[].valorTotal`, diferencia detalle − cabecera y cantidad de servicios. Una cabecera de ingreso ausente queda como N/D; no se reconstruye con el detalle. Los registros sin servicios permanecen visibles: una lista explícitamente vacía confirma cero filas; un detalle ausente conserva importes desconocidos.

**Agrupadores** suma los servicios de ese ingreso por el par `idAgrupador` y `nombreAgrupador` reportado. Se incluyen todos los servicios repetidos y los valores firmados; un importe desconocido deja desconocido el total del grupo. Un ID distinto conserva un grupo distinto aunque el nombre coincida. Una clasificación ausente aparece como **Sin agrupador informado**; no se deduce a partir del código ni se copia de Facturado.

**Servicios** muestra exclusivamente las filas del ingreso seleccionado, con su clasificación, cantidad, valor unitario y total, búsqueda, filtro por tipo y paginación. El diálogo admite Escape y devuelve el foco al botón de apertura.

La comprobación de estructura del 17 de noviembre de 2026, rango solicitado 1–17 de noviembre y centro 99, confirmó `idAgrupador` y `nombreAgrupador` en los servicios de ambos contratos. En esa respuesta todos estaban clasificados como **EVENTOS**; la aplicación conserva lo que indique cada corte, sin reclasificarlo. La revisión solo imprimió nombres de campos, conteos y clasificación agregada, sin guardar respuestas clínicas.

El detalle utiliza `cantidad`, `valorProducto` y `valorTotal` reportados. La cabecera muestra `totalFacturado` del bloque seleccionado. Se muestran por separado la suma del detalle y su diferencia contra la cabecera, sin reescribir ninguno de esos valores. La clasificación distingue el código `MEDICAMENTOS` de los restantes códigos; no se atribuye severidad clínica ni se valida una clasificación CUPS.

Los importes y cantidades ausentes permanecen como **No disponible**. Una cabecera o un detalle incompleto no se sustituye por cero. Los valores negativos y ceros se conservan. Este detalle no se suma nuevamente a la facturación ni a la exposición combinada del informe.

## API local y errores

```text
GET /api/v1/pfgp-analytics/acostado/cargos?inicio=YYYY-MM-DD&final=YYYY-MM-DD&centroId=99&idContrato=ID&corteId=CORTE
```

El contrato se selecciona dentro del corte conservado, validando rango y centro. `consultaRecibidaEn` conserva la recepción original del catálogo. Por compatibilidad, una llamada directa sin `corteId` aún consulta `EKLIPSE_BASE_URL` con `inicio`, `final`, `centroId`; el frontend siempre envía el corte. La credencial sigue exclusivamente en el backend.

La respuesta local incluye `ingresos[]` con `consecutivoIngreso` real, `nombrePaciente` tomado de `nombreCompletoPaciente`, conciliación y agrupadores por ingreso, y `cargos[]` con `ingresoOrdinal` y clasificación de origen. El nombre se recorta en sus extremos; uno ausente o vacío permanece nulo. Conserva `fuente: acostado`, `fechaCargosValidada: false` y `fecha: null` para cada servicio, además de los importes, el contexto solicitado y la recepción en UTC. El contrato de Acostado utiliza `X-PFGP-Privacy: pacientes-v1` para distinguirlo de las respuestas anteriores sin nombres. Se conserva `Cache-Control: no-store`.

- **200:** bloque seleccionado disponible, aunque tenga una lista de registros o servicios explícitamente vacía.
- **404 `ACOSTADO_NOT_AVAILABLE`:** no llegó el bloque de acostado o no incluye el contrato seleccionado. No equivale a un total confirmado de cero.
- **409 `DUPLICATE_CONTRACTS`:** hay identificadores contractuales repetidos. No se mezclan bloques.
- **409 `STALE_REPORT`:** el corte no está en memoria o no coincide con las fechas y centro. Se pide **Actualizar corte**, sin consultas automáticas al origen.
- **422:** filtros inválidos, rechazados antes de consultar el origen.
- **503 `SOURCE_AUTH_REQUIRED`:** credencial ausente o rechazada por Eklipse.
- **502:** fallo de conexión o bloque incompatible; no se muestran errores internos del proveedor ni datos de reemplazo.

La variable `EKLIPSE_ACOSTADO_CARGOS_URL` y los componentes NestJS del endpoint adicional fueron retirados. Si quedó esa variable en un entorno anterior, ya no se utiliza. La integración existente de configuración de contratos y sus lectores permanece independiente.

## Verificación

Las pruebas usan datos sintéticos para validar selección por contrato e ingreso, rangos arbitrarios, agrupación de origen, filas con IDs repetidos, ausencia de identidades, importes desconocidos y detalles ausentes/vacíos. Las pruebas de navegador comprueban que los botones, filtros y páginas no producen peticiones adicionales, además del aviso temporal, cambio de rango, retorno del foco, móvil y accesibilidad del listado y diálogo. La integración del corte verifica una única llamada al origen aunque cambien sus datos después del catálogo.
