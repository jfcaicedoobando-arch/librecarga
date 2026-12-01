# Tarifas en euros con conversión automática a dólares

## Objetivo
1. Capturar tarifas (flete base y recargos internacionales) en EUR.
2. En "Opciones del tarifario" de la oportunidad (Pricing), mostrar el monto en EUR, su conversión a USD del día y la fecha del tipo de cambio (como en la imagen).
3. Al cotizar con esa opción, convertir EUR→USD con el tipo de cambio de ese día; la cotización sale en USD y ese monto queda fijo hasta el pago.

## Lo que ya existe (verificado)
- La tabla de tipos de cambio DOF/Banxico ya guarda diario el peso por dólar y el peso por euro (hoy: 19.6598 y 21.5068). No hace falta otra fuente.
- Tarifas: 819 en USD, 1 en MXN. Los recargos internacionales sólo permiten USD.

## Regla de conversión
- EUR→USD del día = (pesos por euro) ÷ (pesos por dólar), del registro DOF más reciente con fecha ≤ hoy (CDMX). Ej.: 21.5068 ÷ 19.6598 = 1.0939 → EUR 300.00 = USD 328.18.
- Si ese día no hay euro publicado, se usa el último día hábil disponible y se muestra su fecha. Si no hay ninguno, no se permite cotizar con la tarifa en EUR y se avisa.
- Redondeo a 2 decimales con las utilidades financieras actuales.

## Pasos
1. **Captura en EUR**: agregar EUR al selector de moneda del flete base en "Nueva tarifa" (marítima, aérea, terrestre) y en carga masiva Excel; recargos internacionales aceptan USD o EUR. Recargos locales siguen en MXN.
2. **Calculadora en Pricing**: en cada opción del tarifario, si es EUR, mostrar "EUR 300.00 · Conversión: USD 328.18 · TC EUR→USD 1.0939 del 30/11/2026". También en el detalle de la tarifa.
3. **Cotizar**: "Cotizar con esta opción" convierte flete y recargos EUR a USD con el TC del día, los precarga en USD y guarda en la cotización el TC usado, su fecha y el monto original en EUR (trazabilidad).
4. **Monto congelado**: la cotización conserva el monto y TC guardados; recotizar o volver a abrir no recalcula. Embarque, proforma y factura heredan el USD ya guardado (comportamiento actual de copia), así queda fijo hasta el pago.
5. Pruebas de la regla de conversión, fallback de fecha y congelamiento.

## Detalles técnicos
- Migración: ampliar CHECK de `costeo_tarifas.moneda` y de `costeo_tarifa_recargos` (`internacional` → USD|EUR); en `cotizaciones` (o renglones de costo) columnas opcionales `tc_eur_usd`, `tc_eur_usd_fecha`, `monto_origen_eur`. Revisar RPCs de guardado de tarifas y la revalidación SQL de cotización (compara renglón vinculado con monto de tarifa: debe comparar contra el monto convertido con el TC guardado).
- Función pura `convertirEurUsd(eurMxn, usdMxn)` en `src/features/costeo/domain/`, hook reutilizando `useTcDofPorFecha`.
- No se toca el cálculo de margen ni las tarifas USD existentes.

## Preguntas abiertas
- ¿El TC a usar es el DOF/Banxico (cruzado vía pesos) o uno manual acordado con el agente?
