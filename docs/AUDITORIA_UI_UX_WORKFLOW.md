# Auditoría de UI/UX, Workflow y Mockdata — LibreCarga (`librecarga.com`)

- **Entorno auditado:** `https://librecarga.com` (versión observada `v13.824.114`)
- **Organización de prueba:** **Chino Cochino**
- **Enfoque:** Recorrido real por navegador con cuentas de distintos roles (sin incluir credenciales ni contraseñas en este documento; correos ficticios `.test` / `@chino-demo.test`; FacturAPI verificado en **Ambiente Pruebas / Sandbox**, manteniendo facturas en borrador sin timbrado SAT real ni envío de correos a terceros).

---

## (A) Mockdata creada por rol

### 1. Administrador (`admin@chino.com`) — Completado
- **Clientes (`/clientes`):**
  - `Importadora Dragón SA de CV` (CSF PDF de prueba, correo `.test`)
  - `Textiles Pacífico SA de CV` (CSF PDF de prueba, correo `.test`)
- **Proveedor y Agente (`/compras/proveedores`, `/costeo/agentes`):**
  - `Agente Shanghái Express` (Extranjero, Agente de Carga, Tax ID `CN91310000DEMO01`, Bank of China, 30 días de crédito)
- **Tarifario (`/costeo/tarifario`):**
  - Tarifa marítima vigente `01/12/2026 – 31/12/2026`: `AGENTE SHANGHÁI EXPRESS` · `COSCO Shipping Lines` · `Shanghai → Manzanillo` · `USD 2,450.00`, 14 días libres, 22 días de tránsito *(registrada bajo `20'`/`20' ISO Tank` por bug de desplazamiento en el selector de contenedor)*.
- **CRM (`/crm`):**
  - Empresa: `Comercializadora Sol Naciente SA de CV` (convertida de Lead → `Prospecto`)
  - Contacto: `Lucía Méndez` (`lmendez@solnaciente.test`)
  - Oportunidades:
    1. `FCL 40HC Shanghai - Manzanillo Dragón` (`USD 3,400`, estado **Ganada**)
    2. `Comercializadora Sol Naciente SA de CV` (estado **Prospecto**)
  - Solicitud a Pricing: `DIC260001` (estado `Enviada`, ruta `CNSHA → Manzanillo`)
- **Flujo Comercial → Operativo → Fiscal → Financiero:**
  - **Cotización:** `COT-2026-0058` (Autorizada `22.15%`, Aceptada)
  - **Embarque:** `ELIMP00039` (`Confirmado`, BL Master `COSU6391048200`, BL House `SHEXP-SHA-ZLO-0058`, Contenedor `CSNU2026001`, ETD `05/12/2026`, ETA `27/12/2026`, Venta `MXN 64,653.08`, Costo `MXN 50,330.66`, Utilidad `MXN 14,322.42` / `22.2%`)
  - **Proforma:** `PRO-2026-0033` (Aprobada internamente)
  - **Facturación (borradores sin timbrar):** `50041D94` (`MXN 4,060.00`) y `D386E07A` (`USD 3,100.00`)
  - **CxP:** `FP-000057` (`SHX-INV-2026-0058`, `USD 2,450.00`) vinculada y conciliada a `ELIMP00039`
  - **Tesorería:** 12 cuentas bancarias activas verificadas (`MXN 151,287.16 · USD 185.00 · EUR 250.00`)

### 2. Agente de Carga (`agente@chino.com` — `Chino El Agente`) — Completado
- **Tarifas marítimas creadas en `/agente/tarifas` (estado `Pendiente` / pestaña `Borrador`, vigencia `01/12/2026 – 31/12/2026`):**
  1. **Tarifa 1** (`id: 8fef5728-c1a0-4084-94f9-df4d8dbdec80`): `Shanghai, China (CNSHA) → Manzanillo, México (MXZLO)` · `COSCO Shipping Lines` · `40' High Cube` · Flete base `USD 2,150.00` + `SUR-BAF` (`USD 250.00`) + `TER-THD` (`MXN 3,500.00`) · Total comparable `USD 2,400.00 + MXN 3,500.00` · 14 días libres, 18 días tránsito.
  2. **Tarifa 2** (`id: adac5b5a-5faa-4a50-97d2-613df0bd060e`): `Ningbo, China (CNNGB) → Lázaro Cárdenas, México (MXLZC)` · `KMTC Line` · `20' Dry (Standard)` · Flete base `USD 1,680.00` + `DOC-BLD` (`MXN 2,800.00 + IVA`) + `SUR-LSS` (`USD 180.00`).
- **Vistas auditadas:** `/agente`, `/agente/tarifas`, `/agente/garantias`, `/agente/embarques`, `/agente/perfil` (`Todas (30)`, `Borrador (12)`, `Vencida (18)`).

