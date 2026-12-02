// Dibujo del reloj. Solo depende de Cairo y Pango (no de GNOME Shell),
// para poder previsualizarlo con gjs sin instalar la extensión.

import Cairo from 'gi://cairo';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';

// Colores por defecto medidos sobre la imagen de referencia (512x512).
export const DEFAULT_COLORS = {
    hours: '#cdcdcd',
    minutes: '#cd6b06',
    date: '#ffffff',
};

// Familia y estilo de los números (una descripción de fuente de Pango, sin tamaño).
export const DEFAULT_FONT = 'Lato Regular';

// Tamaño de los números al 100 %: con la fuente por defecto da dígitos de
// 172 px de alto, como en la referencia.
export const BASE_FONT_SIZE = 234;

// Las 9 posiciones posibles, en orden de lectura (arriba, centro, abajo).
// Cada una indica la fracción de ancho y de alto libre a la que se coloca la esquina.
export const ANCHORS = [
    [0, 0], [0.5, 0], [1, 0],
    [0, 0.5], [0.5, 0.5], [1, 0.5],
    [0, 1], [0.5, 1], [1, 1],
];

// Todas las medidas están en alturas de dígito, para que valgan con cualquier fuente.
// Distancia de la línea de minutos y de la fecha respecto a la de horas.
const MINUTE_BASELINE = 0.814;
const DATE_BASELINE = 1.174;
// Alto de la caja del widget.
const BOX_DIGITS = 2.32;
// Holgura de la caja alrededor del ancho de dos dígitos.
const BOX_SLACK = 1.17;
// Espacio que necesita el am/pm del formato de 12 h.
const MERIDIEM_ROOM = 0.34;
// Tamaños de la fecha y del am/pm.
const DATE_SIZE = 0.197;
const MERIDIEM_SIZE = 0.163;
// Separación entre los minutos y el am/pm.
const MERIDIEM_GAP = 0.109;

const WEEKDAYS = {
    en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    es: ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'],
};

const MONTHS = {
    en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
};

let _scratch = null;

// Superficie de 1 píxel para medir textos sin pintarlos en ninguna parte.
function scratchContext() {
    if (!_scratch)
        _scratch = new Cairo.Context(new Cairo.ImageSurface(Cairo.Format.ARGB32, 1, 1));
    return _scratch;
}

export function resolveDateLocale(setting) {
    if (setting === 'es' || setting === 'en')
        return setting;

    return GLib.get_language_names()[0]?.startsWith('es') ? 'es' : 'en';
}

// `clockFormat` es '24h' o '12h'. En 12 h se devuelve además 'am' o 'pm'.
export function formatTime(date, clockFormat) {
    const minutes = String(date.getMinutes()).padStart(2, '0');

    if (clockFormat === '12h') {
        const hours = date.getHours() % 12 || 12;
        return {hours: String(hours), minutes, meridiem: date.getHours() < 12 ? 'am' : 'pm'};
    }

    return {hours: String(date.getHours()).padStart(2, '0'), minutes, meridiem: ''};
}

export function formatDate(date, locale) {
    const weekday = WEEKDAYS[locale][date.getDay()];
    const month = MONTHS[locale][date.getMonth()];
    return `${weekday}, ${String(date.getDate()).padStart(2, '0')} ${month}`;
}

// Descripción de la fuente de los números al tamaño pedido.
function digitsDescription(font, fontSize) {
    const description = Pango.FontDescription.from_string(font);
    description.set_absolute_size(fontSize * Pango.SCALE);
    return description;
}

function makeLayout(cr, text, description) {
    const layout = PangoCairo.create_layout(cr);
    layout.set_font_description(description);
    layout.set_text(text, -1);
    return layout;
}

function ascentOf(layout) {
    return layout.get_baseline() / Pango.SCALE;
}

// Alto de un dígito y ancho máximo que ocupan dos, con la fuente dada.
export function measureDigits(font, fontSize) {
    const cr = scratchContext();
    const description = digitsDescription(font, fontSize);
    const pairWidth = ['00', '44', '88']
        .map(text => makeLayout(cr, text, description).get_pixel_extents()[0].width)
        .reduce((widest, width) => Math.max(widest, width));
    const digitHeight = makeLayout(cr, '0', description).get_pixel_extents()[0].height;
    return {digitHeight, pairWidth};
}

// Tamaño de la caja del widget. Se adapta a la fuente, porque unas tienen
// los dígitos más altos o más anchos que otras.
export function clockBox(font, fontSize, clockFormat) {
    const {digitHeight, pairWidth} = measureDigits(font, fontSize);
    const meridiemRoom = clockFormat === '12h' ? digitHeight * MERIDIEM_ROOM : 0;
    return {
        width: Math.round(pairWidth * BOX_SLACK + meridiemRoom),
        height: Math.round(digitHeight * BOX_DIGITS),
    };
}

const clamp = value => Math.min(1, Math.max(0, value));

// Convierte un color (#rgb, #rgba, #rrggbb, #rrggbbaa, rgb(...) o rgba(...))
// en [r, g, b, a] con valores de 0 a 1. Si no se entiende, usa `fallback`.
export function parseColor(text, fallback = DEFAULT_COLORS.date) {
    const parsed = tryParseColor(text);
    if (parsed)
        return parsed;
    return tryParseColor(fallback) ?? [1, 1, 1, 1];
}

