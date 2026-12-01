#!/bin/bash
# Instala la extensión en ~/.local/share/gnome-shell/extensions/
# La primera vez hay que cerrar y abrir sesión para que GNOME la cargue.
set -euo pipefail

origen="$(cd "$(dirname "$0")" && pwd)"
uuid="$(sed -n 's/.*"uuid": *"\([^"]*\)".*/\1/p' "$origen/metadata.json")"
[ -n "$uuid" ] || { echo "No se encontró el uuid en metadata.json" >&2; exit 1; }
destino="$HOME/.local/share/gnome-shell/extensions/$uuid"

# Se compila el esquema en una carpeta temporal para no ensuciar el proyecto.
obra="$(mktemp -d)"
trap 'rm -rf "$obra"' EXIT

cp -r "$origen/extension.js" "$origen/renderer.js" "$origen/prefs.js" \
      "$origen/metadata.json" "$origen/schemas" "$obra/"
glib-compile-schemas --strict --dry-run "$obra/schemas"
glib-compile-schemas "$obra/schemas"

mkdir -p "$destino"
find "$destino" -mindepth 1 -delete
cp -r "$obra"/. "$destino/"

echo "Instalada en: $destino"