### 3. KAM (`kam@chinocochino.com`) — Completado
- **Empresa / Prospecto (`/crm/empresas`):**
  - `Electrodomésticos del Bajío SA de CV` (`id: ab40d36d-e736-4954-bbad-c397c9a3fd2b`), promovida de `Lead` → `Prospecto` (México, Prospección, Marítimo, volumen `USD 45,000`, puntaje `C · 40`).
- **Contacto (`/crm/contactos`):**
  - `Carlos Ruiz` (`id: f9ca5239-7237-4749-8309-3be02b8e8f82`, `carlos.ruiz@chino-demo.test`, `+52 477 555 0142`, Gerente de Compras e Importaciones, ligado a la empresa y a la oportunidad).
- **Oportunidad comercial (`/crm/oportunidades`):**
  - `FCL 40HC Ningbo - Manzanillo Bajío` (`id: 268e7881-b4c2-4e39-bc11-ad1452743a55`), etapa `En cotización` (`40%`), monto `USD 3,200.00` (ponderado `USD 1.3K`), `Marítimo`, `Ningbo, China (CNNGB) → Manzanillo, México (MXZLO)`, cierre `15/12/2026`, con actividad programada para `05/12/2026`.
- **Solicitud a Pricing (`/costeo/tarifas?tab=bandeja`):**
  - Folio `DIC260002` (`id: 8c3d8d67-682a-4114-920a-5fd002314124`), estado `Enviada` (SLA `Quedan 133 h 25 min`), `Marítimo / FCL / Spot / Importación / FOB`, Industrial, `40' High Cube`, `22000 kg`, `1200 × 235 × 269 cm`, `Ningbo → Manzanillo`, entrega en planta León, Gto.

### 4. Gerente de Operaciones (`gerenteops@chinocochino.com`) — Completado
- **Tarifa de Agente aprobada (`/costeo/tarifas?aprobacion=borrador` → RPC `agente_aprobar_tarifa`):**
  - `Shanghai → Manzanillo` (`CNSHA → MXZLO`), `40' High Cube`, `COSCO Shipping Lines`, Agente `Chino El Agente` (`id: 8fef5728-c1a0-4084-94f9-df4d8dbdec80`).
  - Importe: base `USD 2,150.00` / total con recargos `USD 2,577.42` (`01/12/2026 → 31/12/2026`). Publicada inmediatamente en `/costeo/tarifario` bajo `Vigentes hoy`.
  - Pendientes sin aprobar (por instrucción de aprobar solo 1): `CNNGB → MXLZC` (`KMTC Line`, `USD 2,001.94`) y `KRPUS → MXZLO` (`CMA CGM`, `USD 987.65`), además de 9 borradores con vigencia vencida.
- **Revisión de solicitud a Pricing `DIC260002` (`/costeo/tarifas`, tab `Bandeja de pricing`):**
  - Confirmada en estado `Por responder` (`CNNGB → MXZLO`, `40HC`, cliente `Electrodomésticos del Bajío SA de CV`, solicitada por `kam@chinocochino.com`).

### 5. Coordinador Logístico (`coordinador@chinocochino.com`) — Completado
- **Embarque actualizado (`ELIMP00039` — `Importadora Dragón SA de CV`, `COSU6391048200`, `CSNU2026001`):**
  - **Tracking (Cambio de ETA):** Actualizado de `27/12/2026` → `28/12/2026` con motivo `"Ajuste de itinerario confirmado en portal COSCO (prueba Coordinador Logístico)"` (persistido en línea de tiempo y barra `Arribo: est. 28 dic`).
  - **Nota operativa interna:** Registrada en `Notas y actividad` (`Operación · Nota · Coordinador`), incrementando actividad total de `26` → `27` y filtro `Operación` de `7` → `8`. Sin envío de correos a terceros.
- **Vistas auditadas:** `/inicio` (*Míos* y *Todos*), `/operaciones`, `/embarques` (detalle de `ELIMP00039`), `/proformas` (`PRO-2026-0033`), `/clientes` (`Importadora Dragón SA de CV`), `/cotizaciones`, `/facturacion`, `/costeo/*` y ruta restringida (`/proveedores` → `/sin-acceso`).

### 6. Contador (`contador@chinocochino.com`) — Completado
- **Verificación de FacturAPI (`/configuracion`):**
  - Confirmado **FacturAPI Configurado en Sandbox** (`Ambiente: Pruebas`, `Sin clave de firma webhook`, RFC emisor `HEN200317227` / `HERREN ENERGY`). Contador solo visualiza la pestaña `Facturación` y la sección inferior `Cierres`.
