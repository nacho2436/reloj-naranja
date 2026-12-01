import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    ANCHORS,
    BASE_FONT_SIZE,
    boxHeight,
    boxWidth,
    drawClock,
    formatDate,
    formatTime,
    resolveDateLocale,
} from './renderer.js';

export default class RelojNaranja extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._lastText = null;

        this._area = new St.DrawingArea({
            reactive: false,
            track_hover: false,
            can_focus: false,
        });
        this._area.connect('repaint', area => this._repaint(area));

        // El grupo del fondo queda por encima del papel tapiz y por debajo de las ventanas.
        Main.layoutManager._backgroundGroup.add_child(this._area);

        this._settings.connectObject('changed', () => this._relayout(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this._relayout(), this);
        global.display.connectObject('workareas-changed', () => this._relayout(), this);

        this._relayout();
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
        const width = boxWidth(fontSize, this._settings.get_string('clock-format'));
        const height = boxHeight(fontSize);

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
            drawClock(cr, width, height, fontSize, this._now());
        } finally {
            // El contexto solo es válido durante esta señal: hay que liberarlo aquí.
            cr.$dispose();
        }
    }
}
