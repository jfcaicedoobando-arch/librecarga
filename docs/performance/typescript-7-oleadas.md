# TypeScript y rendimiento de LibreCarga

## Referencia local

El punto de comparación es LibreCarga `e572e435c8f3` y LibrePaq `e96555b7134f`. Usar copias de trabajo hermanas, la versión de Node y Bun de `package.json`, Chromium de Playwright y las imágenes fijadas por el [laboratorio local](../../scripts/puente/README.md). Mantener el tráfico de la aplicación en la red interna. Las claves, usuarios y documentos del laboratorio son sintéticos. No cargar entornos de nube ni ejecutar el auditor multirrol con sus valores predeterminados.

## Matriz de recorridos

Cada fila identifica el dato de entrada y qué hay que comprobar después de la acción. Los escenarios compartidos requieren comprobar cada resultado. Un caso omitido sigue pendiente aunque la suite pase.

| Oleada | Área | Operación y resultado esperado |
| --- | --- | --- |
| 2 | `auth` | Autenticar al administrador y comprobar el destino autorizado. |
| 2 | `onboarding` | Guardar los datos fiscales de una empresa nueva y releerlos. |
| 2 | `admin` | Buscar la empresa desde la cuenta de plataforma y comprobar el acceso por rol. |
| 2 | `configuracion` | Editar un dato de la empresa y comprobarlo después de recargar. |
| 2 | `catalogos` | Consultar navieras con el filtro de la organización. |
| 2 | `marketing` | Abrir la portada y comprobar que la demo continúa inactiva. |
| 2 | `legal` | Entrar al aviso de privacidad y revisar la navegación pública. |
| 3 | `cliente` | Guardar cliente y recuperar su expediente. |
| 3 | `proveedor` | Revisar el alta provisional y las restricciones para facturar. |
| 3 | `expediente` | Consultar vigencia y permisos de documentos del cliente y del proveedor. |
| 3 | `crm` | Revisar un prospecto y vincular la oportunidad. |
| 3 | `portal-broker` | Buscar o registrar un prospecto con la identidad del broker. |
| 3 | `portal-agente` | Capturar la tarifa con la identidad del agente. |
| 3 | `costeo` | Importar tarifas con coincidencias y duplicados. |
| 3 | `cotizacion` | Cotizar ventas en USD con costos en MXN y comprobar el tipo de cambio requerido. |
| 3 | `dev` | Revisar el PDF de la cotización solo en desarrollo. |
| 4 | `embarques` | Aceptar la cotización y comprobar el único embarque tras el reintento. |
| 4 | `operaciones` | Comprobar la asignación y transición a operación. |
| 4 | `almacenaje` | Calcular estancia en los límites de cada periodo. |
| 4 | `proformas` | Preparar la proforma y verificar el traspaso a facturación. |
| 4 | `portal` | Acceder a la información propia con el rol de cliente. |
| 4 | `search` | Buscar un registro tras cambiar de organización. |
| 4 | `notificaciones` | Consultar notificaciones solo en la organización activa. |
| 5 | `facturacion` | Preparar factura, simular emisión, sustitución y nota parcial. |
| 5 | `cxc` | Comprobar el saldo y la antigüedad después del abono. |
| 5 | `cobranza` | Verificar destinatario y recordatorio sin enviar correos. |
| 5 | `comisiones` | Reintentar la liquidación y comprobar que no se duplica. |
| 6 | `compras` | Revisar y aprobar la factura de compra. |
| 6 | `bandejas` | Pasar del buzón al documento pendiente. |
| 6 | `cxp` | Registrar gasto extranjero y comprobar PDF y saldo. |
| 6 | `anticipos-proveedor` | Aplicar un anticipo en USD con doble envío y respuesta perdida. |
| 6 | `tesoreria` | Verificar banco y aplicaciones al conciliar pagos simultáneos. |
| 7 | `presupuesto` | Comparar los montos capturados por periodo y categoría. |
| 7 | `profit` | Cruzar ingresos y costos por modo y moneda con notas parciales. |
| 7 | `reportes` | Revisar cartera, diferencias y cierre mensual. |
| 7 | `dashboard` | Comprobar los indicadores de la organización activa. |
| 7 | `dashboardEjecutivo` | Revisar los indicadores financieros por periodo y su completitud. |
| 7 | `auditoria` | Revisar hallazgos y asignación por empresa. |
| 7 | `contabilidad` | Probar empresa desvinculada y entrega al contador sin duplicar el asiento. |

## Aceptación