- **Inspección de borradores en `/facturacion` (mantenidos en borrador, sin timbrar ni enviar correos):**
  - `50041D94` (`BORRADOR-5e6950041d94`, `Importadora Dragón SA de CV`, `ELIMP00039` / `PRO-2026-0033`): `MXN 4,060.00` (Subtotal `3,500.00` + `16% IVA 560.00`, PPD / `99`).
  - `D386E07A` (`BORRADOR-eeb2d386e07a`, `Importadora Dragón SA de CV`, `ELIMP00039` / `PRO-2026-0033`): `USD 3,100.00` (`Flete marítimo 20' ISO Tank`, IVA `0%`, TC `19.7268`).
- **Aprobación y pago parcial de prueba en CxP (`FP-000057` / `SHX-INV-2026-0058`):**
  - Aprobada por `contador@chinocochino.com` (justificación requerida ≥10 caracteres) → estado cambió de `Por aprobar` a `Vigente` (`Aprobada`; badge lateral `Por aprobar` bajó de `31` → `30`).
  - Pago parcial de prueba: `USD 450.00` (`Transferencia internacional`, Ref. `TEST-CONTADOR-FP57`, equiv. `MXN 8,877.06` al TC `19.7268`) desde `Banorte · Cuenta operativa USD (USD)`.
  - Saldo restante de `FP-000057`: `USD 2,000.00` (estado `Parcialmente pagada`). Verificado en `/tesoreria/pagos`, `/tesoreria/estado-cuenta` (`Cuenta operativa USD` pasó de `USD 98.00` → `USD -352.00`), `/tesoreria` (CxP USD `11,149.49` → `10,699.49`), `/profit` (`MXN 151,438.56` en bancos) y `/bitacora`.
- **Vistas auditadas:** `/inicio`, `/configuracion`, `/facturacion`, `/compras/*`, `/cobranza/*`, `/comisiones`, `/tesoreria/*`, `/profit/dashboard`, `/reportes/*` y `/bitacora`.

---

## (B) Hallazgos de Workflow y UI/UX

### Rol: Administrador (`admin@chino.com`)

#### Workflow y Reglas de Negocio
1. **Ruptura de vínculo Proveedor ↔ Tarifa ↔ Embarque ↔ CxP (costo duplicado):** El costo proviene de la cotización/tarifa, pero al registrar `FP-000057` en CxP y vincularla al embarque `ELIMP00039`, se genera/duplica costo operativo sin enlazar automáticamente el proveedor/tarifa origen.
2. **Error `CREATE_COTIZACION_FROM_OP` desde CRM:** Al pulsar `Nueva cotización` desde una oportunidad sin `Modo` definido, falla con `CREATE_COTIZACION_FROM_OP` en lugar de pre-abrir el formulario o pedir el campo faltante.
3. **Pérdida de contexto tras aceptar cotización o proforma:** Después de aceptar `COT-2026-0058` o aprobar `PRO-2026-0033`, la navegación no redirige ni destaca el siguiente paso natural (embarque/facturación).
4. **Inconsistencia de métricas entre dashboards:** Los tableros muestran cifras que no siempre coinciden en corte/moneda respecto a los módulos de detalle.
5. **Conversión Lead → Prospecto:** El diálogo muestra copy confuso (`"Conservar empresa"`) y crea una oportunidad automática vacía.
6. **Alta de agente sin creación inline de proveedor:** `Nuevo agente` exige que el proveedor ya exista en Compras sin ofrecer alta rápida en el mismo flujo.
7. **CSF PDF obligatorio en `Nuevo cliente`:** Bloquea el alta rápida de prospectos/clientes si aún no se cuenta con la Constancia de Situación Fiscal en PDF.
8. **Captura de moneda en CxP en el Paso 2:** Obliga a avanzar de paso para definir/corregir la moneda de la factura del proveedor.
9. **Errores 404 en consola/red:** Llamadas a `consultar_etiquetas_margen_embarques` y `consultar_aprobacion_margen_embarque` devuelven `404`.

#### UI/UX y Layout
1. **Selector de contenedor desfasado en Tarifario:** El combobox guardó `20'`/`20' ISO Tank` cuando se seleccionaba otro tipo de contenedor.
2. **Botón flotante `Ver último diagnóstico`:** Se superpone sobre el footer y controles inferiores.
3. **Modales, popovers y toasts semitransparentes:** Dificultan la lectura sobre tablas con contenido denso.
4. **Desbordamiento horizontal en tablas a `1440×900`:** Varias vistas de tabla requieren scroll horizontal incómodo en resolución estándar de escritorio.
5. **Campo `Descripción` colapsado (28px) en CxP:** Impide leer o editar conceptos cómodamente.
6. **Solapamiento `Unidad` vs `Concepto` en Cotizaciones Paso 3:** Los controles se enciman visualmente.
7. **Input de búsqueda de 40px en `/facturacion`:** Ancho insuficiente para buscar por folio, RFC o cliente.
8. **Sidebar colapsado con 49 iconos:** Sobrecarga visual sin agrupación clara en modo colapsado.
9. **Botones `Eliminar` expuestos directamente en listados:** Riesgo de borrado accidental sin jerarquía visual secundaria.
10. **Formulario de Solicitud a Pricing:** Faltan asteriscos `*` en campos obligatorios y mezcla idiomas (español/inglés).

