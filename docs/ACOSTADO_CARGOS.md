# Acostado · cargos del período

La vista responde a **qué cargos se generaron durante el rango seleccionado**. Reutiliza el contrato y las fechas aplicadas del panel, siempre con centro 99. No fija octubre ni otro mes; admite días individuales y rangos entre meses o años. Abrir **Acostado** en la navegación consulta el resultado; **Actualizar cargos** repite esa consulta. Aplicar otro rango o contrato descarta la vista anterior.

## Criterio de selección

La fecha disponible en la referencia de Eklipse es **la fecha de orden** (`SLNORDSER.SOSFECORD`). La interfaz lo identifica explícitamente; no se presenta como fecha de ejecución clínica ni fecha de factura. El contrato del endpoint espera que esa columna esté almacenada en hora local de Bogotá. Antes del despliegue debe verificarse esa convención en la base instalada; si está en UTC, corresponde convertir los límites a UTC en el lector.

Un cargo pertenece al resultado cuando:

- Su orden cae entre el inicio a las 00:00 y el final completo, inclusive.
- Pertenece al ID del detalle contractual seleccionado, dentro del contexto autenticado y el centro lógico 99. Se conserva el significado existente de 99: todos los centros con referencia no nula del contexto.
- La orden no está anulada (`SOSESTADO <> 2`, regla del lector SQL heredado).
- Existe una estancia del mismo ingreso que contiene el instante de la orden: entrada inclusiva, salida exclusiva o sin salida.

La consulta utiliza `EXISTS`, evitando multiplicar cargos cuando existen estancias solapadas. No depende del estado actual de cama o ingreso ni de que la estancia siga abierta. Cada `SLNSERPRO.OID` aparece una sola vez. Órdenes en el mismo ingreso pueden generar varios cargos legítimos del mismo servicio.

El importe sigue la base bruta del acostado heredado: cantidad × valor unitario (`SERVALPRO`), con decimales SQL conservados como cadenas hasta el cálculo Python. Se mantienen ajustes negativos y ceros. El backend local rechaza fechas fuera del rango, cargos duplicados por identidad, importes no finitos, productos inconsistentes y contextos distintos; no publica resultados parciales.

La cantidad se convierte a `decimal(18,4)` y el unitario a `decimal(19,4)` para obtener un producto `decimal(38,8)`, conforme a las [reglas de precisión de SQL Server](https://learn.microsoft.com/en-us/sql/t-sql/data-types/precision-scale-and-length-transact-sql). Un desbordamiento debe fallar la consulta; no se recorta un importe para publicar el resultado.

**No es un saldo histórico pendiente por facturar.** Los cargos del período pueden estar facturados actualmente. Por eso este total se mantiene independiente del facturado y del acostado censal heredado y no se añade a sus indicadores de exposición combinada. Tampoco reconstruye modificaciones o anulaciones tal como eran en una fecha pasada: usa el estado de los registros consultados ahora.

## API e integración

Origen nuevo:

```text
GET /v1/pfgp/acostado/cargos?inicio=YYYY-MM-DD&final=YYYY-MM-DD&centroId=99&idContrato=ID
```

Devuelve el marcador `version: acostado-cargos-v1`, contexto, base temporal, zona y cargos con identidad interna y fecha de orden. No consulta pacientes ni devuelve nombres, documentos o camas. Conserva `CommonGuards` y la autoridad de lectura PFGP. El lector usa parámetros SQL para contrato y fechas; rechaza filtros inválidos antes de consultar. Un máximo de 100.000 cargos evita respuestas ilimitadas; superar el límite devuelve `ACOSTADO_RANGE_TOO_LARGE` y exige reducir el rango, sin truncar totales.

Proxy local:

```text
GET /api/v1/pfgp-analytics/acostado/cargos?inicio=YYYY-MM-DD&final=YYYY-MM-DD&centroId=99&idContrato=ID
```

El proxy elimina las identidades internas, genera alias temporales `Estancia 0001`, agrega importes por día y tipo y devuelve cabeceras de privacidad y `no-store`. El navegador recibe únicamente fecha civil de orden, descripción, código, cantidades, importes y alias. La credencial permanece en el backend.

El endpoint se configura con `EKLIPSE_ACOSTADO_CARGOS_URL`. Vacío, ausente o todavía no desplegado devuelve **503 `ACOSTADO_UNAVAILABLE`**. La interfaz muestra que falta habilitar la consulta por fecha; no muestra cero, datos de ejemplo ni sustituye la respuesta por el censo actual.

## Incorporación en Eklipse

1. Copiar los archivos nuevos `src/infrastructure/services/acostado-cargos.service.ts` y `src/presentation/controllers/acostado-cargos.controller.ts` del paquete de integración al módulo `8004/sln/apps/estadistico-pfgp`.
2. Registrar servicio y controlador en `EstadisticoPFGPModule`. El parche completo `readers-and-module.patch` ya incluye este registro junto a la integración anterior. Si esa integración ya se aplicó, añadir únicamente los dos imports y los dos registros nuevos; no reaplicar el parche entero.
3. Compilar en el backend completo y comprobar en staging los nombres y tipos físicos, la zona de `SOSFECORD`, anulaciones y cobertura de las estancias. La clasificación `INSUMO_MEDICAMENTO` conserva la ausencia de fila en `SLNSERHOJ` del lector heredado; requiere validar ese significado en el diccionario del origen.
4. Verificar cargos de antes/después del rango, al final del día, pacientes ya egresados, estancias solapadas y cambios de año. Comparar detalle y totales con una consulta SQL autorizada del mismo contexto.
5. Tras desplegar el endpoint, establecer su URL en el `.env` del backend local y reiniciarlo. No se requiere configurar URLs ni credenciales en el navegador.

Reversión: vaciar la URL deshabilita esta vista sin cambiar los lectores ni los informes anteriores. Esta entrega no despliega Eklipse ni modifica la base de datos.

## Comprobaciones disponibles

- Python: rangos dinámicos, día individual, zona Bogotá, extremos del día, conciliación decimal, signos, respuesta vacía, falta de integración, contexto incorrecto y ausencia de identidades.
- NestJS aislado: filtros antes de SQL, parámetros, predicados temporales históricos, selección sin multiplicación de estancias, importes y límite sin truncamiento. Son pruebas de contrato y consulta generada; no ejecutan SQL Server.
- Frontend: contrato de respuesta y privacidad; pruebas de navegador con datos exclusivamente sintéticos para fechas, filtros y estados vacío/no disponible.

La validación SQL real y el despliegue remoto permanecen pendientes. Las pruebas sintéticas no acreditan resultados clínicos o financieros del origen productivo.

Comprobación local del 14 de noviembre de 2026: 222 pruebas Python, 66 pruebas de frontend, 16 pruebas aisladas NestJS, 2 escenarios de navegador de Acostado y compilación del frontend aprobados. El parche pasó `git apply --check` y las regresiones de lectores sobre la referencia 7ab7479 ejecutadas en memoria. La suite completa de navegador terminó con 23 de 28 escenarios aprobados; las otras comprobaciones fallan en registro de contratos (opciones deshabilitadas), selectores de proveniencia y expectativas anteriores de fechas/formato monetario. No se alteraron esas expectativas ni los cambios de interfaz ajenos a esta vista.