1. Medir con los mismos datos y equipo en ambas versiones. Alternar cinco ejecuciones por versión. Registrar por separado la primera ejecución y la repetición con caché, la mediana, la dispersión y la igualdad del resultado. Si el cambio no supera el ruido, conservar la implementación de referencia.
2. Comprobar los límites de paginación, los roles y los reintentos. En dinero se exige igualdad por moneda al centavo. Una operación fallida no puede aparecer como saldo cero ni una lectura incompleta como total definitivo.
3. Ejecutar los recorridos afectados antes de avanzar. Probar tanto los permisos de lectura como los de escritura en PostgreSQL. Las pruebas de interfaz con respuestas simuladas se documentan por separado de las que sí usan el backend local.
4. Verificar el conjunto con `bun run ci:local` antes de cada envío, revisar las omisiones del selector y ejecutar el laboratorio completo con LibrePaq. Registrar el commit, el resultado y los controles de GitHub del último envío. No incluir credenciales ni trazas con sesiones.

## Resultados locales por oleada

La referencia usaba TypeScript 7.1.2 en la aplicación y 7.0.2 en Remotion. Se alineó Remotion a 7.1.2 y se amplió la verificación de la raíz de dos a cuatro proyectos. El nombre `typescript` sigue resolviendo a 6.0.3 para ESLint y los controles que leen el árbol sintáctico. El compilador de la aplicación usa `typescript7` explícitamente. Para retirar la dependencia de 6 hay que repetir las pruebas de conversiones y cobertura con la nueva API y validar la compatibilidad de ESLint.

| Oleadas | Prueba y alcance | Resultado observado |
| --- | --- | --- |
| 0 y 1 | `bun run typecheck`, `bash scripts/ci/typecheck-remotion.sh`, controles del compilador y `bun run test:pdf` | TypeScript 7.1.2, seis fotogramas de control en Chromium, 135 pruebas de PDF. Se separaron dos archivos homónimos de pruebas de proformas que el compilador trataba como uno. |
| 2 y 7 | `node scripts/puente/erp-browser.mjs` tras preparar el [laboratorio](../../scripts/puente/README.md), las identidades sintéticas y `node scripts/puente/browser/apps.mjs --build lc` | Chromium con GoTrue y PostgREST. El administrador completó el alta, guardó configuración y presupuesto de 123.45. El superadmin localizó la empresa. Se revisaron páginas públicas, catálogos, tableros, cartera, cierre, auditoría y una empresa sin conexión a LibrePaq. Tipo de cambio simulado. |
| 3 y 4 | [Escenarios comerciales y de operación](../../e2e/visual/ts9-comercial/README.md) | Siete recorridos con componentes y REST simulado, diez suites SQL y seis sesiones independientes de los tres portales en dos organizaciones. El cliente solo leyó su factura. Agente y broker no obtuvieron facturas. El PDF se comprobó en la vista de desarrollo. |
| 5 | [Ventas en Chromium](../../e2e/visual/ts9-finanzas/README.md) y `supabase/tests/rls/test_rls_sustitucion_proforma.sql` | Proforma, emisión, abono 580, crédito 116, saldo 464 MXN, REP tardío y bloqueo del duplicado. Se comprobaron comisión, recordatorio simulado y bitácora. Fue posible descartar y reanudar el borrador sustituto. Pagos en la secundaria USD conservaron la primaria MXN. |
| 6 | [Compras y anticipo](../../e2e/visual/ts9-finanzas/README.md) | Proveedor provisional bloqueado hasta aprobación, factura extranjera y PDF privado idéntico, doble envío y acuse perdido. Una aplicación por USD 37.51, pago final sin duplicar, deuda cero, banco USD 687.51 y costo MXN 5,000. Se denegó el acceso de otra empresa. |
| 7 y 8 | Fronteras de cartera y [conciliación de costos](../../e2e/visual/ts9-comercial/conciliacion.md) | Con 1,001 facturas la base mostraba un error genérico. La candidata dio MXN 100,100 de ingreso devengado y 116,116 de cartera. Con límite de 1,000 filas por respuesta, la conciliación recuperó los 950,100 MXN en lugar de 950,000. |
| 8 | `bun run ci:local` y [regresión del puente](../../scripts/puente/README.md) | Exigir la coincidencia de los SHA, los escenarios de recepción, aprobación, duplicados, PDF, cortes, aislamiento y administración. Registrar el resultado del commit en el PR. |