---

### Rol: Agente de Carga (`agente@chino.com` — Portal `/agente/*`)

#### Workflow y Reglas de Negocio
1. **Inconsistencia terminológica (`Borrador` vs `Pendiente`):** La pestaña se llama `Borrador (12)` pero las filas muestran estado `Pendiente` (de aprobación).
2. **Listas largas de Radix Select con desfase al seleccionar (off-by-one):** Tanto en `Naviera` (48 opciones) como en `Tipo de contenedor` (30 opciones, con duplicidad conceptual entre `20' Dry (Standard)` y `20' GP`), hacer clic en un ítem tras hacer scroll puede seleccionar un vecino (p. ej., `40' Hard Top` al elegir `40' High Cube`).
3. **Botón `Guardar tarifa` visualmente habilitado sin validación visible al fallar:** Aun cuando faltan campos obligatorios, el botón luce habilitado y al hacer clic no muestra toast ni hace scroll al primer error; solo conserva el texto `Faltan: ...` arriba.
4. **Valor por defecto contradictorio en recargos locales:** `Recargos locales` preselecciona `FRT-PRE` (inland origen) combinado con `Lado = Destino`. *(Positivo: al elegir `DOC-BLD` cambia automáticamente `Base` a `Por embarque` y existe confirmación `¿Descartar los cambios?` si el formulario está sucio).*
5. **Garantías (`/agente/garantias`) bloqueadas sin proveedores tipo `Naviera`:** Las 48 navieras aparecen como `Proveedor pendiente`; además, pulsar `Ver requisito` no abre diálogo visible.
6. **Acciones limitadas en filas `Pendiente` y filas no interactivas en `/agente/embarques`:** En `/agente/tarifas`, el menú de acciones solo ofrece `Editar` y `Duplicar como nueva` (sin ver detalle ni eliminar borrador). En `/agente/embarques`, hacer clic en una fila no abre detalle.
7. **Expedientes en borrador con UUID crudo:** En `/agente/embarques` (14 filas: 6 En Tránsito, 1 Entregado, 7 Borrador), los borradores se muestran como `Borrador 648e4917` en lugar de un folio legible.

#### UI/UX y Layout
1. **`<title>` congelado en `/agente/tarifas`:** Muestra `"Iniciar sesión · Libre Carga"` en lugar del título del módulo.
2. **Desbordamiento horizontal y recorte de columna fija en `/agente/tarifas` a `1280×800`:** La tabla fuerza scroll horizontal para `Contenedor`, `Flete base`, `Vigencia` y `Acciones`; al desplazarse, la columna fija `RUTA` se superpone y recorta `FLETE BASE` (p. ej. `USD 987.65` → `87.65`). Falta buscador/filtro en la tabla y la pestaña `Reemplazada (0)` salta a una segunda línea.
3. **Badges estirados y texto recortado:** El badge `Pendiente` se estira verticalmente en filas con aviso `Vigencia vencida...` y ese texto queda recortado.
4. **Alineación rota en recargos y mezcla de idioma fiscal (`+ IVA` vs `+ VAT`):** Los mensajes de error bajo `Monto del recargo` desalinean la fila; el label de `Concepto` se trunca (`FRT-PRE · Pre-...`); los recargos locales muestran `+ IVA` y los internacionales `+ VAT`.
5. **Tecla `Escape` cierra todo el modal `Nueva tarifa`:** Al presionar `Esc` esperando cerrar un popover/select, se cierra el diálogo completo.
6. **Layout shift en header y recorte en `/agente/garantias` y `/agente/embarques`:** El header salta de 1 a 2 filas cuando carga el pill `Chino Cochino` y el logo superior izquierdo tarda/luce vacío; en `/agente/garantias` el placeholder se corta en `Buscar naviera por nombr` y el botón `Ver requisito` se recorta a la derecha; en `/agente/embarques` las columnas `ETD`, `ETA` y `Estado` se desbordan y el formato de ruta es inconsistente (`Ningbo → Manzanillo` vs `Ningbo, China (CNNGB) → Manzanillo, México (MXZLO)`).

---

### Rol: KAM (`kam@chinocochino.com` — Vendedor / CRM)

