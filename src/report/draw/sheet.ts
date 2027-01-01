import type { Project, ReportView, RoomReport } from '../../contracts';
import editor from '../../../config/editor.json';
import { num, t } from '../../i18n';
import { adviceTexts, afterText, factsText, firstText, footText, hiddenText, hoursText, leakText, listNote, pointsText, poseText, rateColor, rateNote, RATES, rateTip, rateWord, VIEWS, whereText } from './text';

const W = 1680, PAD = 40, PIC = 900, GAP = 30, TEXT = W - 2 * PAD - PIC - GAP, SANS = 'system-ui, "Segoe UI", sans-serif';
interface Line { text: string; px: number; bold?: boolean; color?: string; gap?: number }

export function rowsOf(view: ReportView, r: RoomReport, project: Project): Line[] {
  const muted = '#aab6cc', area = r.areaM2[view] > 0 ? ` · ${t('sum.area', { area: num(r.areaM2[view], 1) })}` : '', rows: Line[] = [{ text: `${t(`sum.${view}`)}${area}`, px: 30, bold: true, color: editor.report.tones[view] }];
  if (view === 'draft') {
    if (!r.hidden.length) rows.push({ text: t('sum.none.draft'), px: 20 });
    r.hidden.forEach((d, k) => rows.push({ text: `${k + 1}. ${hiddenText(d, project)}`, px: 20, gap: 8 }));
    if (r.leaks.length) rows.push({ text: t('sum.leaks'), px: 22, bold: true, gap: 16 });
    r.leaks.forEach((d) => rows.push({ text: leakText(d), px: 20 }));
    return rows;
  }
  const note = listNote(view, r);
  if (note) rows.push({ text: note, px: 19, color: muted });
  const list = view === 'worst' ? [...r.worst, ...r.people] : r.best;
  list.forEach((p, k) => rows.push(
    { text: `${p.person ? '' : `${k + 1}. `}${poseText(p)}: ${whereText(p, project)}`, px: 22, bold: true, gap: 14 },
    { text: `${[t('sum.safe', { time: hoursText(p.safeH) }), firstText(p)].filter(Boolean).join('. ')}.`, px: 20 },
    { text: p.after.map((a) => `${t('sum.after', { h: a.hours })}: ${afterText(a)}`).join('; '), px: 18 },
    { text: factsText(p), px: 17, color: muted },
  ));
  return rows;
}

// One picture to keep or send: three marked views with their lists and the conclusion below
export async function drawSheet(r: RoomReport, project: Project): Promise<Blob | null> {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const pictures = await Promise.all(VIEWS.map(async (v) => createImageBitmap(await (await fetch(r.images[v])).blob())));
  const font = (l: Line) => `${l.bold ? 650 : 400} ${l.px}px ${SANS}`;
  const put = (lines: Line[], x: number, y0: number, width: number, draw: boolean): number => {
    let y = y0;
    for (const l of lines) {
      ctx.font = font(l);
      ctx.fillStyle = l.color ?? '#eef2fa';
      y += l.gap ?? 4;
      let row = '';
      const flush = () => { y += l.px * 1.3; if (draw) ctx.fillText(row, x, y - l.px * 0.3); };
      for (const word of l.text.split(' ')) { const next = row ? `${row} ${word}` : word; if (row && ctx.measureText(next).width > width) { flush(); row = word; } else row = next; }
      flush();
    }
    return y;
  };
  const say: Line[] = [{ text: t('sum.conclusion'), px: 30, bold: true }, ...adviceTexts(r, project).map((text) => ({ text: `• ${text}`, px: 21, gap: 8 })), { text: footText(r), px: 16, color: '#aab6cc', gap: 18 }];
  const blocks = VIEWS.map((v, k) => { const tall = (PIC * pictures[k].height) / pictures[k].width, rows = rowsOf(v, r, project); return { rows, tall, height: Math.max(tall, put(rows, 0, 0, TEXT, false)) }; });
  const head: Line[] = [{ text: t('sum.title'), px: 40, bold: true }], rateTop = put(head, 0, PAD, W, false) + 16, scoreW = 300, colW = (W - 2 * PAD - scoreW - 3 * 24) / 3, tip = rateTip(r.rating);
  const cols = RATES.map((kind): Line[] => [{ text: rateNote(kind, r.rating), px: 18, color: '#aab6cc' }]), tipRow: Line[] = tip ? [{ text: tip, px: 19 }] : [], rateH = Math.max(170, 76 + Math.max(...cols.map((c) => put(c, 0, 0, colW, false)))), top = rateTop + rateH + put(tipRow, 0, 0, W - 2 * PAD, false) + 30, body = blocks.reduce((s, b) => s + b.height + GAP, 0);
  [canvas.width, canvas.height] = [W, Math.ceil(top + body + put(say, 0, 0, W - 2 * PAD, false) + PAD)];
  ctx.fillStyle = '#101a2c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  put(head, PAD, PAD, W, true);
  const { rating } = r, center = PAD + scoreW / 2, say1 = (text: string, px: number, at: number, color: string) => { ctx.font = `650 ${px}px ${SANS}`; ctx.fillStyle = color; ctx.fillText(text, center - ctx.measureText(text).width / 2, at); };
  Object.assign(ctx, { strokeStyle: rateColor(rating.totalPct), lineWidth: 3 });
  ctx.beginPath(); ctx.roundRect(PAD, rateTop, scoreW, rateH, 14); ctx.stroke();
  say1(t('sum.rate.title'), 19, rateTop + 32, '#aab6cc');
  say1(`${pointsText(rating.totalPct)} ${t('sum.rate.of')}`, 54, rateTop + 96, '#eef2fa');
  say1(rateWord(rating.totalPct), 24, rateTop + 138, rateColor(rating.totalPct));
  RATES.forEach((kind, k) => {
    const x = PAD + scoreW + 24 + k * (colW + 24), { pct } = rating[kind], value = `${num(pct)} % · ${pointsText(pct)}`;
    put([{ text: t(`sum.rate.${kind}`), px: 21, bold: true }], x, rateTop, colW, true);
    ctx.fillText(value, x + colW - ctx.measureText(value).width, rateTop + 25);
    ctx.fillStyle = '#2a3750'; ctx.beginPath(); ctx.roundRect(x, rateTop + 44, colW, 14, 7); ctx.fill();
    ctx.fillStyle = rateColor(pct); ctx.beginPath(); ctx.roundRect(x, rateTop + 44, Math.max(14, (colW * pct) / 100), 14, 7); ctx.fill();
    put(cols[k], x, rateTop + 64, colW, true);
  });
  put(tipRow, PAD, rateTop + rateH + 8, W - 2 * PAD, true);
  let y = top;
  blocks.forEach((b, k) => { ctx.drawImage(pictures[k], PAD, y, PIC, b.tall); put(b.rows, PAD + PIC + GAP, y - 4, TEXT, true); y += b.height + GAP; });
  put(say, PAD, y, W - 2 * PAD, true);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
