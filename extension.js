import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import PangoCairo from 'gi://PangoCairo';
// Importar PangoFc hace que las fontmap de Pango tengan cache_clear().
import PangoFc from 'gi://PangoFc';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    ANCHORS,
    BASE_FONT_SIZE,
    DEFAULT_FONT,
    clockBox,
    drawClock,
    formatDate,
    formatTime,
    resolveDateLocale,
} from './renderer.js';

// Archivos que se consideran fuentes en la carpeta personal.
const FONT_SUFFIXES = ['ttf', 'otf', 'ttc', 'otc'];

function userFontsDirectory() {
    return Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_data_dir(), 'fonts']));
}

function* fontFiles(directory) {
    let enumerator;
    try {
        enumerator = directory.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    } catch (e) {
        logError(e);
        return;
    }

    let info;
    while ((info = enumerator.next_file(null))) {
        const name = info.get_name().toLowerCase();
        if (FONT_SUFFIXES.some(suffix => name.endsWith(`.${suffix}`)))
            yield enumerator.get_child(info);
    }
}

function modifiedTime(file) {
    try {
        return file.query_info('time::modified', Gio.FileQueryInfoFlags.NONE, null)
            .get_attribute_as_string('time::modified');
    } catch (e) {
        return null;        // desapareció mientras se miraba
    }
}

