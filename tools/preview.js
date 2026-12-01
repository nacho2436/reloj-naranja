// Previsualización del reloj sin instalar la extensión:
//   gjs -m tools/preview.js salida.png [escala en %] ["AAAA-MM-DDTHH:MM"] [24h|12h] [es|en] ["Fuente Estilo"] [fuente.ttf]
// El último parámetro añade al vuelo un archivo de fuente que no esté instalado.
import Cairo from 'gi://cairo';
import PangoCairo from 'gi://PangoCairo';

import {
    BASE_FONT_SIZE,
    DEFAULT_FONT,
    clockBox,
    drawClock,
    formatDate,
    formatTime,
} from '../renderer.js';

const [output, scaleArg, timeArg, clockFormat = '24h', locale = 'en', font = DEFAULT_FONT, fontFile] = ARGV;
const scale = Number(scaleArg) || 100;
const date = timeArg ? new Date(timeArg) : new Date();

if (fontFile)
    PangoCairo.FontMap.get_default().add_font_file(fontFile);

const fontSize = BASE_FONT_SIZE * scale / 100;
const {width, height} = clockBox(font, fontSize, clockFormat);

const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, width, height);
const cr = new Cairo.Context(surface);
drawClock(cr, width, height, fontSize, font, {
    ...formatTime(date, clockFormat),
    date: formatDate(date, locale),
});
surface.writeToPNG(output);
