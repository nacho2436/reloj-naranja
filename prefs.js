import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

// En el mismo orden que ANCHORS en renderer.js.
const ANCHOR_LABELS = [
    'Arriba a la izquierda', 'Arriba, centrado', 'Arriba a la derecha',
    'Centro a la izquierda', 'Centro de la pantalla', 'Centro a la derecha',
    'Abajo a la izquierda', 'Abajo, centrado', 'Abajo a la derecha',
];

const BIND = Gio.SettingsBindFlags.DEFAULT;

// Desplegable para una clave numérica: el valor guardado es el índice de la opción.
function combo(settings, key, title, labels) {
    const row = new Adw.ComboRow({title, model: Gtk.StringList.new(labels)});
    settings.bind(key, row, 'selected', BIND);
    return row;
}

// Desplegable para una clave de texto con una lista cerrada de valores.
// `labels` va en el mismo orden que `values`.
function choice(settings, key, title, values, labels = values) {
    const row = new Adw.ComboRow({title, model: Gtk.StringList.new(labels)});

    row.connect('notify::selected', () => settings.set_string(key, values[row.selected]));
    settings.connect(`changed::${key}`, () => {
        row.selected = Math.max(0, values.indexOf(settings.get_string(key)));
    });
    row.selected = Math.max(0, values.indexOf(settings.get_string(key)));

    return row;
}

function spin(settings, key, title, maximum, step) {
    const adjustment = new Gtk.Adjustment({
        lower: 0,
        upper: maximum,
        step_increment: step,
        page_increment: step * 10,
    });
    const row = new Adw.SpinRow({title, adjustment, digits: 0});
    settings.bind(key, row, 'value', BIND);
    return row;
}

function slider(settings, key, title, minimum, maximum) {
    const row = new Adw.ActionRow({title});
    const adjustment = new Gtk.Adjustment({
        lower: minimum,
        upper: maximum,
        step_increment: 5,
        page_increment: 25,
    });
    const scale = new Gtk.Scale({
        adjustment,
        hexpand: true,
        valign: Gtk.Align.CENTER,
        width_request: 220,
        draw_value: true,
        value_pos: Gtk.PositionType.RIGHT,
        digits: 0,
    });
    row.add_suffix(scale);
    settings.bind(key, adjustment, 'value', BIND);
    return row;
}

function monitorRow(settings, key) {
    // La primera opción es "pantalla principal", que en el esquema vale -1.
    const row = new Adw.ComboRow({title: 'Pantalla', model: Gtk.StringList.new(monitorLabels())});

    row.connect('notify::selected', () => settings.set_int(key, row.selected - 1));
    settings.connect(`changed::${key}`, () => {
        row.selected = Math.max(0, settings.get_int(key) + 1);
    });
    row.selected = Math.max(0, settings.get_int(key) + 1);

    return row;
}

// Nombres de las pantallas, en el mismo orden en que las numera la extensión.
// Se le pregunta al compositor porque GDK puede listarlas en otro orden.
function monitorLabels() {
    const labels = ['Pantalla principal'];

    try {
        const reply = Gio.DBus.session.call_sync(
            'org.gnome.Mutter.DisplayConfig',
            '/org/gnome/Mutter/DisplayConfig',
            'org.gnome.Mutter.DisplayConfig',
            'GetCurrentState',
            null,
            // Versión, pantallas físicas, monitores lógicos y propiedades.
            new GLib.VariantType(
                '(ua((ssss)a(siiddada{sv})a{sv})a(iiduba(ssss)a{sv})a{sv})'),
            Gio.DBusCallFlags.NONE,
            3000,
            null);

        // Cada monitor lógico es [x, y, escala, giro, es_principal, conectores, propiedades].
        for (const logicalMonitor of reply.recursiveUnpack()[2]) {
            const connectors = logicalMonitor[5];
            const name = logicalMonitor[6]['display-name'] ?? connectors[0][0];
            labels.push(`Pantalla ${labels.length}: ${name} (${connectors[0][0]})`);
        }
    } catch (e) {
        logError(e);
    }

    return labels;
}

export default class RelojNaranjaPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const position = new Adw.PreferencesGroup({title: 'Posición'});
        position.add(combo(settings, 'anchor', 'Lugar en la pantalla', ANCHOR_LABELS));
        position.add(monitorRow(settings, 'monitor'));
        position.add(spin(settings, 'margin', 'Separación de los bordes', 600, 10));

        const appearance = new Adw.PreferencesGroup({title: 'Apariencia'});
        appearance.add(slider(settings, 'scale', 'Tamaño', 25, 200));

        const clock = new Adw.PreferencesGroup({title: 'Hora y fecha'});
        clock.add(choice(settings, 'clock-format', 'Formato de hora',
            ['24h', '12h'], ['24 horas', '12 horas']));
        clock.add(choice(settings, 'date-locale', 'Idioma de la fecha',
            ['auto', 'es', 'en'], ['El del sistema', 'Español', 'Inglés']));
        const showDate = new Adw.SwitchRow({title: 'Mostrar la fecha'});
        settings.bind('show-date', showDate, 'active', BIND);
        clock.add(showDate);

        const page = new Adw.PreferencesPage();
        page.add(position);
        page.add(appearance);
        page.add(clock);
        window.add(page);
    }
}
