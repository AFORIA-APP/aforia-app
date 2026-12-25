# Demo en vivo de Aforia

Una página para mostrar Aforia funcionando, sin crear cuentas ni tocar la base real. Tiene dos pantallas conectadas: el **panel del garzón** (la app real, `SMR.html`) y el **celular del cliente** (la página real del QR, `mesa.html`). La "nube" es la simulada de las pruebas: los datos quedan solo en el navegador de quien la abre.

Al abrirla, prepara sola un local de ejemplo con dos semanas de operación simulada (para que la analítica tenga datos) y sienta dos mesas. Luego se pide desde el celular con el código de la mesa, se confirma en el panel y el estado vuelve al celular.

Arriba se elige el **tipo de local** (restaurante, bar / pub, sky bar o cafetería): la demo se vuelve a armar con el plano, la carta, el ambiente y los tiempos de alerta de ese tipo. El botón **Guía** muestra el recorrido para presentarla en unos 10 minutos. "Empezar de nuevo" borra todo y lo arma otra vez con el tipo elegido.

## Archivos

- `pagina.html`: la página de la demo (panel y celular lado a lado; en el teléfono, por pestañas). Prepara el local usando la misma app, como lo haría una persona.
- `arranque.js`: se carga antes que la app en cada pantalla. Acepta solas las confirmaciones, deja la sesión de la demo iniciada, usa memoria si el navegador no permite guardar datos y no instala el modo sin conexión.
- `armar.sh`: arma la demo completa en `demo/dist/` con el código actual del sistema. `demo/dist/` no se guarda en el repositorio.

## Actualizarla después de un cambio

1. `bash demo/armar.sh`
2. Subir el contenido de `demo/dist/` como página de Claude (con `index.html` como página principal), reemplazando la versión anterior.

La prueba `tests/e2e/demo.test.mjs` (parte de `npm test`) arma la demo y hace el recorrido completo: si un cambio del sistema la rompe, falla.

## Lo que no funciona en la demo

Imprimir la hoja de QR y el modo sin conexión: la vista de páginas de Claude no permite ventanas nuevas ni trabajar sin red.