Cada área de la matriz tiene un recorrido de navegador, componente o servicio acorde a su riesgo. Los escenarios usan empresas sintéticas independientes y enlazan tramos del proceso. El flujo fiscal local ejercita Edge y sustituye el PAC y el envío de correo. No acredita una emisión real, la disponibilidad del SAT ni los límites del servidor administrado por Lovable. Se conservaron las pruebas externas originales. Se revisaron también las áreas sin cambios de implementación, entre ellas marketing, legal, catálogos, CxC, presupuesto y auditoría.

## Mediciones repetibles

Cinco pares en el mismo equipo. La tabla muestra mediana y rango, con la primera llamada del proceso y una repetición. Los cálculos en memoria excluyen red, compilación y pintado. Para repetir, guardar la ruta absoluta de [benchmark.mjs](../../e2e/visual/ts9-analisis/benchmark.mjs) en `BENCH`. Desde cada checkout ejecutar `bun "$BENCH" base` o `bun "$BENCH" candidate` alternadamente. El resumen del catálogo en la referencia reproduce las búsquedas del componente. Comprobar que las huellas de ambos resultados coinciden en cada repetición. Para el compilador usar `python scripts/bench-typecheck-cache.py --ref HEAD --compare-ref e572e435c8f3 --command '["bun","run","typecheck"]' --cache-dir .cache/tsc --output ../tiempos-ts9`.

| Medida | Base | Candidata |
| --- | ---: | ---: |
| Verificar sin caché de TypeScript, s | 7.76 (6.30–20.61) | 10.86 (7.96–12.83) |
| Verificar con caché, s | 0.215 (0.165–0.271) | 0.265 (0.215–0.371) |
| Costos de 5,000 facturas y 1,667 notas, primera llamada, ms | 78.85 (74.93–103.02) | 5.80 (4.10–6.98) |
| Mismos costos, repetición, ms | 106.30 (88.89–117.83) | 4.72 (4.46–7.34) |
| 5,000 equivalencias, primera llamada, ms | 87.97 (63.52–90.67) | 4.75 (3.72–5.38) |
| Mismas equivalencias, repetición, ms | 52.06 (43.20–60.31) | 1.35 (0.85–1.59) |

La ampliación de la verificación tiene costo en frío. En el cálculo de costos y equivalencias coincidieron las huellas en los cinco pares. La conciliación con PostgREST pasó de 222.5 a 214.1 ms con la misma carga útil y una solicitud adicional. La variación observada impide atribuirle una mejora de velocidad de extremo a extremo. La paginación sí evitó perder importes.

El índice experimental de cotizaciones activas por organización y fecha redujo la mediana de lectura de 9.35 a 0.94 ms con dos años de datos y de 9.84 a 5.21 ms con 60 días. Ocupó 1,490,944 bytes. El borrado lógico pasó de 21.35 a 23.17 ms y las inserciones y actualizaciones generaron más WAL. Se descartó tras la medición con `ROLLBACK`. Las migraciones incluidas corresponden a la integridad de facturación.

## Límites y recuperación

- El conteo y los identificadores permiten detectar páginas repetidas, faltantes y cambios de sesión. Las peticiones independientes no comparten una instantánea de PostgreSQL. La RPC de cobranza tiene un máximo interno de 5,000. Al alcanzarlo se bloquean el reporte y la exportación hasta poder verificar el total.
- Se conserva el criterio previo durante una sustitución. Desde el borrador, la original se excluye de la lista de cobranza. Con ambos CFDI timbrados, la venta puede incluir los dos hasta la confirmación de cancelación. Antes de conciliar un cierre hay que revisar esos trámites y volver a calcular después del acuse. El vínculo definitivo se transfiere solo al confirmar. La sustitución directa no transfiere cobros.
- Para deshacer en revisión, revertir primero los commits dependientes en orden inverso. Los cambios del compilador se revierten junto con los archivos de bloqueo. Volver a instalar las dependencias fijadas y repetir los recorridos afectados. Los datos del laboratorio se eliminan al recrear los contenedores desechables.
- Si se autoriza una publicación posterior, comprobar antes el historial de Lovable Cloud y el estado de las sustituciones abiertas. Ensayar el orden 0214, 0215, Edge de emisión y cancelación, aplicación. Para recuperar, detener nuevas sustituciones, conservar los acuses y revisar por organización las dos referencias de proforma, pagos y CFDI. Restaurar el cliente o las funciones compatibles y preparar una migración correctiva hacia adelante si hiciera falta. No reescribir el historial, restaurar referencias antiguas a ciegas ni volver a enviar al PAC una operación sin confirmar.