#### Workflow y Reglas de Negocio
1. **Cero pre-llenado de Oportunidad → Solicitud a Pricing:** `+ Nueva solicitud` desde la pestaña `Pricing` de la oportunidad solo pre-llena `Solicitante` y `Cliente`, omitiendo `Modo`, `Puerto de origen` y `Puerto de destino`.
2. **Campos obligatorios ocultos en Solicitud a Pricing:** Solo 3 campos muestran `*`, pero al intentar `Enviar a Pricing` se bloquea exigiendo 5 campos sin asterisco (`Sector económico`, `IMO`, `Estibable`, `Unidad de medida` y `Dimensiones`), pidiendo `Estibable` y `Dimensiones` incluso para `FCL`.
3. **Bloqueo en Cotización Marítima sin tarifa vigente:** `Nueva cotización` desde la oportunidad sí pre-llena bien prospecto, moneda `USD` y ruta, pero exige una tarifa vigente en `Tarifa marítima vinculada`, bloqueando el avance del borrador mientras Pricing no responda `DIC260002`. Además, el enlace `Abrir CRM` en `Prospecto` apunta a `/crm/leads` en lugar de `/crm/empresas`.
4. **Fricción en conversión Lead → Prospecto y Contactos:** Al convertir crea una oportunidad automática con el nombre de la empresa sin heredar ruta/modo/contactos y muestra botón `Conservar empresa` en lugar de `Mantener como Lead`. `Ligar contacto` en empresa no permite crear inline; `+ Nuevo contacto` no preselecciona la empresa; el formulario tiene 3 campos telefónicos; y en oportunidad `Ligar contacto` carece de buscador.
5. **Permisos y navegación incoherentes para KAM:**
   - El enlace lateral `Solicitudes de pricing` abre `/costeo/tarifas` en la pestaña `Tarifas de costeo` (donde incluso muestra botones de alta/importación de tarifas) en lugar de `?tab=bandeja`.
   - En `/inicio`, los enlaces del resumen apuntan a `/embarques`, módulo que no aparece en el menú lateral de KAM (solo `Operaciones`).
   - En `Editar oportunidad`, `Etapa *` aparece deshabilitado pese al subtítulo, y permite editar `Margen esperado (%)` aunque fuera figure `Sin autorizar` / bloqueado para KAM.
   - *(Positivo)* `Configuración` en CRM está correctamente oculta, `/clientes` es solo lectura y hubo `0` errores de consola y `0` HTTP `>= 400`.

#### UI/UX, Datos y Layout
1. **Inconsistencias de cálculo y caché:** En la oportunidad, el card `Puntaje` siguió mostrando `Monto estimado: Sin capturar (0 de 30)` y `Contacto ligado: 0 de 15` tras guardar ambos; hay doble campo de fecha (`Cierre estimado` y `Fecha estimada de cierre`); en Kanban los totales variaron entre cargas (`MXN 4.8M` vs `MXN 686.4K` ignorando `USD 208,830.00` vs `MXN 4.1M`); y en `Bandeja de pricing` al abrir `DIC260002` mostró temporalmente estado cacheado `Borrador` y el contenedor previo (`40' Hard Top`), además de SLA `133 h 24 min` vs `36 h hábiles`.
2. **Mezcla de idiomas y catálogos duplicados:** En Pricing conviven inglés (`Commodity`, `Quantity`, `Weight`, `Units of measurement`, `Dimensions`, `Delivery`) y español, con mensajes de error en español; existen pares redundantes (`Container Size` vs `Tipo de contenedor`, `IMO` vs `Clase IMO`), países duplicados (`China`/`CHINA`, `EE.UU.`/`United States`) y fechas `MM/DD/YYYY` en inputs vs `DD/MM/YYYY` en tablas.
3. **Modal automático intrusivo y popovers:** Al cambiar etapa a `En cotización`, abre `Nueva actividad` ~2s después sin aviso, interceptando clics; el menú `+ Nuevo` es semitransparente y varios selects dentro de modales renderizan desplazados o con bajo contraste.
4. **Overflow y truncamiento a `1280×800`:** Las pestañas `Reportes` y `Brokers` en CRM se recortan horizontalmente; `Propiedades` de empresa despliega ~30 campos sin acordeones; el Kanban requiere scroll horizontal y `Tabla` recorta `Monto`; los breadcrumbs de detalle muestran `…`.

---

### Rol: Gerente de Operaciones (`gerenteops@chinocochino.com`)

