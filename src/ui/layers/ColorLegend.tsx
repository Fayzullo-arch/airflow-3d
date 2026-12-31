import maps from '../../../config/colormaps.json';
import editor from '../../../config/editor.json';
import type { Layer, ScaleSpec } from '../../contracts';
import { t } from '../../i18n';
import { CheckField } from '../controls/fields';
import { NumberField } from '../controls/NumberField';

const UNIT: Record<Layer, string> = { temperature: 'unit.c', velocity: 'unit.ms', dust: 'unit.ugm3' };

export function ColorLegend({ layer, scale, onChange }: { layer: Layer; scale: ScaleSpec; onChange(patch: Partial<ScaleSpec>): void }) {
  const unit = t(UNIT[layer]), limits = editor.scaleLimits[layer] as [number, number], step = editor.scaleStep[layer];
  return (
    <div className="legend" role="group" aria-label={t(`legend.${layer}`)}>
      <div className="legend-title">{t(`legend.${layer}`)}, {unit}</div>
      <div className="legend-bar" style={{ background: `linear-gradient(to right, ${maps[layer].join(', ')})` }} aria-hidden="true" />
      <div className="legend-ends"><span>{scale.min.toFixed(layer === 'velocity' ? 2 : 1)}</span><span>{scale.max.toFixed(layer === 'velocity' ? 2 : 1)}</span></div>
      <CheckField label={t('legend.auto')} checked={scale.auto} onChange={(auto) => onChange({ auto })} />
      {scale.auto ? null : (
        <div className="field-row">
          <NumberField label={t('legend.min')} value={scale.min} range={limits} step={step} unit={unit} onChange={(min) => onChange({ min })} />
          <NumberField label={t('legend.max')} value={scale.max} range={limits} step={step} unit={unit} onChange={(max) => onChange({ max })} />
        </div>
      )}
    </div>
  );
}
