import { BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, LineBasicMaterial, LineSegments, Vector3, type Camera, type Group } from 'three/webgpu';
import editor from '../../../config/editor.json';
import { LIMITS, type Opening, type Project, type Selection } from '../../contracts';
import { boundsOf, roomWalls, shapeToPoints, type Wall } from '../../geometry/shape';
import { dec, t, toNumber } from '../../i18n';

const cfg = editor.dims, KEYS = ['width', 'height', 'sill', 'side'] as const, EPS = 1e-4;
type Key = (typeof KEYS)[number];
type Side = 'start' | 'end';
export interface Dims { sync(project: Project, selection: Selection): void }
type Host = { overlay: Group; invalidate(): void };
type Anchor = { at: Vector3; value: number };

const clamp = (v: number, [lo, hi]: readonly number[]) => Math.min(hi, Math.max(lo, v));
const num = (v: number) => dec(v, 2), show = (v: number) => t('dims.value', { v: num(v) });
const NAMES: Record<Key, string> = { width: 'opening.width', height: 'opening.height', sill: 'opening.sill', side: 'dims.side' };

export function createDims(host: HTMLElement, view: Host, edit: (id: string, patch: Partial<Opening>) => void): Dims {
  const box = document.createElement('div'), input = document.createElement('input');
  box.className = 'dims';
  input.className = 'dims-input';
  input.inputMode = 'decimal';
  input.hidden = true;
  const labels = {} as Record<Key, HTMLButtonElement>;
  for (const key of KEYS) {
    const label = document.createElement('button');
    label.type = 'button';
    label.className = `dims-label dims-${key}`;
    label.hidden = true;
    label.addEventListener('click', () => open(key));
    box.append((labels[key] = label));
  }
  box.append(input);
  host.append(box);

  const positions = new Float32BufferAttribute(new Float32Array(cfg.maxSegments * 6), 3);
  positions.setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry().setAttribute('position', positions);
  const lines = new LineSegments(geometry, new LineBasicMaterial({ color: new Color(cfg.color), depthTest: false, transparent: true }));
  lines.frustumCulled = false;
  lines.renderOrder = cfg.renderOrder;
  lines.visible = false;
  view.overlay.add(lines);

  let anchors: Partial<Record<Key, Anchor>> = {}, current: { o: Opening; wall: Wall; roomH: number } | null = null, editing: Key | null = null;
  let track: { id: string; wall: number; offset: number; side: Side | null } | null = null;
  const point = new Vector3();
  const place = (camera: Camera) => {
    const w = host.clientWidth, h = host.clientHeight;
    for (const key of KEYS) {
      const anchor = anchors[key], label = labels[key];
      if (!anchor) { label.hidden = true; continue; }
      point.copy(anchor.at).project(camera);
      const x = ((point.x + 1) / 2) * w, y = ((1 - point.y) / 2) * h;
      label.hidden = point.z > 1 || x < 0 || y < 0 || x > w || y > h || editing === key;
      label.style.left = `${x}px`;
      label.style.top = `${y}px`;
      if (editing === key) Object.assign(input.style, { left: label.style.left, top: label.style.top });
    }
  };
  lines.onBeforeRender = (_renderer, _scene, camera) => place(camera);

  const close = () => { if (editing) labels[editing].hidden = false; editing = null; input.hidden = true; view.invalidate(); };
  function open(key: Key) {
    const anchor = anchors[key];
    if (!anchor) return;
    editing = key;
    input.value = num(anchor.value);
    input.setAttribute('aria-label', t(NAMES[key]));
    Object.assign(input.style, { left: labels[key].style.left, top: labels[key].style.top });
    input.hidden = false;
    labels[key].hidden = true;
    input.focus();
    input.select();
  }
  const commit = () => {
    const key = editing, v = toNumber(input.value);
    close();
    if (!key || !current || !track || !Number.isFinite(v) || input.value.trim() === '') return labels[key ?? 'width']?.focus();
    const { o, wall, roomH } = current, side = track.side ?? 'start', fit = (lim: readonly number[], hi: number) => [lim[0], Math.max(lim[0], Math.min(lim[1], hi))];
    const range = key === 'width' ? fit(LIMITS.openingWidthM, side === 'end' ? o.offset + o.width - wall.from : wall.to - o.offset) : key === 'height' ? fit(LIMITS.openingHeightM, roomH - o.sill) : key === 'sill' ? fit(LIMITS.sillM, roomH - o.height) : side === 'start' ? [wall.from, Math.max(wall.from, wall.to - o.width)] : [wall.length - wall.to, Math.max(wall.length - wall.to, wall.length - wall.from - o.width)];
    const fixed = clamp(v, range), patch: Partial<Opening> = {};
    if (key === 'width') Object.assign(patch, { width: fixed, offset: side === 'end' ? o.offset + o.width - fixed : o.offset });
    if (key === 'height') patch.height = fixed;
    if (key === 'sill') patch.sill = fixed;
    if (key === 'side') patch.offset = side === 'start' ? fixed : wall.length - o.width - fixed;
    if (patch.offset !== undefined) track.offset = patch.offset;
    labels[key].classList.toggle('dims-fixed', Math.abs(fixed - v) > EPS);
    labels[key].title = Math.abs(fixed - v) > EPS ? t('dims.fixed', { min: num(range[0]), max: num(range[1]) }) : t('dims.hint');
    edit(o.id, patch);
    labels[key].focus();
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); commit(); }
    if (event.key === 'Escape') { event.preventDefault(); const key = editing; close(); if (key) labels[key].focus(); }
  });
  input.addEventListener('blur', () => { if (editing) commit(); });

  return {
    sync(project, selection) {
      const o = selection.type === 'opening' ? project.openings.find((item) => item.id === selection.id) : undefined;
      const walls = roomWalls(project.room), wall = o && walls[o.wall];
      if (!o || !wall) {
        anchors = {};
        current = track = null;
        if (editing) close();
        lines.visible = false;
        for (const key of KEYS) labels[key].hidden = true;
        return view.invalidate();
      }
      const end = wall.length - o.offset - o.width;
      if (!track || track.id !== o.id) {
        track = { id: o.id, wall: o.wall, offset: o.offset, side: null };
        for (const key of KEYS) labels[key].classList.remove('dims-fixed');
      }
      else if (track.wall !== o.wall) track = { id: o.id, wall: o.wall, offset: o.offset, side: o.offset < end ? 'start' : 'end' };
      else if (Math.abs(o.offset - track.offset) > EPS) track = { ...track, offset: o.offset, side: o.offset > track.offset ? 'start' : 'end' };
      current = { o, wall, roomH: project.room.height };
      const b = boundsOf(shapeToPoints(project.room.shape)), cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      const inward = (cx - wall.a[0]) * wall.n[0] + (cz - wall.a[1]) * wall.n[1] > 0 ? 1 : -1;
      const at = (along: number, y: number) => new Vector3(wall.a[0] + wall.t[0] * along + wall.n[0] * cfg.insetM * inward, y, wall.a[1] + wall.t[1] * along + wall.n[1] * cfg.insetM * inward);
      const segs: Vector3[] = [];
      const dim = (p: Vector3, q: Vector3, tick: Vector3) => {
        segs.push(p, q, p.clone().sub(tick), p.clone().add(tick), q.clone().sub(tick), q.clone().add(tick));
        return p.clone().lerp(q, 0.5);
      };
      const up = new Vector3(0, cfg.tickM, 0), across = new Vector3(wall.t[0] * cfg.tickM, 0, wall.t[1] * cfg.tickM), top = o.sill + o.height, side = track.side;
      const heightAlong = side === 'end' ? o.offset - cfg.gapM : o.offset + o.width + cfg.gapM;
      anchors = {
        width: { at: dim(at(o.offset, top + cfg.gapM), at(o.offset + o.width, top + cfg.gapM), up), value: o.width },
        height: { at: dim(at(heightAlong, o.sill), at(heightAlong, top), across), value: o.height },
      };
      if (o.kind === 'window') anchors.sill = { at: dim(at(o.offset + o.width / 2, 0), at(o.offset + o.width / 2, o.sill), across), value: o.sill };
      if (side) {
        const y = o.sill + o.height / 2, edge = side === 'start' ? o.offset : o.offset + o.width;
        anchors.side = { at: dim(at(side === 'start' ? 0 : wall.length, y), at(edge, y), up), value: side === 'start' ? o.offset : end };
      }
      for (const key of KEYS) if (!labels[key].classList.contains('dims-fixed')) labels[key].title = t('dims.hint');
      for (const key of KEYS) labels[key].setAttribute('aria-label', `${t(NAMES[key])}: ${anchors[key] ? show(anchors[key].value) : ''}. ${t('dims.hint')}`);
      for (const key of KEYS) if (anchors[key]) labels[key].textContent = show(anchors[key].value);
      labels.side.classList.toggle('dims-active', side !== null);
      const n = Math.min(segs.length, cfg.maxSegments * 2);
      segs.slice(0, n).forEach((p, k) => positions.setXYZ(k, p.x, p.y, p.z));
      positions.needsUpdate = true;
      geometry.setDrawRange(0, n);
      lines.visible = true;
      view.invalidate();
    },
  };
}
