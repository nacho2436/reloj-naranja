// Dibujo del reloj. Solo depende de Cairo y Pango (no de GNOME Shell),
// para poder previsualizarlo con gjs sin instalar la extensión.

import Cairo from 'gi://cairo';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';

// Colores y proporciones medidos sobre la imagen de referencia (512x512).
export const COLORS = {
    hours: [0xcd / 255, 0xcd / 255, 0xcd / 255],
    minutes: [0xcd / 255, 0x6b / 255, 0x06 / 255],
    date: [1, 1, 1],
};

export const FONT = 'Lato';

// Tamaño de los números al 100 %: da dígitos de 172 px de alto, como en la referencia.
export const BASE_FONT_SIZE = 234;
// Tamaño de la caja del widget como fracción del tamaño de los números.
export const BOX_WIDTH = 1.3;
export const BOX_HEIGHT = 1.7;
// Anchura extra que necesita el am/pm del formato de 12 h.
const MERIDIEM_ROOM = 0.25;

// Las 9 posiciones posibles, en orden de lectura (arriba, centro, abajo).
// Cada una indica la fracción de ancho y de alto libre a la que se coloca la esquina.
export const ANCHORS = [
    [0, 0], [0.5, 0], [1, 0],
    [0, 0.5], [0.5, 0.5], [1, 0.5],
    [0, 1], [0.5, 1], [1, 1],
];

// Distancia de la línea de minutos y de la fecha respecto a la de horas,
// medida en alturas de dígito.
const MINUTE_BASELINE = 0.814;
const DATE_BASELINE = 1.174;
// Tamaños relativos al de los números.
const DATE_SIZE = 0.145;
const MERIDIEM_SIZE = 0.12;
const MERIDIEM_GAP = 0.08;

const WEEKDAYS = {
    en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    es: ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'],
};

const MONTHS = {
    en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
};

function makeLayout(cr, text, fontSize) {
    const layout = PangoCairo.create_layout(cr);
    layout.set_font_description(Pango.FontDescription.from_string(`${FONT} ${fontSize}px`));
    layout.set_text(text, -1);
    return layout;
}

function ascentOf(layout) {
    return layout.get_baseline() / Pango.SCALE;
}

// Dibuja una línea dejando el borde izquierdo de sus letras en `left`
// y su línea base en `baseline`.
// Se rellena el contorno de las letras en lugar de pintar el texto tal cual: así el
// antialias es gris y no subpíxel, que dejaría bordes de colores sobre el papel tapiz.
function paint(cr, layout, left, baseline, color) {
    const [, logical] = layout.get_pixel_extents();
    cr.setSourceRGB(...color);
    cr.newPath();
    cr.moveTo(Math.round(left - logical.x), Math.round(baseline - ascentOf(layout)));
    cr.setAntialias(Cairo.Antialias.GRAY);
    PangoCairo.layout_path(cr, layout);
    cr.fill();
}

// Idioma de la fecha: 'es' o 'en'. Con 'auto' se usa el del sistema.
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

export function boxWidth(fontSize, clockFormat) {
    const meridiemRoom = clockFormat === '12h' ? MERIDIEM_ROOM : 0;
    return Math.round(fontSize * (BOX_WIDTH + meridiemRoom));
}

export function boxHeight(fontSize) {
    return Math.round(fontSize * BOX_HEIGHT);
}

// Pinta el reloj ocupando toda la superficie de `cr`, transparente por fuera.
export function drawClock(cr, width, height, fontSize, {hours, minutes, meridiem, date}) {
    cr.setOperator(Cairo.Operator.SOURCE);
    cr.setSourceRGBA(0, 0, 0, 0);
    cr.paint();
    cr.setOperator(Cairo.Operator.OVER);

    // Altura de un dígito "redondo": sirve de unidad para toda la composición.
    const digitHeight = makeLayout(cr, '0', fontSize).get_pixel_extents()[0].height;
    const hourLayout = makeLayout(cr, hours, fontSize);
    const minuteLayout = makeLayout(cr, minutes, fontSize);
    const dateLayout = date ? makeLayout(cr, date, fontSize * DATE_SIZE) : null;
    const meridiemLayout = meridiem ? makeLayout(cr, meridiem, fontSize * MERIDIEM_SIZE) : null;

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
    paint(cr, hourLayout, (width - hourInk.width) / 2 - hourInk.x, top + hourBaseline, COLORS.hours);

    // En 12 h, el am/pm acompaña a los minutos como parte del mismo bloque.
    const [minuteInk] = minuteLayout.get_pixel_extents();
    const [meridiemInk] = meridiemLayout
        ? meridiemLayout.get_pixel_extents()
        : [{x: 0, width: 0}];
    const gap = meridiemLayout ? fontSize * MERIDIEM_GAP : 0;
    const blockWidth = minuteInk.width + gap + meridiemInk.width;
    const blockLeft = (width - blockWidth) / 2 - minuteInk.x;
    paint(cr, minuteLayout, blockLeft, top + minuteBaseline, COLORS.minutes);

    if (meridiemLayout) {
        paint(cr, meridiemLayout,
            blockLeft + minuteInk.x + minuteInk.width + gap - meridiemInk.x,
            top + minuteBaseline, COLORS.minutes);
    }

    if (dateLayout) {
        const [dateInk] = dateLayout.get_pixel_extents();
        paint(cr, dateLayout, (width - dateInk.width) / 2 - dateInk.x, top + dateBaseline, COLORS.date);
    }
}