#### Workflow, Permisos y Reglas de Negocio
1. **Error HTTP 404 en `/embarques` y detalle (`ELIMP00039`):** Cada visita dispara `POST .../rest/v1/rpc/consultar_etiquetas_margen_embarques` con respuesta `404 Not Found`.
2. **Sin flujo visible para reasignar Responsable Operativo:** En `/operaciones` hay `2` embarques "Sin asignar" y `33` en `Admin`, pero en el detalle de `ELIMP00039` `Responsable operativo: Admin` es texto estático y ni `Editar` ni `Más acciones` permiten reasignar coordinador.
3. **Permisos financieros amplios para Gerente de Operaciones:** Aunque no ve `Configuración`, tiene acceso completo en el menú lateral a `Ventas (CxC)`, `Facturación (11)`, `Compras (CxP)`, `Dinero / Tesorería`, `Cuentas bancarias`, `Conciliación bancaria` y `Pagos programados`.
4. **Sin cola de cotizaciones por autorizar:** En `/cotizaciones` (`48` registros: `47` `En operación`, `1` `Rechazada`), no existe filtro/cola visible de `"Pendiente de autorización"`.
5. **Contradicción en checklist de Cierre (`ELIMP00039?tab=cierre`):** *Facturación al cliente* reporta `2 en factura borrador (sin emitir)` mientras *Cuentas por cobrar al día* dice *"Todavía no hay facturas registradas"*, y *Cuentas por pagar al día* muestra `1 factura(s) de proveedor por pagar · USD 2,450.00` mientras *Costos y facturas* afirma *"El buzón está vacío"*.

#### UI/UX, Consistencia de Datos y Layout
1. **Discrepancia de alertas y conteos:** `/operaciones` muestra `0 alertas` (`Sin alertas`), mientras el sidebar y `/embarques` reportan `1` alerta (`Cierre operativo: 1`). En `/costeo/tarifas`, el KPI/filtro indica `Pendientes (3)` pero el tab `Tarifas` lista `12` (incluyendo `9` borradores vencidos).
2. **Diferencia de monto Tarifas vs Tarifario:** `/costeo/tarifas` muestra el total con recargos (`USD 2,577.42`) y `/costeo/tarifario` solo el flete base (`USD 2,150.00`) sin indicar recargos; además, `AGENTE SHANGHÁI EXPRESS` aparece en columna `20"` (`USD 2,450.00`) aunque sus observaciones dicen `FCL 40HC`.
3. **Overflow horizontal a `1280×800` y 11 pestañas en detalle:** Ocurre en `/costeo/tarifario`, `/costeo/agentes`, `/embarques` (`Contenedores` truncada) y en las 11 pestañas de `ELIMP00039` (`Conciliación`, `Utilidad`, `Cierre`, `Notas y actividad` ocultas tras flechas).
4. **Textos truncados, pluralización y registros QA:** `"1 embarques activos"` en `/operaciones`; descripción de alerta truncada (`"...CxC o Cx..."`); expedientes históricos (`ELNAC92611`–`ELNAC92615`) con `- → -`; `<title>` genérico `"Inicio · Libre Carga"` en `/costeo/tarifario` y `/costeo/agentes`; registros QA visibles (`QA Pr203...`, `QA Release...`) con `aria-label` desfasado.

---

### Rol: Coordinador Logístico (`coordinador@chinocochino.com`)

#### Workflow, Permisos y Reglas de Negocio
1. **Errores HTTP 404 / 403 y pantalla en blanco en `/sin-acceso`:**
   - `POST /rest/v1/rpc/consultar_etiquetas_margen_embarques` devuelve `404` en `/embarques` y `ELIMP00039`.
   - Al abrir ficha de cliente (`/clientes/...`), `POST /rest/v1/rpc/profit_por_cliente` devuelve `403` y deja la tarjeta `Utilidad` visible con `—`.
   - Al navegar a `/proveedores`, redirige a `/sin-acceso` mostrando solo un toast `"No tienes acceso a esa sección"` con `<main>` completamente en blanco y breadcrumbs todavía en `Inicio > Compras > Proveedores`.
2. **Inconsistencias de visibilidad financiera y menú:** En `/inicio` la utilidad está oculta para Coordinador, pero en `/operaciones` aparece el KPI `USD 12.6K` de profit y dentro de `ELIMP00039` siguen visibles `Facturación`, `Conciliación` y `Utilidad`. El sidebar muestra secciones administrativas/comerciales completas (`Ventas (CxC)`, `Facturación`, `Proformas`, `Clientes` con `+ Nuevo Cliente`/`Importar CSV`, y `Costeo` completo).
3. **Estados divergentes entre `/operaciones` y `/embarques`:** `Llegada / En Proceso / Finalizado` vs `Arribo / En Aduana / Entregado / EIR / Por liquidar / Cerrado`.
4. **Registro de tracking limitado frente al texto de ayuda:** El copy invita a copiar el último evento de la naviera y registrarlo con `+ Registrar Evento`, pero el modal solo ofrece `Actualizar ETA` y `Registrar llegada real` (sin hitos intermedios como zarpe/ETD real, transbordos o inspecciones).
5. **Checklist de Cierre sin requisitos documentales:** En `ELIMP00039?tab=cierre`, reporta `"1 proveedor(es) sin archivo recibido ni factura vigente vinculada: Costos sin proveedor asignado"` y `"No hay requisitos documentales por validar"` pese a que `Documentos` está vacío.