function tryParseColor(text) {
    if (typeof text !== 'string')
        return null;

    const trimmed = text.trim();
    if (trimmed.startsWith('#')) {
        const hex = trimmed.slice(1);
        if (/^[0-9a-fA-F]{3,4}$/.test(hex)) {
            const [r, g, b, a = 15] = [...hex].map(digit => parseInt(digit, 16));
            return [r / 15, g / 15, b / 15, a / 15];
        }
        if (/^[0-9a-fA-F]{6}$/.test(hex) || /^[0-9a-fA-F]{8}$/.test(hex)) {
            const [r, g, b, a = 255] = hex.match(/../g).map(pair => parseInt(pair, 16));
            return [r / 255, g / 255, b / 255, a / 255];
        }
        return null;
    }

    const rgb = trimmed.match(/^rgba?\(\s*([^,]+),\s*([^,]+),\s*([^,)]+)(?:,\s*([^)]+))?\s*\)$/i);
    if (!rgb)
        return null;

    const parseChannel = (token, max) => {
        const value = token.trim();
        if (value.endsWith('%')) {
            const percent = Number(value.slice(0, -1));
            return Number.isFinite(percent) ? clamp(percent / 100) : null;
        }
        const number = Number(value);
        return Number.isFinite(number) ? clamp(number / max) : null;
    };

    const r = parseChannel(rgb[1], 255);
    const g = parseChannel(rgb[2], 255);
    const b = parseChannel(rgb[3], 255);
    const a = rgb[4] === undefined ? 1 : parseChannel(rgb[4], 1);
    if (r === null || g === null || b === null || a === null)
        return null;

    return [r, g, b, a];
}

// Dibuja una línea dejando el borde izquierdo de sus letras en `left`
// y su línea base en `baseline`.
// Se rellena el contorno de las letras en lugar de pintar el texto tal cual: así el
// antialias es gris y no subpíxel, que dejaría bordes de colores sobre el papel tapiz.
function paint(cr, layout, left, baseline, color) {
    const [ink] = layout.get_pixel_extents();
    cr.setSourceRGBA(color[0], color[1], color[2], color[3] ?? 1);
    cr.newPath();
    cr.moveTo(Math.round(left - ink.x), Math.round(baseline - ascentOf(layout)));
    cr.setAntialias(Cairo.Antialias.GRAY);
    PangoCairo.layout_path(cr, layout);
    cr.fill();
}

// Pinta el reloj ocupando toda la superficie de `cr`, transparente por fuera.
export function drawClock(
    cr, width, height, fontSize, font, {hours, minutes, meridiem, date}, colors = DEFAULT_COLORS
) {
    cr.setOperator(Cairo.Operator.SOURCE);
    cr.setSourceRGBA(0, 0, 0, 0);
    cr.paint();
    cr.setOperator(Cairo.Operator.OVER);

    const hoursColor = parseColor(colors?.hours, DEFAULT_COLORS.hours);
    const minutesColor = parseColor(colors?.minutes, DEFAULT_COLORS.minutes);
    const dateColor = parseColor(colors?.date, DEFAULT_COLORS.date);

    // Los textos pequeños (fecha y am/pm) usan la misma familia con grosor normal,
    // para que se lean bien aunque los números sean de trazo fino.
    const digits = digitsDescription(font, fontSize);
    const text = digits.copy();
    text.set_weight(Pango.Weight.NORMAL);
    text.set_style(Pango.Style.NORMAL);

    // Altura de un dígito "redondo": sirve de unidad para toda la composición.
    const digitHeight = makeLayout(cr, '0', digits).get_pixel_extents()[0].height;
    const hourLayout = makeLayout(cr, hours, digits);
    const minuteLayout = makeLayout(cr, minutes, digits);
    const dateLayout = date
        ? makeLayout(cr, date, sized(text, digitHeight * DATE_SIZE))
        : null;
    const meridiemLayout = meridiem
        ? makeLayout(cr, meridiem, sized(text, digitHeight * MERIDIEM_SIZE))
        : null;

    const hourBaseline = digitHeight;
    const minuteBaseline = digitHeight * (1 + MINUTE_BASELINE);
    const dateBaseline = digitHeight * (1 + DATE_BASELINE);

    // Se centra verticalmente la parte dibujada dentro de la caja.
    const bottom = dateLayout
        ? dateBaseline + dateLayout.get_pixel_extents()[1].height - ascentOf(dateLayout)
        : minuteBaseline + digitHeight * 0.02;
    const top = Math.max(0, (height - bottom) / 2);

    // Cada línea se centra por lo dibujado (no por su celda), como en la referencia.
    // El salto al cambiar de minuto es mínimo porque los dígitos son tabulares.
    const [hourInk] = hourLayout.get_pixel_extents();
    paint(cr, hourLayout, (width - hourInk.width) / 2, top + hourBaseline, hoursColor);

    // En 12 h, el am/pm acompaña a los minutos como parte del mismo bloque.
    const [minuteInk] = minuteLayout.get_pixel_extents();
    const [meridiemInk] = meridiemLayout
        ? meridiemLayout.get_pixel_extents()
        : [{x: 0, width: 0}];
    const gap = meridiemLayout ? digitHeight * MERIDIEM_GAP : 0;
    const blockWidth = minuteInk.width + gap + meridiemInk.width;
    const blockLeft = (width - blockWidth) / 2;
    paint(cr, minuteLayout, blockLeft, top + minuteBaseline, minutesColor);

    if (meridiemLayout)
        paint(cr, meridiemLayout, blockLeft + minuteInk.width + gap, top + minuteBaseline, minutesColor);

    if (dateLayout) {
        const [dateInk] = dateLayout.get_pixel_extents();
        paint(cr, dateLayout, (width - dateInk.width) / 2, top + dateBaseline, dateColor);
    }
}

// Copia de una descripción de fuente con otro tamaño.
function sized(description, size) {
    const copy = description.copy();
    copy.set_absolute_size(size * Pango.SCALE);
    return copy;
}
