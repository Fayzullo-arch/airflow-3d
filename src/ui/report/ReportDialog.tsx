import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ReportView, RoomRating, RoomReport, StayPlace } from '../../contracts';
import { num, t } from '../../i18n';
import { adviceTexts, afterText, afterTone, factsText, firstText, footText, hiddenText, hoursText, leakText, listNote, pointsText, poseText, rateColor, rateNote, RATES, rateTip, rateWord, VIEWS, whereText } from '../../report/draw/text';
import { useActions, useUiState } from '../hooks';
import { IconButton } from '../shell/Toolbar';

function Place({ place, n }: { place: StayPlace; n?: number }) {
  const project = useUiState((s) => s.project);
  return (
    <li className="sum-place">
      <strong>{n === undefined ? null : <b className="sum-n">{n}</b>}{poseText(place)}: {whereText(place, project)}</strong>
      <span className="sum-time">{t('sum.safe', { time: hoursText(place.safeH) })}</span>
      {firstText(place) ? <span>{firstText(place)}</span> : null}
      <dl>
        {place.after.map((a) => <div key={a.hours} className={`sum-after tone-${afterTone(a)}`}><dt>{t('sum.after', { h: a.hours })}</dt><dd>{afterText(a)}</dd></div>)}
      </dl>
      <small>{factsText(place)}</small>
    </li>
  );
}

function Lists({ view, data }: { view: ReportView; data: RoomReport }) {
  const project = useUiState((s) => s.project);
  if (view === 'draft') return (
    <>
      {data.hidden.length ? <ol className="sum-list">{data.hidden.map((d, k) => <li key={k} className="sum-place"><span><b className="sum-n">{k + 1}</b>{hiddenText(d, project)}</span></li>)}</ol> : <p>{t('sum.none.draft')}</p>}
      {data.leaks.length ? <><h3>{t('sum.leaks')}</h3><ul className="sum-list">{data.leaks.map((d, k) => <li key={k}>{leakText(d)}</li>)}</ul></> : null}
    </>
  );
  const list = data[view], note = listNote(view, data);
  return (
    <>
      {note ? <p>{note}</p> : null}
      <ol className="sum-list">{list.map((p, k) => <Place key={p.pose} place={p} n={k + 1} />)}</ol>
      {view === 'worst' && data.people.length ? <><h3>{t('sum.people')}</h3><ul className="sum-list">{data.people.map((p) => <Place key={p.person} place={p} />)}</ul></> : null}
    </>
  );
}

function Rating({ rating }: { rating: RoomRating }) {
  const tip = rateTip(rating);
  return (
    <section className="sum-rate" aria-label={t('sum.rate.title')}>
      <div className="sum-score" style={{ borderColor: rateColor(rating.totalPct) }}>
        <small>{t('sum.rate.title')}</small>
        <p><strong>{pointsText(rating.totalPct)}</strong> {t('sum.rate.of')}</p>
        <b>{rateWord(rating.totalPct)}</b>
      </div>
      <ul>
        {RATES.map((kind) => (
          <li key={kind}>
            <span className="sum-rate-head"><strong>{t(`sum.rate.${kind}`)}</strong><b>{num(rating[kind].pct)} % · {pointsText(rating[kind].pct)}</b></span>
            <span className="sum-bar" aria-hidden="true"><i style={{ width: `${rating[kind].pct}%`, background: rateColor(rating[kind].pct) }} /></span>
            <small>{rateNote(kind, rating)}</small>
          </li>
        ))}
      </ul>
      {tip ? <p className="sum-tip">{tip}</p> : null}
    </section>
  );
}

function Ready({ data }: { data: RoomReport }) {
  const [view, setView] = useState<ReportView>('best'), project = useUiState((s) => s.project), actions = useActions();
  const onKey = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = VIEWS[(index + step + VIEWS.length) % VIEWS.length];
    setView(next);
    document.getElementById(`sum-tab-${next}`)?.focus();
  };
  return (
    <>
      <Rating rating={data.rating} />
      <section className="sum-say" aria-label={t('sum.conclusion')}><ul>{adviceTexts(data, project).map((text) => <li key={text}>{text}</li>)}</ul></section>
      <div className="sum-tabs" role="tablist" aria-label={t('sum.title')}>
        {VIEWS.map((v, k) => (
          <button key={v} id={`sum-tab-${v}`} type="button" role="tab" className={`sum-${v}`} aria-selected={v === view} aria-controls="sum-view" tabIndex={v === view ? 0 : -1} onClick={() => setView(v)} onKeyDown={(event) => onKey(event, k)}>
            {t(`sum.${v}`)}{data.areaM2[v] > 0 ? <small>{t('sum.area', { area: num(data.areaM2[v], 1) })}</small> : null}
          </button>
        ))}
      </div>
      <div className="sum-view" id="sum-view" role="tabpanel" aria-labelledby={`sum-tab-${view}`}>
        <img src={data.images[view]} alt={t(`sum.${view}`)} />
        <div className="sum-side"><Lists view={view} data={data} /></div>
      </div>
      <footer>
        <p className="readout">{footText(data)}</p>
        <div className="sum-actions">
          <button type="button" onClick={actions.makeReport}>{t('sum.again')}</button>
          <button type="button" className="primary" onClick={() => actions.exportReport('summary')}>{t('sum.save')}</button>
        </div>
      </footer>
    </>
  );
}

function Modal({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null), { closeReport } = useActions();
  useEffect(() => { if (dialog.current && !dialog.current.open) dialog.current.showModal(); }, []);
  return (
    <dialog ref={dialog} className="sum-dialog" aria-labelledby="sum-title" onClose={closeReport} onKeyDown={(event) => event.stopPropagation()}>
      <header>
        <h2 id="sum-title">{t('sum.title')}</h2>
        <IconButton icon="close" label={t('template.close')} onClick={() => dialog.current?.close()} />
      </header>
      {children}
    </dialog>
  );
}

export function ReportDialog() {
  const report = useUiState((s) => s.report), { closeReport, makeReport } = useActions();
  if (!report) return null;
  const pct = report.state === 'running' ? Math.round(report.share * 100) : 100;
  return (
    <Modal>
      {report.state === 'ready' ? <Ready data={report.data} /> : report.state === 'failed' ? (
        <div className="sum-wait">
          <p role="alert">{t('sum.failed')}</p>
          <button type="button" className="primary" onClick={makeReport}>{t('sum.again')}</button>
        </div>
      ) : (
        <div className="sum-wait">
          <p role="status">{t('sum.wait', { pct })}</p>
          <progress max={100} value={pct} aria-label={t('sum.title')} />
          <p className="readout">{t('sum.waitNote')}</p>
          <button type="button" onClick={closeReport}>{t('sum.cancel')}</button>
        </div>
      )}
    </Modal>
  );
}
