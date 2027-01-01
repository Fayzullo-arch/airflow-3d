import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, MeshLambertNodeMaterial, RingGeometry, type Object3D } from 'three/webgpu';
import editor from '../../../config/editor.json';
import type { LeakDraft, Project, ReportView, RoomReport, StayPlace, Vec3 } from '../../contracts';
import { num, t } from '../../i18n';
import { createBadges, type Badge } from '../../render/people/badge';
import { personModel } from '../../render/people/person';
import { createPuffs } from '../fog/puffs';
import type { Fog } from '../fog/harm';
import { createRibbons } from '../flow/ribbons';
import type { Stream } from '../flow/streams';
import { causeText, hoursText, poseText, sourceText, whereText } from './text';

const cfg = editor.report;
export type Patches = Record<ReportView, { x: number; z: number }[]>;
export interface Marks { group: Group; show(view: ReportView, r: Omit<RoomReport, 'images'>, tiles: Patches, tileM: number, project: Project, fog: Fog, streams: Stream[]): void; dispose(): void }

const HEAD: Record<StayPlace['pose'], number> = { stand: 1.85, sit: 1.45, sleep: 0.55 };

// Marks of one picture: colored floor tiles, human figures in the best / worst places, labels with the number used in the list
export function createMarks(): Marks {
  const group = new Group(), things = new Group(), badges = createBadges(), fills = new Map<string, MeshBasicNodeMaterial>(), ghosts = new Map<string, MeshLambertNodeMaterial>();
  group.add(things, badges.group);
  const puffs = createPuffs(cfg.renderOrder - 10), ribbons = createRibbons(cfg.renderOrder - 8);
  group.add(puffs.mesh, ribbons.mesh);
  const fill = (color: string) => { const m = fills.get(color) ?? new MeshBasicNodeMaterial({ color, transparent: true, opacity: cfg.fill, depthWrite: false, depthTest: false, side: DoubleSide }); fills.set(color, m); return m; };
  const ghost = (color: string) => { const m = ghosts.get(color) ?? new MeshLambertNodeMaterial({ color, emissive: color, emissiveIntensity: 0.25, transparent: true }); ghosts.set(color, m); return m; };
  const clear = () => { things.traverse((o: Object3D) => { if (o instanceof Mesh) o.geometry.dispose(); }); things.clear(); };
  const tilesMesh = (list: { x: number; z: number }[], tileM: number, color: string) => {
    const h = tileM / 2 - 0.01, y = 0.03, pos = new Float32Array(list.length * 18);
    list.forEach(({ x, z }, k) => pos.set([x - h, y, z - h, x - h, y, z + h, x + h, y, z + h, x - h, y, z - h, x + h, y, z + h, x + h, y, z - h], 18 * k));
    const geometry = new BufferGeometry(), mesh = new Mesh(geometry, fill(color));
    geometry.setAttribute('position', new BufferAttribute(pos, 3));
    mesh.renderOrder = cfg.renderOrder;
    mesh.frustumCulled = false;
    if (list.length) things.add(mesh);
  };
  const ring = (at: Vec3, r: number, color: string) => {
    const mesh = new Mesh(new RingGeometry(r * 0.72, r, 32), fill(color));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(at[0], at[1] + 0.02, at[2]);
    mesh.renderOrder = cfg.renderOrder + 1;
    things.add(mesh);
  };
  const figure = (p: StayPlace, color: string) => {
    if (p.person) return; // the person is already drawn in the room
    const model = personModel({ id: 'p0', pose: p.pose, attachTo: p.host });
    model.traverse((o) => { if (o instanceof Mesh) Object.assign(o, { material: ghost(color), renderOrder: cfg.renderOrder - 5 }); }); // transparent = drawn after the fog
    model.position.set(p.at[0], p.pose === 'sleep' && !p.host ? 0 : p.at[1], p.at[2]);
    model.rotation.y = (p.rotY * Math.PI) / 180;
    things.add(model);
  };
  return {
    group,
    show(view, r, tiles, tileM, project, fog, streams) {
      clear();
      ribbons.set(streams, view === 'worst' ? cfg.flow.underFog : 1); // the fog stays the main thing in its own picture
      const color = cfg.tones[view], list: Badge[] = [];
      const mist = view === 'worst' ? fog.harm.map((h) => ({ color: cfg.causes[h.cause], puffs: h.puffs })) : view === 'draft' ? [{ color, puffs: fog.hidden }] : [];
      if (!puffs.set(mist, fog.cellM)) tilesMesh(tiles[view], tileM, color);
      if (view !== 'draft') r[view].forEach((p, k) => {
        const why = p.after[p.after.length - 1].cause, color = view === 'worst' ? cfg.causes[why] : cfg.tones.best;
        figure(p, view === 'worst' ? `#${new Color(color).lerp(new Color('#ffffff'), cfg.fog.pale).getHexString()}` : color);
        ring([p.at[0], 0.02, p.at[2]], 0.34, color);
        list.push({ key: `${view}${k}`, at: [p.at[0], (p.host ? p.at[1] : 0) + HEAD[p.pose], p.at[2]], title: `${k + 1}. ${poseText(p)}: ${hoursText(p.safeH)}`, note: view === 'best' ? whereText(p, project) : causeText(why), tone: 0, color });
      });
      else {
        r.hidden.forEach((d, k) => { ring(d.at, 0.2, color); list.push({ key: `h${k}`, at: [d.at[0], d.at[1] + 0.15, d.at[2]], title: `${k + 1}. ${t('sum.hiddenPin', { draft: num(d.draftPct), part: t(`sum.part.${d.part}`) })}`, note: sourceText(d, project), tone: 0, color }); });
        r.leaks.forEach((d: LeakDraft, k) => list.push({ key: `l${k}`, at: [d.at[0], d.at[1] + 0.05, d.at[2]], title: t(`sum.leak.${d.kind}`), note: `${num(d.flowM3h, d.flowM3h < 10 ? 1 : 0)} ${t('unit.m3h')}, ${num(d.tempC)} ${t('unit.c')}`, tone: 0, color: cfg.tones.leak }));
      }
      badges.set(list);
    },
    dispose() { clear(); badges.set([]); puffs.set([], 1); ribbons.set([]); },
  };
}
