#!/bin/bash
# GNOME Shell de prueba, aislado de tu sesión, para probar la extensión sin cerrar
# sesión. No abre ninguna ventana: usa pantallas virtuales y su propio bus,
# configuración y datos (en una carpeta temporal).
#
#   tools/gnome-de-prueba.sh iniciar [--virtual-monitor ANCHOxALTO]...   arranca e instala la extensión
#   tools/gnome-de-prueba.sh instalar                                    reinstala tras cambiar el código
#   tools/gnome-de-prueba.sh parar
#   tools/gnome-de-prueba.sh listo                                       espera a que la extensión esté activa
#   tools/gnome-de-prueba.sh evaluar 'código JavaScript'                 se ejecuta dentro de GNOME
#   tools/gnome-de-prueba.sh captura salida.png                          captura su pantalla
#   tools/gnome-de-prueba.sh ajuste get|set ESQUEMA CLAVE [VALOR]
#   tools/gnome-de-prueba.sh preferencias                                abre la ventana de preferencias
#   tools/gnome-de-prueba.sh xdotool ...                                 clics y teclas en sus ventanas
#
# Tras cambiar el código: «instalar» y «iniciar» de nuevo, porque GNOME no recarga
# una extensión ya activa. Si solo cambió prefs.js, basta con «instalar» (cierra la
# ventana de preferencias que hubiera abierta) y volver a abrirla.
set -euo pipefail

PROYECTO="$(cd "$(dirname "$0")/.." && pwd)"
UUID="reloj-naranja@jose"
ESQUEMA="org.gnome.shell.extensions.$UUID"
TRABAJO="${TMPDIR:-/tmp}/reloj-naranja-prueba"

aislar() {
    export HOME="$TRABAJO/home"
    export XDG_DATA_HOME="$HOME/.local/share"
    export XDG_CONFIG_HOME="$HOME/.config"
    export XDG_CACHE_HOME="$HOME/.cache"
    export XDG_STATE_HOME="$HOME/.local/state"
    export XDG_RUNTIME_DIR="$TRABAJO/run"
    export GSETTINGS_BACKEND=keyfile
    export PULSE_SERVER=unix:/nonexistent
    export GDK_BACKEND=x11
    export GSETTINGS_SCHEMA_DIR="$XDG_DATA_HOME/gnome-shell/extensions/$UUID/schemas"
    unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS
}

# Procesos arrancados con el entorno de prueba: se reconocen por su XDG_RUNTIME_DIR.
procesos() {
    local pid
    for pid in $(pgrep -u "$USER"); do
        [ -r "/proc/$pid/environ" ] || continue
        if tr "\0" "\n" 2>/dev/null <"/proc/$pid/environ" | grep -qxF "XDG_RUNTIME_DIR=$TRABAJO/run"; then
            echo "$pid"
        fi
    done
}

# GNOME deja montadas carpetas FUSE dentro de su carpeta temporal: se desmontan.
desmontar() {
    local punto
    for punto in $(mount | awk -v raiz="$TRABAJO/run" 'index($3, raiz) == 1 {print $3}' | sort -r); do
        fusermount3 -u "$punto" 2>/dev/null || fusermount -u "$punto" 2>/dev/null || umount -l "$punto" 2>/dev/null || true
    done
}

parar() {
    local pid
    # Primero solo GNOME y su bus: el resto de servicios sale solo al quedarse sin bus.
    for pid in $(procesos); do
        case "$(cat "/proc/$pid/comm" 2>/dev/null)" in
            gnome-shell|dbus-daemon|dbus-run-session) kill "$pid" 2>/dev/null || true ;;
        esac
    done
    for _ in $(seq 1 20); do
        desmontar
        [ -z "$(procesos)" ] && break
        sleep 0.25
    done
    for pid in $(procesos); do kill -9 "$pid" 2>/dev/null || true; done
    desmontar
    rm -rf "$TRABAJO/run"

    # GNOME deja algunos asistentes (por ejemplo wsdd) reparentados al gestor de
    # systemd. Si el sistema no deja cerrarlos desde aquí, al menos se avisa.
    local restantes
    restantes="$(procesos | wc -l)"
    if [ "$restantes" -gt 0 ]; then
        echo "No se pudieron cerrar $restantes procesos de prueba:" >&2
        for pid in $(procesos); do
            echo "  $pid $(tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | cut -c1-80)" >&2
        done
        echo "Ciérralos desde un terminal con: pkill -f '$TRABAJO'" >&2
    fi
}

