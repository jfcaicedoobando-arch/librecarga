# Autorización de demoras en embarques

## Qué cambia para el usuario
1. Cuando alguien agrega una demora a un embarque (cargo de costo o de venta cuyo concepto es "Demora", capturada a mano o calculada sola al pasar a Entregado), se guarda con estado **Pendiente de autorización**.
2. Todos los administradores de la empresa reciben una notificación en la campanita: "Nueva demora por autorizar en ELIMPxxxxx", con enlace al embarque.
3. En el embarque, la demora pendiente se ve con una etiqueta ámbar y un botón **Autorizar** / **Rechazar** visible solo para administradores.
4. Mientras esté pendiente, la demora no se puede proformar ni facturar (candado). Rechazada queda como cancelada, con su motivo.
5. En la lista de embarques hay un filtro nuevo **Demoras** con opciones: Todos · Con demoras · Con demoras sin autorizar.

## Hallazgos confirmados
- Hoy las demoras viven como renglones normales de costo y venta: 61 de costo (8 automáticas `demoras_auto`, 53 manuales) y 56 de venta, identificadas por el texto "demora". No hay campo de autorización.
- Ya existe la tabla de notificaciones internas, así que se reutiliza.

## Preguntas abiertas (decisión del usuario)
- Qué hacer con las demoras ya existentes: marcarlas como autorizadas (recomendado) o dejarlas pendientes.

## Detalles técnicos
- Migración: columnas `autorizacion_estado` (`no_aplica` | `pendiente` | `autorizada` | `rechazada`, default `no_aplica`), `autorizada_por`, `autorizada_at`, `motivo_rechazo` en `conceptos_costo` y `conceptos_venta`; backfill de las existentes a `autorizada`.
- Identificación de demora: `origen = 'demoras_auto'` o concepto/descripción que contiene "demora" (sin distinguir acentos/mayúsculas), dentro de un trigger BEFORE INSERT que fija `pendiente` e inserta notificación a cada admin de la organización (por `organization_members`), en la misma transacción.
- RPC `autorizar_demora(p_concepto_id, p_tabla, p_decision, p_motivo)` SECURITY DEFINER con verificación de rol admin en la org activa; la columna no se edita desde la API (guard en trigger UPDATE).
- Candado: el trigger existente de proforma/facturación rechaza conceptos `pendiente`/`rechazada` con código `LC_DEMORA_NO_AUTORIZADA` y mensaje en español.
- Filtro: parámetro nuevo en el RPC/consulta paginada de embarques usando `EXISTS` sobre conceptos con índice parcial `where autorizacion_estado='pendiente'`.
- Pruebas: reglas de detección, candado de facturación y filtro; `db:postcheck` + baseline.
