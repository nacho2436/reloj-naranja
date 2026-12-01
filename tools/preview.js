// Previsualización del reloj sin instalar la extensión:
//   gjs -m tools/preview.js salida.png [escala en %] ["AAAA-MM-DDTHH:MM"] [24h|12h] [es|en]
import Cairo from 'gi://cairo';
import GLib from 'gi://GLib';

import {
    BASE_FONT_SIZE,
    boxHeight,
    boxWidth,
    drawClock,
    formatDate,
    formatTime,
} from '../renderer.js';

const [output, scaleArg, timeArg, clockFormat = '24h', locale = 'en'] = ARGV;
const scale = Number(scaleArg) || 100;
const date = timeArg ? new Date(timeArg) : new Date();

const fontSize = BASE_FONT_SIZE * scale / 100;
const width = boxWidth(fontSize, clockFormat);
const height = boxHeight(fontSize);

const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, width, height);
const cr = new Cairo.Context(surface);
drawClock(cr, width, height, fontSize, {
    ...formatTime(date, clockFormat),
    date: formatDate(date, locale),
});
surface.writeToPNG(output);
