import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
// Importar PangoFc hace que las fontmap de Pango tengan cache_clear().
import PangoFc from 'gi://PangoFc';
import Pango from 'gi://Pango';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

// En el mismo orden que ANCHORS en renderer.js.
const ANCHOR_LABELS = [
    'Arriba a la izquierda', 'Arriba, centrado', 'Arriba a la derecha',
    'Centro a la izquierda', 'Centro de la pantalla', 'Centro a la derecha',
    'Abajo a la izquierda', 'Abajo, centrado', 'Abajo a la derecha',
];

const BIND = Gio.SettingsBindFlags.DEFAULT;
const FONT_SUFFIXES = ['ttf', 'otf', 'ttc', 'otc'];
const COLOR_KEYS = ['hours-color', 'minutes-color', 'date-color'];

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
    scale.set_format_value_func((_, value) => `${Math.round(value)} %`);
    row.add_suffix(scale);
    settings.bind(key, adjustment, 'value', BIND);
    return row;
}

// Selector con todas las fuentes instaladas. De lo que se elija ahí solo se guarda
// familia y estilo: el tamaño del reloj se ajusta con su propio control.
function fontRow(settings, key) {
    const row = new Adw.ActionRow({
        title: 'Estilo de letra',
        subtitle: 'De los números. El tamaño se ajusta con «Tamaño»',
    });
    const button = new Gtk.FontDialogButton({
        dialog: fontDialog(),
        level: Gtk.FontLevel.FONT,
        use_font: true,
        use_size: false,
        valign: Gtk.Align.CENTER,
    });
    row.add_suffix(button);
    hideSizeLabel(button);

    // El ajuste guarda la fuente sin tamaño.
    const show = () => {
        button.font_desc = Pango.FontDescription.from_string(settings.get_string(key));
    };
    button.connect('notify::font-desc', () => settings.set_string(key, withoutSize(button.font_desc)));
    settings.connect(`changed::${key}`, show);
    show();

    return {row, button};
}

// El selector muestra junto al nombre una etiqueta con el tamaño, que aquí no se
// usa (el del reloj se ajusta con «Tamaño»). Se oculta.
function hideSizeLabel(button) {
    for (const widget of descendants(button)) {
        if (widget instanceof Gtk.Label && widget.label.trim() !== '' && !Number.isNaN(Number(widget.label)))
            widget.visible = false;
    }
}

function* descendants(widget) {
    for (const child of widget) {
        yield child;
        yield* descendants(child);
    }
}

// Descripción de una fuente quitándole el tamaño.
function withoutSize(description) {
    const copy = description.copy();
    copy.unset_fields(Pango.FontMask.SIZE);
    return copy.to_string();
}

// Un diálogo nuevo vuelve a leer la lista de fuentes.
function fontDialog() {
    return new Gtk.FontDialog({title: 'Estilo de letra del reloj'});
}

// Carpeta personal de fuentes del usuario.
function userFontsDirectory() {
    return Gio.File.new_for_path(`${GLib.get_user_data_dir()}/fonts`);
}

function addFontsRow(window, fontButton) {
    const row = new Adw.ActionRow({
        title: 'Añadir fuentes',
        subtitle: 'Archivos .ttf u .otf. Se guardan en tu carpeta de fuentes',
    });
    const button = new Gtk.Button({label: 'Elegir archivos…', valign: Gtk.Align.CENTER});
    button.connect('clicked', () => addFonts(window, fontButton));
    row.add_suffix(button);
    row.set_activatable_widget(button);
    return row;
}

