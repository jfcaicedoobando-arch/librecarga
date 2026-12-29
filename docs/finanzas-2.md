# Sistema de diseño 2.0 · Tesorería y Facturación

## Composición

Usa una sola superficie para cada tarea. Una factura, su lista de cobros y el desglose de un pago se relacionan mediante el título, la sangría y los separadores. Reserva el borde para un control, una fila o una advertencia, y la sombra para contenido superpuesto. Conserva las tarjetas cuando cada una representa un objeto seleccionable independiente.

En desarrollo ejecuta `bun --no-env-file node_modules/vite/bin/vite.js --config vite.visual.config.ts` y abre [el catálogo aislado](http://127.0.0.1:8087/e2e/visual/index.html?finanzas). Puedes probar el teclado, un folio inexistente, el regreso a la fila tras filtrar, la diferencia de un lote y el descarte de un archivo. El ejemplo no inicia sesión ni carga documentos en un servidor.

| Patrón | Implementación | Tarea y estado que debe conservar |
|---|---|---|
| Bandeja | `PageContainer finance`, `PageHeader`, `lc-ledger`, filtros y tablas existentes | Mostrar el motivo de atención, fecha, folio, moneda y monto. La búsqueda vacía no ofrece capturar un cobro nuevo. |
| Expediente | `lc-workspace`, `lc-section`, `SectionHeading`, `lc-facts` | Mantener identidad y estado al recorrer la operación. Los identificadores técnicos quedan en el detalle. |
| Editor | `lc-editor`, etiquetas, campos, mensajes y acciones | Conservar justificación y evidencia en la misma tarea. Confirmar el descarte de un cambio pendiente. Guardar soporte deja el pago intacto. |
| Comparación | `lc-comparison`, tablas de detalle y avisos de estado | Alinear los valores por concepto. Explicar diferencias y bloqueos junto al paso siguiente. Mostrar el acuse verificado. |

Los elementos `data-lc-list` y `data-lc-detail` son hijos de `lc-split`. Con `data-lc-active="true"` se muestra el detalle. La decisión de usar dos columnas depende de disponer de 64 rem dentro del contenedor financiero después del menú y los márgenes. En anchos menores vuelve a la fila mediante el control de retorno. Al cambiar de empresa o sesión hay que dejar de mostrar las lecturas y selecciones anteriores.

### Medidas y estados

- Inter, título de 22 a 28 px, sección de 16, subsección de 14, cuerpo de 13 o 14 y metadatos de 12. Cifras tabulares y moneda explícita. No se agregan importes de monedas distintas.
- Mantén 16 px de margen móvil una sola vez. A 390 px reserva al menos 340 px para el aviso. En controles principales usa un objetivo táctil de 44 px. Usa pasos de 4, 8, 12, 16 y 24 px.
- El fondo de selección, el foco, los avisos y los estados usan los colores semánticos del tema y texto. Conserva el foco visible y el orden lista → expediente → acción → resultado. Una acción bloqueada explica cómo resolverla cuando el permiso lo permite.
- Distingue cargando, vacío, filtro sin resultados, búsqueda parcial, datos desactualizados, lectura fallida, acceso restringido, decisión en curso, resultado pendiente y acuse verificado. Una consulta fallida no cuenta como cero. La vigencia fiscal necesita fuente y fecha.
- Los diálogos conservan la separación de las dos autorizaciones fiscales. Un enlace o una propuesta MCP por sí solos no ejecutan ninguna de ellas. El permiso financiero se comprueba en el servidor.

## Recorridos y responsables

| Área responsable | Vistas | Patrón principal | Comprobación |
|---|---|---|---|
| Tesorería | Resumen, cuentas y flujo | Expediente y bandeja | Saldos por moneda, filtros, cortes y PDF. Mantener gráficas y totales al cambiar periodo. |
| Tesorería | Conciliación, movimiento, lote y estado de cuenta | Bandeja, expediente y comparación | Vínculos, ignorados, saldo disponible, comparación interna y contra banco y retorno a la línea seleccionada. |
| Tesorería | Captura, aclaraciones, pagos y programados | Editor y bandeja | Validar el soporte, el importe y la cuenta. Preservar permisos y exportaciones. |
| Administrador y revisor | Conexiones y propuestas MCP | Editor y comparación | Diferenciar consultar, preparar y decidir. Probar expiración, revocación, cuenta distinta y pérdida de respuesta. |
| Facturación | Por facturar, proformas listas y por timbrar | Bandeja y editor | Respetar filtros, totales, enlaces previos, facturación y permisos de proforma. |
| Cobranza | Emitidas, por cobrar y vencidas | Bandeja y expediente | Reabrir la factura y el cobro exactos, distinguir parcialidades y verificar moneda. |
| Contabilidad | REP pendientes, historial y pestaña Cobros | Expediente y comparación | Identificar bloqueo bancario, origen y fechas, historial y acuse. Verificar la autorización por paso. |

Las tablas virtualizadas conservan su desplazamiento. Los enlaces de banco usan cuenta, periodo y línea. Los de factura usan el identificador autorizado, la pestaña Cobros y el ancla de pago. No pongas PDF, referencias, motivos, nombres de clientes ni tokens en la URL. Consulta también el [contrato de MCP](mcp-librecarga.md).

## Pruebas del piloto

1. Ejecutar `bun run test:visual`, `bun run test:perf` y el [laboratorio del puente](../scripts/puente/rep/README.md). Comparar 320, 390, 768, 1024, 1280 y 1440 px en ambos temas, con teclado y altura limitada. Contrastar con la revisión anterior en el mismo entorno y distinguir diferencias de tipografía de regresiones de la aplicación.
2. Emplear únicamente expedientes ficticios en las sesiones. Dos personas de Tesorería, dos de Cobranza y dos de Contabilidad alternan el orden entre versiones. Registrar por tarea tiempo hasta identificar la operación, ayuda requerida, selección errónea, explicación del efecto y comentarios sin datos de usuarios.
3. Pedir que localicen la remesa de tres, separen el individual, detecten los 50 centavos sin compensarlos, regresen al abono desde Cobros, recuperen la decisión sin repetirla y expliquen por qué está bloqueado el REP con fechas distintas. Probar un lector de pantalla y zoom de 200 %.
4. Comprobar si cinco de seis personas completan cada tarea sin ayuda y si el tiempo mediano baja 20 %. Medir por separado el percentil 95 de disponibilidad en cargas comparables. No inferir resultados de usuarios a partir de pruebas automáticas.

## Despliegue y recuperación

Primero comprobar revisiones de código, firmas y permisos de las funciones SQL contra el esquema de origen. Aplicar únicamente la migración revisada mediante Lovable y verificar el comprobante y las firmas. Desplegar los dos adaptadores Edge y validar sus lecturas antes de publicar la interfaz. Conservar la pausa contable y verificar ambos dominios y los mapas de Sentry para la revisión publicada.

Ante pérdida de evidencia, permisos incorrectos, totales divergentes, duplicación o selección equivocada, detener la expansión. Recuperar la presentación anterior compatible preservando las validaciones del servidor. Para un resultado de aprobación incierto consultar el mismo acuse. Corregir la base hacia delante. Nunca borrar vínculos para repetir una aprobación. Registrar el cambio y comprobar el estado antes de reanudar.
