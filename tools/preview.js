// Previsualización del reloj sin instalar la extensión:
//   gjs -m tools/preview.js salida.png [escala %] ["AAAA-MM-DDTHH:MM"] [24h|12h] [es|en] ["Fuente Estilo"] [fuente.ttf] [horas,minutos,fecha]
// El 7.º parámetro añade al vuelo una fuente sin instalar; el 8.º fija los tres colores.
import Cairo from 'gi://cairo';
import PangoCairo from 'gi://PangoCairo';

import {
    BASE_FONT_SIZE,
    DEFAULT_COLORS,
    DEFAULT_FONT,
    clockBox,
    drawClock,
    formatDate,
    formatTime,
} from '../renderer.js';

const [output, scaleArg, timeArg, clockFormat = '24h', locale = 'en', font = DEFAULT_FONT, fontFile, colorsArg] = ARGV;
const scale = Number(scaleArg) || 100;
const date = timeArg ? new Date(timeArg) : new Date();

if (fontFile)
    PangoCairo.FontMap.get_default().add_font_file(fontFile);

const colors = colorsArg
    ? (([hours, minutes, dateColor]) => ({
        hours: hours || DEFAULT_COLORS.hours,
        minutes: minutes || DEFAULT_COLORS.minutes,
        date: dateColor || DEFAULT_COLORS.date,
    }))(colorsArg.split(','))
    : DEFAULT_COLORS;

const fontSize = BASE_FONT_SIZE * scale / 100;
const {width, height} = clockBox(font, fontSize, clockFormat);

const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, width, height);
const cr = new Cairo.Context(surface);
drawClock(cr, width, height, fontSize, font, {
    ...formatTime(date, clockFormat),
    date: formatDate(date, locale),
}, colors);
surface.writeToPNG(output);
