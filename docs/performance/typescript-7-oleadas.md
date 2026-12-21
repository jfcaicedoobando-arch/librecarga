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