// Deja elegir archivos de fuentes y los instala en la carpeta del usuario.
async function addFonts(window, fontButton) {
    const files = await chooseFontFiles(window);
    if (files === null)
        return;

    const notify = title => window.add_toast(new Adw.Toast({title}));

    let installed;
    try {
        installed = await installFonts(files);
    } catch (e) {
        logError(e);
        notify(`No se pudieron añadir las fuentes: ${e.message}`);
        return;
    }

    // Se dan a conocer a esta ventana, que ya estaba abierta cuando se instalaron.
    // La caché se limpia antes de cargar: hecha después, haría perder las cargadas.
    const fontmap = window.get_pango_context().get_font_map();
    fontmap.cache_clear();

    const unreadable = [];
    for (const file of installed) {
        try {
            fontmap.add_font_file(file.get_path());
        } catch (e) {
            logError(e);
            unreadable.push(file);
        }
    }

    // Lo que no resulta ser una fuente válida no se deja instalado.
    for (const file of unreadable) {
        try {
            file.delete(null);
        } catch (e) {
            logError(e);
        }
    }

    // Un diálogo nuevo vuelve a leer la lista de fuentes.
    fontButton.dialog = fontDialog();

    const count = installed.length - unreadable.length;
    if (count > 0)
        notify(count === 1 ? 'Fuente añadida' : `${count} fuentes añadidas`);
    if (unreadable.length > 0)
        notify(`No se pudo leer como fuente: ${unreadable.map(file => file.get_basename()).join(', ')}`);
}

// Resuelve con los archivos elegidos, o con null si se cancela.
// Se usa el selector de archivos de GTK y no el «nativo»: el nativo depende de un
// servicio del sistema y, si falla, no abre nada y no avisa.
function chooseFontFiles(window) {
    const dialog = new Gtk.FileChooserDialog({
        title: 'Añadir fuentes',
        transient_for: window,
        modal: true,
        action: Gtk.FileChooserAction.OPEN,
    });
    dialog.add_button('Cancelar', Gtk.ResponseType.CANCEL);
    dialog.add_button('Añadir', Gtk.ResponseType.ACCEPT)?.add_css_class('suggested-action');
    dialog.set_default_response(Gtk.ResponseType.ACCEPT);
    dialog.set_select_multiple(true);

    const filter = new Gtk.FileFilter();
    filter.set_name('Fuentes');
    for (const suffix of FONT_SUFFIXES)
        filter.add_suffix(suffix);
    dialog.set_filter(filter);

    return new Promise(resolve => {
        dialog.connect('response', (_, response) => {
            const files = response === Gtk.ResponseType.ACCEPT
                ? [...dialog.get_files()]
                : null;
            dialog.destroy();
            resolve(files);
        });
        dialog.show();
    });
}

// Copia las fuentes a la carpeta del usuario y refresca la caché de fontconfig,
// para que el resto de programas las vean al arrancar.
async function installFonts(files) {
    const directory = userFontsDirectory();
    try {
        directory.make_directory_with_parents(null);
    } catch (e) {
        if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
            throw e;
    }

    const installed = [];
    for (const file of files) {
        const target = directory.get_child(file.get_basename());
        file.copy(target, Gio.FileCopyFlags.OVERWRITE, null, null);
        installed.push(target);
    }

    await refreshFontCache(directory);

    return installed;
}

