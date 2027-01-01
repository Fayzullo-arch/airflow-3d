import editor from '../../../config/editor.json';
import { LIMITS, type CeilingShape, type FloorKind, type Room, type RoomShape, type ShapeKind } from '../../contracts';
import { dec, t } from '../../i18n';
import { Card, InspectorFrame, LENGTH_RANGE, SelectField } from '../controls/fields';
import { NumberField } from '../controls/NumberField';
import { CornerCard } from '../corners/CornerCard';
import { useActions, useUiState } from '../hooks';

const KINDS: ShapeKind[] = ['rect', 'L', 'T', 'octagon'];
const MATERIALS: Room['wallMaterial'][] = ['brick', 'concrete', 'drywall', 'wood'];
const CEILINGS: CeilingShape['kind'][] = ['flat', 'tray', 'dome', 'cone'];
const FLOORS: FloorKind[] = ['plain', 'laminate', 'marble', 'tile', 'concrete'];
const RISE = editor.ceiling.riseM as [number, number], INSET = editor.ceiling.insetM as [number, number], SIZE = editor.ceiling.sizeM as [number, number];

function ceilingOfKind(kind: CeilingShape['kind']): CeilingShape {
  if (kind === 'flat') return { kind };
  if (kind === 'tray') return { kind, ...editor.ceiling.tray };
  return { kind, rise: editor.ceiling[kind].rise };
}

const PARAMS: Record<ShapeKind, string[]> = { rect: ['w', 'd'], L: ['w', 'd', 'cutW', 'cutD'], T: ['w', 'd', 'barD', 'stemW'], octagon: ['w', 'd', 'cut'] };

export function RoomInspector() {
  const room = useUiState((s) => s.project.room);
  const area = useUiState((s) => s.areaM2);
  const walls = useUiState((s) => s.walls);
  const { setShape, setShapeKind, updateRoom } = useActions();
  const shape = room.shape as RoomShape & Record<string, number | string>;
  const ceiling: CeilingShape = room.ceiling ?? { kind: 'flat' };
  const peak = room.height + (ceiling.kind === 'flat' ? 0 : ceiling.rise);
  const color = room.ceilingColor ?? editor.ceiling.colors[0];
  const sizeOf = (c: Exclude<CeilingShape, { kind: 'flat' }>, key: 'w' | 'd') => {
    const own = c[key];
    if (own !== undefined) return own;
    const base = shape[key] as number;
    return Number((c.kind === 'tray' ? Math.max(SIZE[0], base - 2 * c.inset) : base * editor.ceiling.sizeShare[c.kind]).toFixed(2));
  };
  return (
    <InspectorFrame title={t('inspector.room')}>
      <Card id="room.size" title={t('card.size')} icon="size">
        <SelectField label={t('room.shape')} value={room.shape.kind} options={KINDS.map((k) => ({ value: k, label: t(`shape.${k}`) }))} onChange={setShapeKind} />
        {PARAMS[room.shape.kind].map((key) => (
          <NumberField
            key={key} label={t(`room.${key}`)} help={t(`help.room.${key}`)} value={shape[key] as number} range={LENGTH_RANGE}
            step={LIMITS.inputStepM} unit={t('unit.m')} onChange={(v) => setShape({ ...room.shape, [key]: v } as RoomShape)}
          />
        ))}
        <NumberField label={t('room.height')} value={room.height} range={LIMITS.heightM} step={LIMITS.inputStepM} unit={t('unit.m')} onChange={(height) => updateRoom({ height })} />
        <p className="readout" aria-live="polite">
          {t('room.area', { area: dec(area, 2), min: LIMITS.areaM2[0], max: LIMITS.areaM2[1] })}
        </p>
      </Card>
      <Card id="room.walls" title={t('card.walls')} icon="wall">
        <p className="readout">{t('room.walls', { list: walls.map((w) => dec(w.lengthM, 2)).join(' · ') })}</p>
        <SelectField
          label={t('room.material')} value={room.wallMaterial} options={MATERIALS.map((m) => ({ value: m, label: t(`material.${m}`) }))}
          onChange={(wallMaterial) => updateRoom({ wallMaterial })}
        />
        <NumberField
          label={t('room.thickness')} help={t('help.room.thickness')} value={room.wallThickness} range={LIMITS.wallThicknessM} step={LIMITS.inputStepM}
          unit={t('unit.m')} onChange={(wallThickness) => updateRoom({ wallThickness })}
        />
      </Card>
      <CornerCard />
      <Card id="room.ceiling" title={t('ceiling.title')} icon="ceiling">
        <SelectField
          label={t('ceiling.shape')} value={ceiling.kind} options={CEILINGS.map((k) => ({ value: k, label: t(`ceiling.${k}`) }))}
          onChange={(kind) => updateRoom({ ceiling: ceilingOfKind(kind) })}
        />
        {ceiling.kind !== 'flat' ? (
          <NumberField
            label={t('ceiling.rise')} help={t('help.ceiling.rise')} value={ceiling.rise} range={RISE} step={LIMITS.inputStepM} unit={t('unit.m')}
            onChange={(rise) => updateRoom({ ceiling: { ...ceiling, rise } })}
          />
        ) : null}
        {ceiling.kind === 'tray' && ceiling.w === undefined ? (
          <NumberField
            label={t('ceiling.inset')} help={t('help.ceiling.inset')} value={ceiling.inset} range={INSET} step={LIMITS.inputStepM} unit={t('unit.m')}
            onChange={(inset) => updateRoom({ ceiling: { ...ceiling, inset } })}
          />
        ) : null}
        {ceiling.kind !== 'flat' ? (
          <div className="field-pair">
            {(['w', 'd'] as const).map((key) => (
              <NumberField
                key={key} label={t(`ceiling.${key}`)} help={t('help.ceiling.size')} value={sizeOf(ceiling, key)} range={SIZE} step={LIMITS.inputStepM} unit={t('unit.m')}
                onChange={(v) => updateRoom({ ceiling: { ...ceiling, w: sizeOf(ceiling, 'w'), d: sizeOf(ceiling, 'd'), [key]: v } })}
              />
            ))}
          </div>
        ) : null}
        <p className="readout">{t('ceiling.peak', { peak: dec(peak, 2), max: LIMITS.heightM[1] })}</p>
        <div className="field">
          <label htmlFor="ceiling-color">{t('ceiling.color')}</label>
          <div className="swatches" role="group" aria-label={t('ceiling.color')}>
            {editor.ceiling.colors.map((c) => (
              <button
                key={c} type="button" className={c === color ? 'swatch active' : 'swatch'} style={{ background: c }} title={c} aria-label={c} aria-pressed={c === color}
                onClick={() => updateRoom({ ceilingColor: c })}
              />
            ))}
            <input id="ceiling-color" type="color" value={color} title={t('ceiling.colorCustom')} onChange={(e) => updateRoom({ ceilingColor: e.target.value })} />
          </div>
        </div>
      </Card>
      <Card id="room.floor" title={t('card.floor')} icon="floor">
        <SelectField label={t('room.floor')} value={room.floor ?? 'plain'} options={FLOORS.map((f) => ({ value: f, label: t(`floor.${f}`) }))} onChange={(floor) => updateRoom({ floor })} />
      </Card>
    </InspectorFrame>
  );
}