#### UI/UX y Layout
1. **11 pestañas con scroll y solapamiento en `ELIMP00039`:** A `1280×800`, *Conciliación*, *Utilidad*, *Cierre* y *Notas y actividad* quedan ocultas; al desplazar, el botón flotante `<` se encima sobre *Demoras y Garantías*. Los 11 `tabpanel` permanecen montados y muestran esqueletos breves al cambiar.
2. **Overflow horizontal en tablas a `1280×800`:** En `/embarques`, `/proformas`, `/clientes`, `/costeo/agentes` y `/costeo/tarifario` se recortan columnas derechas (*Total USD*, *Estado*, *Por cobrar*, *Contacto*, *Teléfono*).
3. **Metadatos y progreso confuso:** En `/costeo/agentes` el `<title>` dice `"Cotizaciones · Libre Carga"`; expedientes `ELNAC92615`–`ELNAC92611` muestran `- → -`; en `PRO-2026-0033`, la línea de progreso muestra `Emitida → Aprobación interna → Facturada → Convertida a borrador`, generando ambigüedad sobre si ya fue facturada.

---

### Rol: Contador (`contador@chinocochino.com`)

#### Workflow y Consistencia Contable / Flujo de Caja
1. **Desfase en Flujo Proyectado (`/tesoreria/flujo`) tras pago parcial:** En la semana `2026-W53`, `SHX-INV-2026-0058` (`FP-000057`) sigue proyectándose por el total original `USD 2,450.00` (`MXN 48,330.66`) en lugar del saldo insoluto `USD 2,000.00` (`MXN 39,453.60`), mientras `Saldo hoy (MXN aprox)` muestra `MXN 160,315.62` (`MXN 8,877.06` arriba de `/profit` `MXN 151,438.56`). Ambos desfases se compensan y ocultan la discrepancia.
2. **Sobregiro bancario silencioso:** Registrar `USD 450.00` contra `Banorte · Cuenta operativa USD` (saldo `USD 98.00`) dejó la cuenta en `USD -352.00` (y total USD en `-265.00`) sin alerta ni confirmación de sobregiro.
3. **Cuenta bancaria por defecto errónea en `Registrar pago` CxP:** Para `FP-000057` en `USD`, el modal preselecciona una cuenta en `MXN` (`BBVA · AUD 0122 PRUEBA MXN`) y bloquea el botón indicando discrepancia de moneda en lugar de autoseleccionar una cuenta `USD`.
4. **Omisión de `EUR` y conteos divergentes:** `/facturacion` (`Cobrar`) omite `EUR 1.00` (`SF464101`), mientras `/cobranza` sí lo incluye; `/compras` (`Top proveedores` y `Antigüedad`) ignora `USD 10.7K` y `EUR 101`; los conteos de facturación difieren (`11` en sidebar, `21` en `/inicio`, `26` embarques / `3` proformas / `19` por timbrar en `/facturacion`).
5. **Vínculo Embarque–Factura CxP en `FP-000057` y botón `Enviar recordatorio`:** `Conceptos` muestra `ELIMP00039` pero el campo general queda vacío, obligando a justificar al aprobar; la factura internacional muestra tarjeta `Documentos del CFDI` (XML/PDF); y en borradores no timbrados (`50041D94`) el botón `Enviar recordatorio` aparece habilitado.
6. **Cierres, `<title>` y `/inicio`:** Cierre contable y Corte CxC están enterrados al final de `Configuración → Facturación`; `/inicio` muestra vencimientos de ago–oct como *"próximas a pagar"*, mezcla conversión implícita a `MXN 5.5K` y etiqueta `21 por timbrar` para `21 Embarques con hueco`; `/profit` mantiene `DSO`, `DPO` y `Runway` en `N/D`.

#### UI/UX, Textos y Layout
1. **Colisiones KPI y desbordamiento:** En `/compras` (`1280×800`), `Por pagar` invade `Vencido`; en `/compras/facturas`, `ESTADO` se recorta; en `/cobranza/aging`, las 5 cubetas enciman montos; en `/tesoreria/pagos` y `/tesoreria/flujo` (`779×723`), los filtros y tarjetas KPI se superponen.
2. **Prefijos de moneda duplicados en `/reportes/cierre-mensual`:** `USDUSD 0.00`, `MXNMXN 0.00`, `USDUSD 3,277.42`, `MXNMXN 64,653.08`.
3. **`<title>` congelado en `"Iniciar sesión · Libre Carga"`:** En `/inicio`, `/compras`, `/compras/conciliacion`, `/compras/aging`, `/compras/reportes`, `/cobranza/aging` y `/tesoreria/conciliacion`.
4. **Cadenas técnicas crudas y UX de carga:** Eventos `insertar_conceptos_cfdi` / `vincular_embarque_sugerido`, mensaje *"procedencia no verificable — Importe declarado: 1.00"*, registro duplicado `Actividad registrada: pagar`, UUID crudo en `/tesoreria/conciliacion` (`Devolución de anticipo dfcb2dfa-...`), etiquetas pegadas en `/bitacora` (`encxp`, `entesoreria`, `enauth`, `enembarques`), parpadeo inicial `0 de 0` y tooltip grande de `Fecha de pago` tapando tarjetas en `Registrar pago`.
5. **Red y permisos:** `0` errores HTTP `>= 400` durante la sesión de Contador; `/tesoreria/cuentas` es solo lectura (solo permite `Traspaso entre cuentas`).

