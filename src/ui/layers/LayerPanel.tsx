import editor from '../../../config/editor.json';
import type { Cleaning, DepositView, DisplaySpec, SliceAxis } from '../../contracts';
import { dec, t } from '../../i18n';
import { AirBody } from '../air/AirPanel';
import { ComfortBody } from '../comfort/ComfortPanel';
import { CheckField, SelectField } from '../controls/fields';
import { HelpTip } from '../controls/HelpTip';
import { useActions, useUiState } from '../hooks';
import { ColorLegend } from './ColorLegend';
import { Section } from './Section';

const AXES: SliceAxis[] = ['y', 'x', 'z'];
const SCALAR_MODES: DisplaySpec['scalar'][] = ['slice', 'iso'];
const FLOW_MODES: DisplaySpec['flow'][] = ['arrows', 'particles'];
const AUTO_LEVEL = editor.volume.isoDust.autoLevel;
const DEPOSIT_VIEWS: DepositView[] = ['off', 'map', 'coat'];
const WEEKS: Cleaning['everyWeeks'][] = [1, 2, 4];

function ScalarMode() {
  const scalar = useUiState((s) => s.display.scalar);
  const { setDisplay } = useActions();
  return <SelectField label={t('display.scalar')} value={scalar} options={SCALAR_MODES.map((m) => ({ value: m, label: t(`display.scalar.${m}`) }))} onChange={(mode) => setDisplay({ scalar: mode })} />;
}

function TemperatureBody() {
  const display = useUiState((s) => s.display), scale = useUiState((s) => s.scale.temperature);
  const actions = useActions();
  return (
    <>
      <ScalarMode />
      {display.scalar === 'iso' ? (
        <div className="field">
          <div className="layer-row">
            <span>{t('display.isoTemp')}</span>
            <HelpTip text={t('help.display.isoTemp')} />
          </div>
          <div className="presets" role="group" aria-label={t('display.isoTemp')}>
            <button type="button" className={display.isoHot ? 'active' : ''} aria-pressed={display.isoHot} onClick={() => actions.setDisplay({ isoHot: !display.isoHot })}>{t('display.isoHot')}</button>
            <button type="button" className={display.isoCold ? 'active' : ''} aria-pressed={display.isoCold} onClick={() => actions.setDisplay({ isoCold: !display.isoCold })}>{t('display.isoCold')}</button>
          </div>
        </div>
      ) : null}
      <ColorLegend layer="temperature" scale={scale} onChange={(patch) => actions.setScale('temperature', patch)} />
    </>
  );
}

function DustBody({ on }: { on: boolean }) {
  const display = useUiState((s) => s.display), scale = useUiState((s) => s.scale.dust), cleaning = useUiState((s) => s.settings.cleaning);
  const actions = useActions();
  const isoAuto = display.isoPm25 < 0, isoValue = Math.min(scale.max, Math.max(scale.min, display.isoPm25));
  const isoMid = Number(((scale.min + scale.max) / 2).toFixed(1));
  return (
    <>
      {on ? <ScalarMode /> : <p className="readout">{t('section.off')}</p>}
      {on && display.scalar === 'iso' ? (
        <div className="field">
          <div className="layer-row">
            <label htmlFor="iso-level">{isoAuto ? t('display.isoAutoLevel') : t('display.isoLevel', { value: dec(isoValue, 1), unit: t('unit.ugm3') })}</label>
            <HelpTip text={t('help.display.iso')} />
          </div>
          <CheckField label={t('display.isoAuto')} checked={isoAuto} onChange={(auto) => actions.setDisplay({ isoPm25: auto ? AUTO_LEVEL : isoMid })} />
          <input id="iso-level" type="range" disabled={isoAuto} min={scale.min} max={scale.max} step={(scale.max - scale.min) / 100 || 0.1} value={isoAuto ? isoMid : isoValue} onChange={(e) => actions.setDisplay({ isoPm25: Number(e.target.value) })} />
        </div>
      ) : null}
      {on ? <ColorLegend layer="dust" scale={scale} onChange={(patch) => actions.setScale('dust', patch)} /> : null}
      <div className="layer-row">
        <SelectField label={t('deposit.view')} value={display.deposit} options={DEPOSIT_VIEWS.map((v) => ({ value: v, label: t(`deposit.view.${v}`) }))} onChange={(deposit) => actions.setDisplay({ deposit })} />
        <HelpTip text={t('help.deposit')} />
      </div>
      {display.deposit !== 'off' ? (
        <>
          <CheckField label={t('deposit.hotToggle')} checked={display.depositHot} onChange={(depositHot) => actions.setDisplay({ depositHot })} />
          <div className="layer-row">
            <CheckField label={t('clean.toggle')} checked={cleaning.on} onChange={(on2) => actions.setCleaning({ on: on2 })} />
            <HelpTip text={t('help.clean')} />
          </div>
          {cleaning.on ? (
            <SelectField label={t('clean.every')} value={cleaning.everyWeeks} options={WEEKS.map((n) => ({ value: n, label: t('clean.weeks', { n }) }))} onChange={(everyWeeks) => actions.setCleaning({ everyWeeks })} />
          ) : null}
        </>
      ) : null}
    </>
  );
}

