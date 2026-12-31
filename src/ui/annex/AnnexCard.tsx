import type { AnnexPlace } from '../../contracts';
import { t } from '../../i18n';
import { useActions, useUiState } from '../hooks';

const PLACES: AnnexPlace[] = ['side', 'above', 'below'];
// Qalin to'rtburchak = bizning xona, bo'sh chiziqli = qo'shni xona
const ICON: Record<AnnexPlace, string> = { side: 'M3 7h9v10H3zM12 7h9v10h-9z', above: 'M5 12h14v9H5zM5 3h14v9H5zM9 21v-3h3v-3h3v-3', below: 'M5 3h14v9H5zM5 12h14v9H5zM9 21v-3h3v-3h3v-3' };
const OWN: Record<AnnexPlace, string> = { side: 'M3 7h9v10H3z', above: 'M5 12h14v9H5z', below: 'M5 3h14v9H5z' };

export const AnnexIcon = ({ place }: { place: AnnexPlace }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path className="annex-own" d={OWN[place]} /><path d={ICON[place]} /></svg>;

export function AnnexCard() {
  const annexes = useUiState((s) => s.project.annexes), stats = useUiState((s) => s.stats.annexes), selection = useUiState((s) => s.selection), { addAnnex, select } = useActions();
  return (
    <section className="env-gauge room-station annex-card" aria-label={t('annex.title')}>
      <header><span className="room-title"><b>{t('annex.title')}</b></span></header>
      <div className="annex-list">
        {PLACES.map((place) => {
          const own = annexes?.find((a) => a.place === place), now = stats?.find((a) => a.id === own?.id), hint = t(own ? 'annex.show' : `annex.add.${place}`, { name: t(`annex.${place}`) });
          return (
            <button key={place} type="button" className="annex-item" aria-pressed={own !== undefined} aria-current={selection.type === 'annex' && selection.id === own?.id ? true : undefined} title={hint} aria-label={hint}
              onClick={() => (own ? select({ type: 'annex', id: own.id }) : addAnnex(place))}>
              <AnnexIcon place={place} /><span>{t(`annex.short.${place}`)}</span><i>{own ? (now ? `${now.tempC.toFixed(1).replace('.', ',')}°` : '✓') : '+'}</i>
            </button>
          );
        })}
      </div>
    </section>
  );
}
