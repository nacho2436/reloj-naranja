# Reloj Naranja

Extensión de GNOME Shell que muestra un reloj de escritorio minimalista sobre el papel tapiz: horas y minutos grandes superpuestos, con la fecha debajo, totalmente personalizable desde su ventana de preferencias.

![Vista del Reloj Naranja en el escritorio](assets/escritorio.png)

## Características

- **Integrado en el fondo de escritorio:** se dibuja por encima del papel tapiz y por debajo de las ventanas, respetando el panel superior y el dock, y acompaña los cambios de área de trabajo sin parpadear.
- **Colores y transparencia:** color y opacidad independientes para las horas, los minutos (incluye `am`/`pm`) y la fecha, con botón para restablecer los tonos originales (`#cdcdcd`, `#cd6b06` y `#ffffff`).
- **Tipografía y fuentes propias:** selector de familia y estilo de letra con vista previa en vivo, además de un botón para instalar archivos `.ttf`, `.otf`, `.ttc` u `.otc` en `~/.local/share/fonts` y usarlos al instante sin cerrar sesión.
- **Formato de hora y fecha:** elige entre **24 horas** o **12 horas**, muestra u oculta la fecha y selecciona el idioma (automático del sistema, español o inglés).
- **Posición, tamaño y varias pantallas:** 9 puntos de anclaje, margen ajustable en píxeles, escala del 25 % al 200 % y selector de monitor por nombre.

## Preferencias

Puedes personalizar todo en tiempo real desde la ventana de preferencias de la extensión:

![Ventana de preferencias y reloj con colores personalizados](assets/preferencias.png)

Para abrirlas:

- Desde la aplicación **Extensiones** → **Reloj Naranja** → **⚙**, o
- Desde una terminal:

```bash
gnome-extensions prefs reloj-naranja@jose
```

## Requisitos

- **GNOME Shell 50** (probado en Ubuntu 26.04 con Wayland).
- `glib-compile-schemas` (incluido en `libglib2.0-bin`, suele venir instalado).
- *Opcional:* la fuente **Lato** (usada por defecto). Si no está instalada, GNOME usa una alternativa y puedes elegir cualquier otra en Preferencias.

## Instalación

```bash
git clone https://github.com/nacho2436/reloj-naranja.git
cd reloj-naranja
./install.sh
```

Después de instalar (o tras actualizar la extensión en Wayland):

1. **Cierra sesión y vuelve a entrar** para que GNOME Shell cargue la extensión.
2. Actívala desde la aplicación **Extensiones** o ejecutando:

```bash
gnome-extensions enable reloj-naranja@jose
```

## Desinstalación

```bash
gnome-extensions disable reloj-naranja@jose
rm -rf ~/.local/share/gnome-shell/extensions/reloj-naranja@jose
```

## Desarrollo y pruebas

El repositorio incluye dos utilidades en `tools/` para trabajar sin reiniciar tu sesión:

- **Previsualización rápida en PNG** (solo requiere `gjs`, sin GNOME Shell):

  ```bash
  gjs -m tools/preview.js salida.png 100 "2026-02-14T08:45" 24h es "Lato Regular" "" "#cdcdcd,#cd6b06,#ffffff"
  ```

- **Entorno GNOME 50 aislado** en pantalla virtual para probar cambios de código y preferencias:

  ```bash
  tools/gnome-de-prueba.sh iniciar --virtual-monitor 1366x768
  tools/gnome-de-prueba.sh preferencias
  tools/gnome-de-prueba.sh captura captura.png
  tools/gnome-de-prueba.sh parar
  ```

## Estructura del proyecto

| Ruta | Descripción |
| --- | --- |
| `extension.js` | Ciclo de vida de la extensión, colocación en el fondo, carga de fuentes nuevas y soporte de cambio de área de trabajo. |
| `renderer.js` | Dibujo del reloj con Cairo y Pango (independiente de GNOME Shell). |
| `prefs.js` | Ventana de preferencias en GTK 4 / libadwaita. |
| `schemas/` | Esquema GSettings de la extensión. |
| `metadata.json` | Metadatos de la extensión (`reloj-naranja@jose`). |
| `install.sh` | Compila el esquema e instala la extensión en `~/.local/share/gnome-shell/extensions/`. |
| `tools/` | Utilidades de previsualización (`preview.js`) y pruebas aisladas (`gnome-de-prueba.sh`). |
| `assets/` | Capturas usadas en este README. |
