# Revisión de errores de Sentry (últimos 14 días)

## Hallazgos

| Issue | Pantalla | Qué pasa | Usuarios |
|---|---|---|---|
| LIBRECARGA-8N (22P02) | Oportunidad CRM | Al guardar una propiedad personalizada, la base rechaza un valor con formato inválido (petición 400 a valores de propiedades). 7 veces hoy, rol Vendedor. | 1 |
| LIBRECARGA-40 (23514) | Detalle de embarque, pestaña Documentos | Al enviar un formulario, una regla de validación de la base lo rechaza. 3 veces hoy, rol Coordinador Logístico. | 1 |
| LIBRECARGA-7G (P0001) | Detalle de embarque | Regla de negocio rechazó una acción (1 vez). Probablemente un candado esperado; se mostrará el mensaje claro si no lo hace. | 1 |
| LIBRECARGA-9S (503 sesión) | Inicio de sesión | Corte momentáneo al validar sesión (2 veces, 05:48). Transitorio; sin cambios. | 1 |
| LIFTGO-11 | Otro proyecto | No pertenece a esta app; no se toca. | — |

## Pasos

1. **Confirmar causa de 8N**: revisar en el código cómo se arma el valor por tipo de propiedad (selección/multiselección/fecha) y probar en pantalla qué captura genera el 400. Corregir sólo la conversión del valor antes de guardar, con prueba focalizada, y mostrar un mensaje en español en lugar del error genérico.
2. **Confirmar causa de 40**: identificar qué formulario de Documentos dispara la validación (subida/edición de documento) y cuál regla falla; si la captura permite un valor que la base nunca acepta, validarlo en el formulario con mensaje claro. No se debilita la regla de la base.
3. **7G**: verificar que el mensaje mostrado sea el del candado (p. ej. demora sin autorizar); si aparece genérico, mapearlo a texto claro.
4. Al corregir, marcar los issues como resueltos en Sentry y anotarlos; pruebas focalizadas solamente (CI/RLS en GitHub Actions). Sin migraciones, sin cambio de versión ni publicación.

## Detalles técnicos
- 8N: `src/features/crm/services/valoresCrm.ts` (`filaValor`/`guardarValor`); columnas `opcion_ids uuid[]`, `valor_fecha date`, `registro_id uuid`. 22P02 = texto que no es uuid/número válido.
- 40: chunk `DocumentosDetalleContenido` → `useEmbarqueDocumentosActions` / `TabDocumentos`; 23514 = CHECK constraint. Los logs de la base ya no conservan el detalle, por eso el paso 2 reproduce primero.