instalar() {
    aislar
    "$PROYECTO/install.sh"

    # La ventana de preferencias abre en otro proceso, que conserva el código ya leído:
    # se cierra para que al abrirla use el nuevo.
    local pid
    for pid in $(procesos); do
        if tr '\0' ' ' 2>/dev/null <"/proc/$pid/cmdline" | grep -q "org.gnome.Shell.Extensions"; then
            kill "$pid" 2>/dev/null || true
        fi
    done
}

consultar() {
    aislar
    gdbus call --address "$(cat "$TRABAJO/bus")" --dest org.gnome.Shell \
        --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "$1"
}

listo() {
    local respuesta
    for _ in $(seq 1 240); do
        respuesta="$(consultar "(() => {
            const e = Main.extensionManager.lookup('$UUID');
            return e !== undefined && e.state === 1; })()" 2>/dev/null || true)"
        if echo "$respuesta" | grep -q true; then
            echo "Extensión activa en el GNOME de prueba"
            return 0
        fi
        sleep 0.5
    done
    echo "El GNOME de prueba no respondió. Registro: $TRABAJO/gnome.log" >&2
    grep -n "JS ERROR\|reloj-naranja" "$TRABAJO/gnome.log" >&2 | head -20 || true
    return 1
}

# Xwayland crea su propia pantalla X, con su propia clave: se guardan para poder usar xdotool.
conectar_x() {
    local pid
    for pid in $(procesos); do
        if [ "$(cat "/proc/$pid/comm" 2>/dev/null)" = Xwayland ]; then
            tr "\0" "\n" <"/proc/$pid/environ" | grep -E '^(DISPLAY|XAUTHORITY)=' > "$TRABAJO/x" || true
        fi
    done
}

arrancar() {
    parar
    aislar
    mkdir -p "$TRABAJO/run" && chmod 700 "$TRABAJO/run"
    instalar
    gsettings set org.gnome.shell enabled-extensions "['$UUID']"

    # Sin --unsafe-mode, GNOME no deja evaluar código desde fuera.
    (dbus-run-session -- bash -c '
            echo "$DBUS_SESSION_BUS_ADDRESS" > "'"$TRABAJO"'/bus"
            exec /usr/bin/gnome-shell --headless --wayland --unsafe-mode "$@"
        ' _ "$@" > "$TRABAJO/gnome.log" 2>&1 &)
    listo
    conectar_x
}

case "${1:-}" in
    iniciar)
        shift
        arrancar "$@"
        ;;
    instalar)
        instalar
        ;;
    parar)
        parar
        ;;
    listo)
        listo
        ;;
    evaluar)
        consultar "$2"
        ;;
    captura)
        aislar
        gdbus call --address "$(cat "$TRABAJO/bus")" --dest org.gnome.Shell.Screenshot \
            --object-path /org/gnome/Shell/Screenshot \
            --method org.gnome.Shell.Screenshot.Screenshot false false "$2" >/dev/null
        ;;
    ajuste)
        aislar
        shift
        gsettings "$@"
        ;;
    preferencias)
        aislar
        gdbus call --address "$(cat "$TRABAJO/bus")" --dest org.gnome.Shell.Extensions \
            --object-path /org/gnome/Shell/Extensions \
            --method org.gnome.Shell.Extensions.OpenExtensionPrefs "$UUID" "" "{}" >/dev/null
        ;;
    xdotool)
        aislar
        set -a
        # shellcheck disable=SC1091
        . "$TRABAJO/x"
        set +a
        shift
        xdotool "$@"
        ;;
    *)
        sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
        ;;
esac
