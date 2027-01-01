import editor from '../../../config/editor.json';
import type { ReportView } from '../../contracts';
import { t } from '../../i18n';
import { causeText, hoursText } from '../draw/text';
import type { Fog } from '../fog/harm';

const cfg = editor.report.legend;
export interface Row { text: string; color: string | string[] | null } // two colors: from cool to warm

// What the colors of the fog and of the flow lines mean
export function legendOf(view: ReportView, fog: Fog, flow: boolean): Row[] {
  const lines: Row[] = flow ? [{ text: t('sum.flow'), color: [editor.report.flow.colors[0], editor.report.flow.colors[2]] }] : [];
  if (view === 'draft') return [...(fog.hidden.length ? [{ text: t('sum.fog.hidden'), color: editor.report.tones.draft }] : []), ...lines];
  if (view !== 'worst') return lines;
  return [
    ...(fog.harm.length ? [{ text: t('sum.fog.edge'), color: null }] : []),
    ...fog.harm.map(({ cause, hours }) => {
      const [edge, worst] = hours.map(hoursText), name = causeText(cause);
      return { text: edge === worst ? t('sum.fog.after', { cause: name, time: worst }) : t('sum.fog.mark', { cause: name, edge, worst }), color: editor.report.causes[cause] };
    }),
    ...(fog.whole.length ? [{ text: t('sum.fog.whole', { list: fog.whole.map((w) => t('sum.fog.after', { cause: causeText(w.cause), time: hoursText(w.hours) })).join(', ') }), color: null }] : []),
    ...lines,
  ];
}

// The picture with a strip below it that explains the colours
export async function withLegend(picture: Blob, rows: Row[]): Promise<Blob | null> {
  if (!rows.length) return picture;
  const image = await createImageBitmap(picture), canvas = document.createElement('canvas'), ctx = canvas.getContext('2d') as CanvasRenderingContext2D, px = Math.round(image.width * cfg.font), pad = px * 0.7, chip = px * 1.8, left = pad + chip + px * 0.6, font = `500 ${px}px system-ui, "Segoe UI", sans-serif`;
  ctx.font = font;
  const lines = rows.map((row) => ({ ...row, text: row.text[0].toUpperCase() + row.text.slice(1) })).flatMap((row) => {
    const out: (Row & { first: boolean })[] = [];
    let line = '';
    for (const word of row.text.split(' ')) { const next = line ? `${line} ${word}` : word; if (line && ctx.measureText(next).width > image.width - left - pad) { out.push({ text: line, color: row.color, first: !out.length }); line = word; } else line = next; }
    return [...out, { text: line, color: row.color, first: !out.length }];
  });
  [canvas.width, canvas.height] = [image.width, Math.ceil(image.height + 2 * pad + lines.length * px * 1.45)];
  ctx.fillStyle = cfg.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0);
  Object.assign(ctx, { font, textBaseline: 'middle' });
  lines.forEach(({ text, color, first }, k) => {
    const y = image.height + pad + (k + 0.5) * px * 1.45;
    if (first && color) { const shade = ctx.createLinearGradient(pad, 0, pad + chip, 0); const [from, to] = typeof color === 'string' ? [`${color}55`, color] : color; shade.addColorStop(0, from); shade.addColorStop(1, to); ctx.fillStyle = shade; ctx.beginPath(); ctx.roundRect(pad, y - px * 0.45, chip, px * 0.9, px * 0.2); ctx.fill(); }
    ctx.fillStyle = cfg.fg;
    ctx.fillText(text, color ? left : pad, y);
  });
  image.close();
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
