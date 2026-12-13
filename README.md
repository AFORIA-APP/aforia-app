# SMR Enterprise · Maqueta 3D

Sistema de reservas y operación de mesas para restaurantes, con el salón representado como **maqueta 3D** (Three.js) y registro de **cada hito de tiempo** para análisis.

Es un único archivo `index.html`: se abre directo en el navegador o se publica con GitHub Pages. Los datos se guardan en el navegador (localStorage) y se pueden exportar.

## Qué mide

Cada visita a una mesa registra: llegada → sentado → cada pedido (enviado / listo en cocina / entregado) → cuenta pedida → pago → clientes salen → mesa limpia.

Con eso se calcula:

| Área | Métricas |
|---|---|
| Ventas | ventas, ticket promedio, gasto por persona, propina %, visitas, rotación por mesa, RevPASH, ocupación de asientos |
| Tiempos | espera en fila, abandono de fila, error de cotización de espera, sentado→pedido, tiempo de cocina, listo→entregado, ocupación de mesa, cuenta→pago, limpieza, ciclo completo |
| Reservas | no-show, cancelación, puntualidad, anticipación, canal, origen de las visitas (reserva / fila / directo) |
| Desglose | ventas por día, mapa de calor de ocupación (día × hora), llegadas por hora, distribución de la duración, ventas por categoría, top productos, rendimiento por mesero, por mesa y por tamaño de grupo |

Exportación CSV (separador `;`, listo para Excel) de visitas, ítems, reservas y lista de espera.

## Módulos

- **Sala 3D**: maqueta con mesas, sillas, personas y platos según el estado; color por etapa y temporizador con alerta (amarillo/rojo) según los umbrales configurados. Clic en una mesa abre su ficha: sentar, comanda, línea de tiempo, cuenta, cobro, liberar, limpiar.
- **Editar plano**: arrastrar mesas, agregar (cuadrada, redonda, larga), rotar, duplicar, capacidad, zonas (tamaño, piso, terraza, barra).
- **Reservas**: alta con canal, asignación automática de mesa, confirmación, check-in, no-show, cancelación y diagrama de ocupación del día por mesa.
- **Lista de espera**: tiempo cotizado automático vs. tiempo real, sentar en mesa libre, abandono.
- **Cocina (KDS)**: pedidos en preparación y listos para servir, con alertas por tiempo de preparación.
- **Analítica**: todos los indicadores por rango de fechas.
- **Configuración**: carta (precio y tiempo de preparación), meseros, horario, umbrales, respaldo y restauración en JSON, y datos de demostración.

## Simulación y datos demo

- **▶ Simular servicio** genera clientes, reservas, pedidos y pagos en vivo, con el reloj acelerado (x10 a x120). **⏭ Próximo servicio** adelanta el reloj al siguiente almuerzo o cena.
- La primera vez se generan 21 días de historial demo para que la analítica tenga datos. Se pueden borrar o regenerar en Configuración (los registros reales se conservan).

## Uso

Abre `index.html` en un navegador moderno (necesita internet para cargar Three.js desde jsDelivr). Si existían datos de la versión 2D anterior (`SMR_MASTER_V3`), se importan la carta y la posición de las mesas.