export default class RelojNaranja extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._lastText = null;
        this._fontsStamp = null;
        this._fonts = null;

        this._area = new St.DrawingArea({
            reactive: false,
            track_hover: false,
            can_focus: false,
        });
        this._area.connect('repaint', area => this._repaint(area));

        // El grupo del fondo queda por encima del papel tapiz y por debajo de las ventanas.
        Main.layoutManager._backgroundGroup.add_child(this._area);

        this._settings.connectObject('changed', () => this._settingsChanged(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this._relayout(), this);
        global.display.connectObject('workareas-changed', () => this._relayout(), this);

        this._relayout();
        this._loadNewFonts(true);
        this._followWorkspaceSwitches();
        // Se comprueba cada segundo, pero solo se repinta cuando cambia el minuto.
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            this._update();
            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        if (this._timerId)
            GLib.source_remove(this._timerId);
        this._timerId = 0;

        if (this._animation?._prepareWorkspaceSwitch === this._switchStarted)
            this._animation._prepareWorkspaceSwitch = this._originalPrepare;
        this._animation = null;
        this._originalPrepare = null;

        this._settings.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        global.display.disconnectObject(this);

        this._area.destroy();
        this._area = null;
        this._settings = null;
        this._lastText = null;
    }

    // Texto que se ve ahora mismo en el reloj.
    _now() {
        const now = new Date();
        const dateLocale = resolveDateLocale(this._settings.get_string('date-locale'));
        return {
            ...formatTime(now, this._settings.get_string('clock-format')),
            date: this._settings.get_boolean('show-date') ? formatDate(now, dateLocale) : '',
        };
    }

    _update() {
        const text = this._now();
        const key = JSON.stringify(text);

        if (key !== this._lastText) {
            this._lastText = key;
            this._area.queue_repaint();
        }
    }

    _relayout() {
        const layoutManager = Main.layoutManager;
        const monitors = layoutManager.monitors;
        if (monitors.length === 0)
            return;

        const monitorIndex = this._settings.get_int('monitor');
        const hasMonitor = monitorIndex >= 0 && monitorIndex < monitors.length;
        const monitor = hasMonitor
            ? monitors[monitorIndex]
            : monitors[layoutManager.primaryIndex];

        // Se respeta la zona libre de la pantalla (sin panel ni dock).
        const workArea = global.workspace_manager.get_active_workspace()
            .get_work_area_for_monitor(monitor.index);

        const fontSize = BASE_FONT_SIZE * this._settings.get_int('scale') / 100;
        const {width, height} = clockBox(this._font(), fontSize, this._settings.get_string('clock-format'));

        const margin = this._settings.get_int('margin');
        const [xFraction, yFraction] = ANCHORS[this._settings.get_int('anchor')];
        const x = workArea.x + margin + xFraction * (workArea.width - 2 * margin - width);
        const y = workArea.y + margin + yFraction * (workArea.height - 2 * margin - height);

        this._area.set_size(width, height);
        this._area.set_position(Math.round(x), Math.round(y));

        // La geometría ha cambiado: se repinta aunque el texto sea el mismo.
        this._lastText = null;
        this._update();
    }

    // Estilo de letra de los números: familia y estilo, sin tamaño.
    _font() {
        return this._settings.get_string('font') || DEFAULT_FONT;
    }

    _colors() {
        return {
            hours: this._settings.get_string('hours-color'),
            minutes: this._settings.get_string('minutes-color'),
            date: this._settings.get_string('date-color'),
        };
    }

    // Un cambio de ajustes puede ser elegir una fuente recién instalada:
    // se comprueba la carpeta de fuentes antes de recolocar el reloj.
    _settingsChanged() {
        this._loadNewFonts();
        this._relayout();
    }

    // Las fuentes que se instalan con la sesión ya iniciada no las ve GNOME hasta
    // volver a entrar. Aquí se detectan en la carpeta personal de fuentes y se
    // cargan en memoria, para que el reloj pueda usarlas en el momento.
    //
    // Al activarse la extensión (`isStarting`) las que ya hubiera se dan por conocidas;
    // después, cualquier archivo nuevo o cambiado se carga.
    _loadNewFonts(isStarting = false) {
        const stamp = modifiedTime(userFontsDirectory());
        if (stamp === null)      // todavía no existe la carpeta de fuentes
            return;
        if (stamp === this._fontsStamp)
            return;
        this._fontsStamp = stamp;

        const directory = userFontsDirectory();
        const current = new Map();
        const fresh = [];
        for (const file of fontFiles(directory)) {
            const path = file.get_path();
            const modified = modifiedTime(file);
            if (modified === null)
                continue;

            current.set(path, modified);

            const isKnown = isStarting || this._fonts?.get(path) === modified;
            if (!isKnown)
                fresh.push(file);
        }
        this._fonts = current;

        if (fresh.length === 0)
            return;

        // Si Pango ya buscó alguna de estas fuentes y no estaba, se habrá quedado con
        // una sustituta: se limpia su caché antes de cargarlas. Limpiarla después no
        // vale, porque haría perder justo las fuentes cargadas.
        const fontmap = PangoCairo.FontMap.get_default();
        fontmap.cache_clear();
        for (const file of fresh)
            this._loadFont(fontmap, file);
    }

    _loadFont(fontmap, file) {
        try {
            fontmap.add_font_file(file.get_path());
        } catch (e) {
            logError(e);
        }
    }

    // Al cambiar de área de trabajo, GNOME tapa el fondo con copias suyas que deslizan.
    // Se añade una copia del reloj a cada una para que acompañe al papel tapiz.
    // Usa interioridades de GNOME: si cambian, el reloj solo parpadea, sin dar errores.
    _followWorkspaceSwitches() {
        const animation = Main.wm?._workspaceAnimation;
        if (typeof animation?._prepareWorkspaceSwitch !== 'function')
            return;

        this._animation = animation;
        this._originalPrepare = animation._prepareWorkspaceSwitch;
        this._switchStarted = indices => {
            this._originalPrepare.call(animation, indices);
            this._addClonesToSwitch();
        };
        animation._prepareWorkspaceSwitch = this._switchStarted;
    }

    _addClonesToSwitch() {
        const monitorGroups = this._animation._switchData?.monitors;
        if (!monitorGroups)
            return;

        for (const monitorGroup of monitorGroups) {
            const monitor = monitorGroup._monitor;

            // Solo en la pantalla donde está el reloj.
            if (this._area.x + this._area.width <= monitor.x || this._area.x >= monitor.x + monitor.width)
                continue;

            for (const workspaceGroup of monitorGroup._workspaceGroups ?? []) {
                if (!workspaceGroup._background)
                    continue;

                // Dentro del fondo, para que quede por debajo de las ventanas copiadas.
                workspaceGroup._background.add_child(new Clutter.Clone({
                    source: this._area,
                    x: this._area.x - monitor.x,
                    y: this._area.y - monitor.y,
                }));
            }
        }
    }

    _repaint(area) {
        const [width, height] = area.get_surface_size();
        if (width === 0 || height === 0)
            return;

        const fontSize = BASE_FONT_SIZE * this._settings.get_int('scale') / 100;
        const cr = area.get_context();
        try {
            drawClock(cr, width, height, fontSize, this._font(), this._now(), this._colors());
        } finally {
            // El contexto solo es válido durante esta señal: hay que liberarlo aquí.
            cr.$dispose();
        }
    }
}