---

## (C) Priorización sugerida (Quick Wins vs Mejoras estructurales)

### Quick Wins (Alto impacto visual / bajo esfuerzo)
1. **Corregir `<title>` dinámico por ruta** en todo el router autenticado (actualmente queda congelado en `"Iniciar sesión · Libre Carga"`, `"Inicio · Libre Carga"` o `"Cotizaciones · Libre Carga"`).
2. **Eliminar prefijos duplicados en `/reportes/cierre-mensual`** (`USDUSD` / `MXNMXN`) y corregir pluralizaciones/cadenas pegadas (`"1 embarques activos"`, `encxp` / `entesoreria`, eventos `snake_case` en historial CxP y UUID crudo en conciliación).
3. **Estandarizar opacidad en modales, popovers y toasts** (quitar transparencia que dificulta lectura sobre tablas) y reposicionar el botón flotante `Ver último diagnóstico`.
4. **Autoseleccionar cuenta bancaria de la misma moneda** en `Registrar pago` CxP y deshabilitar `Enviar recordatorio` en facturas en `Borrador`.
5. **Marcar con `*` todos los campos realmente obligatorios** en Solicitud a Pricing, unificar idioma (`Español`) y corregir el botón `Conservar empresa` → `Mantener como Lead` y el enlace `Abrir CRM` en `Prospecto` (`/crm/empresas`).
6. **Ajustar anchos mínimos y tooltips:** Input de búsqueda en `/facturacion` (>40px), campo `Descripción` en CxP (>28px), solapamiento `Unidad`/`Concepto` en Cotizaciones Paso 3, y tooltip de `Fecha de pago` en `Registrar pago`.
7. **Corregir redirección/pantalla en blanco de `/sin-acceso`** para mostrar un estado vacío claro con botón de regreso y limpiar breadcrumbs.

### Mejoras Estructurales (Flujo de negocio, integridad de datos y arquitectura UI)
1. **Unificar vínculo y flujo Proveedor ↔ Tarifa ↔ Embarque ↔ CxP:** Evitar doble contabilización de costo entre la tarifa/cotización y `FP-*` en CxP, poblar el embarque general cuando viene por `Conceptos`/`vincular_embarque_sugerido` y permitir alta inline de Proveedor desde `Nuevo agente`.
2. **Corregir cálculo de Flujo Proyectado (`/tesoreria/flujo`) y control de sobregiro:** Usar saldo insoluto real tras pagos parciales (`USD 2,000.00` en lugar de `USD 2,450.00`), alinear `Saldo hoy` con Tesorería/Profit, incluir `USD`/`EUR` en todos los resúmenes (`Cobrar`, `Compras`, `Inicio`) y agregar alerta/confirmación de sobregiro bancario.
3. **Cerrar brechas de CRM → Pricing → Cotizaciones → Operaciones:** Pre-llenar modo/origen/destino al crear Solicitud a Pricing desde Oportunidad, no exigir `Estibable`/`Dimensiones` bloqueantes en `FCL`, resolver error `CREATE_COTIZACION_FROM_OP` cuando falta `Modo`, habilitar flujo de reasignación de `Responsable operativo` en embarques, y unificar estados entre `/operaciones` y `/embarques`.
4. **Matriz de permisos consistente por rol:** Ocultar botones/tarjetas/RPCs no autorizados (`profit_por_cliente` 403 en Coordinador, sección financiera para Gerente Ops/Coordinador según matriz deseada, menú `Solicitudes de pricing` directo a `?tab=bandeja` para KAM) y eliminar las llamadas 404 a `consultar_etiquetas_margen_embarques` y `consultar_aprobacion_margen_embarque`.
5. **Rediseño responsivo de tablas y selectores (`1280×800` y `1440×900`):** Resolver desbordamiento horizontal en `/embarques`, `/proformas`, `/clientes`, `/agente/tarifas`, `/costeo/*` y `/compras/*`; agrupar las 11 pestañas de detalle de embarque o usar menú secundario; y reemplazar/corregir los Radix Select largos (`Naviera`, `Tipo de contenedor`) que presentan desfase off-by-one.