function FlowBody() {
  const flow = useUiState((s) => s.display.flow), scale = useUiState((s) => s.scale);
  const actions = useActions(), legend = flow === 'particles' ? 'temperature' : 'velocity';
  return (
    <>
      <SelectField label={t('display.flow')} value={flow} options={FLOW_MODES.map((m) => ({ value: m, label: t(`display.flow.${m}`) }))} onChange={(next) => actions.setDisplay({ flow: next })} />
      <ColorLegend layer={legend} scale={scale[legend]} onChange={(patch) => actions.setScale(legend, patch)} />
    </>
  );
}

function SliceBody() {
  const slice = useUiState((s) => s.slice);
  const actions = useActions();
  return (
    <>
      <SelectField label={t('slice.axis')} value={slice.axis} options={AXES.map((a) => ({ value: a, label: t(`slice.axis.${a}`) }))} onChange={(axis) => actions.setSlice(axis, slice.t)} />
      <div className="field">
        <label htmlFor="slice-t">{t('slice.position', { percent: Math.round(slice.t * 100) })}</label>
        <input id="slice-t" type="range" min={0} max={1} step={0.01} value={slice.t} onChange={(e) => actions.setSlice(slice.axis, Number(e.target.value))} />
      </div>
    </>
  );
}

export function LayerPanel() {
  const layers = useUiState((s) => s.layers), comfort = useUiState((s) => s.display.comfort), air = useUiState((s) => s.display.air), deposit = useUiState((s) => s.display.deposit);
  const showVoxels = useUiState((s) => s.settings.showVoxels);
  const actions = useActions();
  return (
    <div className="inspector">
      <Section id="temperature" title={t('layer.temperature')} help={t('help.layer.temperature')} checked={layers.temperature} onCheck={(on) => actions.setLayer('temperature', on)}>
        {layers.temperature ? <TemperatureBody /> : <p className="readout">{t('section.off')}</p>}
      </Section>
      <Section id="dust" title={t('layer.dust')} help={t('help.layer.dust') + t('help.layer.dustMode')} checked={layers.dust} onCheck={(on) => actions.setLayer('dust', on)} defaultOpen={layers.dust || deposit !== 'off'}>
        <DustBody on={layers.dust} />
      </Section>
      <Section id="velocity" title={t('layer.velocity')} help={t('help.layer.velocity')} checked={layers.velocity} onCheck={(on) => actions.setLayer('velocity', on)}>
        {layers.velocity ? <FlowBody /> : <p className="readout">{t('section.off')}</p>}
      </Section>
      <Section id="comfort" title={t('panel.comfort')} help={t('help.comfort')} checked={comfort} onCheck={(on) => actions.setDisplay({ comfort: on })}>
        <ComfortBody />
      </Section>
      <Section id="air" title={t('panel.air')} help={t('help.air')} checked={air} onCheck={(on) => actions.setDisplay({ air: on })}>
        <AirBody />
      </Section>
      <Section id="slice" title={t('section.slice')} help={t('help.slice')} defaultOpen>
        <SliceBody />
      </Section>
      <div className="layer-row">
        <CheckField label={t('view.voxels')} checked={showVoxels} onChange={actions.setShowVoxels} />
        <HelpTip text={t('help.view.voxels')} />
      </div>
      <div className="presets" role="group" aria-label={t('export.label')}>
        <button type="button" title={t('sum.hint')} onClick={actions.makeReport}>{t('sum.button')}</button>
        <button type="button" onClick={() => actions.exportReport('csv')}>{t('export.csv')}</button>
        <button type="button" onClick={() => actions.exportReport('png')}>{t('export.png')}</button>
        <HelpTip text={t('help.export')} />
      </div>
    </div>
  );
}
