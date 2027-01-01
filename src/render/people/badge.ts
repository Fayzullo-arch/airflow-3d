import { CanvasTexture, Group, SRGBColorSpace, Sprite, SpriteNodeMaterial, Vector3, type Camera } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { Vec3 } from '../../contracts';

const cfg = editor.air.badge;
const W = cfg.widthPx, H = Math.ceil(cfg.fontPx * 1.2 + cfg.smallPx * 1.3 + 1.4 * cfg.padPx);
export interface Badge { key: string; at: Vec3; title: string; note: string; tone: number; color?: string } // tone: 0 good, 1 stuffy, 2 harmful, -1 not calculated yet
export interface Badges { group: Group; set(list: Badge[]): void }
interface Plate { sprite: Sprite; ctx: CanvasRenderingContext2D; map: CanvasTexture; key: string; text: string; w: number; h: number }

// The text is drawn at the bottom center of a W x H sheet; returns the width and height it takes (px)
function paint(ctx: CanvasRenderingContext2D, { title, note, tone, color: own }: Badge): [number, number] {
  const font = (px: number, weight = '') => `${weight} ${px}px system-ui, sans-serif`, dot = cfg.fontPx * 0.34, pad = cfg.padPx, color = own ?? cfg.tones[tone] ?? cfg.none;
  ctx.clearRect(0, 0, W, H);
  // A text wider than the sheet gets a smaller font
  const fit = (text: string, px: number, weight: string, room: number): number => { ctx.font = font(px, weight); return px * Math.min(1, room / Math.max(1, ctx.measureText(text).width)); };
  const small = font(fit(note, cfg.smallPx, '', W - 2 * pad)), under = ((ctx.font = small), ctx.measureText(note).width);
  Object.assign(ctx, { font: font(fit(title, cfg.fontPx, '600', W - 2 * pad - 3 * dot), '600'), textBaseline: 'middle', textAlign: 'left', globalAlpha: 1 });
  const wide = ctx.measureText(title).width + 3 * dot, w = Math.min(W, Math.ceil(Math.max(wide, under) + 2 * pad)), h = note ? H : Math.ceil(cfg.fontPx * 1.2 + 1.4 * pad), top = H - h, y = top + 0.7 * pad + cfg.fontPx * 0.6, left = (W - wide) / 2;
  Object.assign(ctx, { fillStyle: cfg.bg, strokeStyle: color, lineWidth: 4 });
  ctx.beginPath(); ctx.roundRect((W - w) / 2 + 2, top + 2, w - 4, h - 4, pad); ctx.fill(); ctx.stroke();
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(left + dot, y, dot, 0, 2 * Math.PI); ctx.fill();
  ctx.fillStyle = cfg.fg;
  ctx.fillText(title, left + 3 * dot, y);
  Object.assign(ctx, { textAlign: 'center', font: small, globalAlpha: 0.85 });
  if (note) ctx.fillText(note, W / 2, y + cfg.fontPx * 0.6 + cfg.smallPx * 0.65);
  return [w, h];
}

export function createBadges(): Badges {
  const group = new Group(), plates: Plate[] = [], ndc = new Vector3(), view = new Vector3(), up = new Vector3(), placed: [number, number, number, number][] = [], unit = cfg.heightK / H;
  // Labels that overlap on the screen are pushed towards the top of the camera. matrixWorld, not Sprite.center: three takes center from one sprite in the shared template
  const declutter = (camera: Camera, own: Sprite) => {
    placed.length = 0;
    const p = camera.projectionMatrix.elements;
    const order = plates.filter((q) => q.sprite.visible).map((q) => ({ ...q, y: ndc.copy(q.sprite.position).project(camera).y })).sort((a, b) => a.y - b.y); // the lowest one stays above its own person
    for (const { sprite, w: pxW, h: pxH } of order) {
      const depth = -view.copy(sprite.position).applyMatrix4(camera.matrixWorldInverse).z;
      ndc.copy(sprite.position).project(camera);
      const w = pxW * unit * p[0], h = pxH * unit * p[5];
      let y = ndc.y;
      for (let n = 0; n <= plates.length; n++) {
        const hit = placed.find(([x, cy, pw, ph]) => Math.abs(ndc.x - x) * 2 < w + pw && Math.abs(y + h / 2 - cy) * 2 < h + ph);
        if (!hit) break;
        y = hit[1] + hit[3] / 2 + h * (cfg.stack - 1);
      }
      placed.push([ndc.x, y + h / 2, w, h]);
      if (sprite === own) { own.matrixWorld.setPosition(up.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(((y - ndc.y) * depth) / p[5]).add(sprite.position)); return; }
    }
  };
  const plate = (): Plate => {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const map = new CanvasTexture(canvas), material = new SpriteNodeMaterial({ map, transparent: true, depthTest: false, depthWrite: false }), sprite = new Sprite(material);
    map.colorSpace = SRGBColorSpace;
    material.sizeAttenuation = false;
    sprite.center.set(0.5, 0);
    sprite.scale.set(W * unit, cfg.heightK, 1);
    sprite.renderOrder = cfg.renderOrder;
    sprite.onBeforeRender = (_r, _s, camera) => declutter(camera, sprite);
    group.add(sprite);
    const made: Plate = { sprite, ctx: canvas.getContext('2d') as CanvasRenderingContext2D, map, key: '', text: '', w: 0, h: 0 };
    plates.push(made);
    return made;
  };
  return {
    group,
    // Sheets are hidden and reused, not deleted: three keeps a shared binding for equal materials, if the first picture is deleted the new ones are not drawn
    set(list) {
      for (const p of plates) if (p.key && !list.some((b) => b.key === p.key)) { p.key = ''; p.sprite.visible = false; }
      for (const badge of list) {
        const p = plates.find((q) => q.key === badge.key) ?? plates.find((q) => !q.key) ?? plate(), text = `${badge.title}|${badge.note}|${badge.tone}|${badge.color}`;
        p.key = badge.key;
        p.sprite.visible = true;
        p.sprite.position.set(...badge.at);
        if (p.text === text) continue;
        p.text = text;
        [p.w, p.h] = paint(p.ctx, badge);
        p.map.needsUpdate = true;
      }
    },
  };
}