// Refresca la caché de fontconfig sin bloquear la ventana.
function refreshFontCache(directory) {
    return new Promise(resolve => {
        const process = Gio.Subprocess.new(['fc-cache', '-f', directory.get_path()], Gio.SubprocessFlags.NONE);
        process.wait_check_async(null, (_, result) => {
            try {
                process.wait_check_finish(result);
            } catch (e) {
                logError(e);    // no es imprescindible: sin caché, fontconfig las lee igualmente
            }
            resolve();
        });
    });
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

function parseRgba(text) {
    const rgba = new Gdk.RGBA();
    return rgba.parse(text) ? rgba : null;
}

// Formatea un Gdk.RGBA como #rrggbb (o #rrggbbaa si tiene transparencia).
function rgbaToHex(rgba) {
    const channel = value => Math.round(Math.min(1, Math.max(0, value)) * 255)
        .toString(16).padStart(2, '0');
    const rgb = `#${channel(rgba.red)}${channel(rgba.green)}${channel(rgba.blue)}`;
    const alpha = Math.round(Math.min(1, Math.max(0, rgba.alpha)) * 255);
    return alpha < 255 ? `${rgb}${alpha.toString(16).padStart(2, '0')}` : rgb;
}

function colorRow(settings, key, title, subtitle = null) {
    const row = new Adw.ActionRow({title});
    if (subtitle)
        row.subtitle = subtitle;

    const dialog = new Gtk.ColorDialog({
        title: `Color: ${title.toLowerCase()}`,
        with_alpha: true,
    });
    const button = new Gtk.ColorDialogButton({
        dialog,
        valign: Gtk.Align.CENTER,
    });
    row.add_suffix(button);
    row.set_activatable_widget(button);

    const show = () => {
        const fallback = settings.get_default_value(key).unpack();
        const rgba = parseRgba(settings.get_string(key)) ?? parseRgba(fallback);
        if (rgba && (!button.rgba || !button.rgba.equal(rgba)))
            button.rgba = rgba;
    };
    button.connect('notify::rgba', () => {
        if (!button.rgba)
            return;
        const hex = rgbaToHex(button.rgba);
        if (hex !== settings.get_string(key))
            settings.set_string(key, hex);
    });
    settings.connect(`changed::${key}`, show);
    show();

    return row;
}

function colorsGroup(settings) {
    const group = new Adw.PreferencesGroup({title: 'Colores'});
    group.add(colorRow(settings, 'hours-color', 'Horas'));
    group.add(colorRow(settings, 'minutes-color', 'Minutos', 'También del indicador am/pm'));
    group.add(colorRow(settings, 'date-color', 'Fecha'));

    const reset = new Gtk.Button({
        label: 'Restablecer',
        tooltip_text: 'Volver a los colores originales',
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
    });
    const updateReset = () => {
        reset.sensitive = COLOR_KEYS.some(key => {
            const current = parseRgba(settings.get_string(key));
            const fallback = parseRgba(settings.get_default_value(key).unpack());
            return !current || !fallback || !current.equal(fallback);
        });
    };
    reset.connect('clicked', () => {
        for (const key of COLOR_KEYS)
            settings.reset(key);
    });
    for (const key of COLOR_KEYS)
        settings.connect(`changed::${key}`, updateReset);
    updateReset();

    group.set_header_suffix(reset);
    return group;
}

export default class RelojNaranjaPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const position = new Adw.PreferencesGroup({title: 'Posición'});
        position.add(combo(settings, 'anchor', 'Lugar en la pantalla', ANCHOR_LABELS));
        position.add(monitorRow(settings, 'monitor'));
        position.add(spin(settings, 'margin', 'Separación de los bordes', 600, 10));

        const appearance = new Adw.PreferencesGroup({title: 'Apariencia'});
        const {row: font, button: fontButton} = fontRow(settings, 'font');
        appearance.add(font);
        appearance.add(slider(settings, 'scale', 'Tamaño', 25, 200));

        const colors = colorsGroup(settings);

        const clock = new Adw.PreferencesGroup({title: 'Hora y fecha'});
        clock.add(choice(settings, 'clock-format', 'Formato de hora',
            ['24h', '12h'], ['24 horas', '12 horas']));
        clock.add(choice(settings, 'date-locale', 'Idioma de la fecha',
            ['auto', 'es', 'en'], ['El del sistema', 'Español', 'Inglés']));
        const showDate = new Adw.SwitchRow({title: 'Mostrar la fecha'});
        settings.bind('show-date', showDate, 'active', BIND);
        clock.add(showDate);

        const fonts = new Adw.PreferencesGroup({title: 'Fuentes'});
        fonts.add(addFontsRow(window, fontButton));

        const page = new Adw.PreferencesPage();
        page.add(position);
        page.add(appearance);
        page.add(colors);
        page.add(clock);
        page.add(fonts);
        window.add(page);
    }
}
