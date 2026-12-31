import type { Project, UiState } from '../contracts';
import { validateProject } from '../geometry/objects';
import { dec, getLang, t } from '../i18n';

interface WritableLike { write(data: string): Promise<void>; close(): Promise<void> }
interface HandleLike { createWritable(): Promise<WritableLike>; getFile(): Promise<File> }
interface PickerOptions { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] }
interface PickerWindow {
  showSaveFilePicker?(options: PickerOptions): Promise<HandleLike>;
  showOpenFilePicker?(options: PickerOptions): Promise<HandleLike[]>;
}
export interface FileIo { save(name: string, text: string): Promise<unknown>; open(): Promise<string> }

const EXT = '.airflow';
const types = [{ description: 'AirFlow 3D', accept: { 'application/json': [EXT] } }];
const pickers = (): PickerWindow => window as unknown as PickerWindow;

export function fileApiSupport(): { save: boolean; open: boolean } {
  return { save: typeof pickers().showSaveFilePicker === 'function', open: typeof pickers().showOpenFilePicker === 'function' };
}

export async function saveText(name: string, text: string): Promise<'picker' | 'download'> {
  const save = pickers().showSaveFilePicker;
  if (save) {
    const handle = await save.call(window, { suggestedName: name, types });
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
    return 'picker';
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
  return 'download';
}

export async function openText(): Promise<{ via: 'picker' | 'input'; text: string }> {
  const open = pickers().showOpenFilePicker;
  if (open) {
    const [handle] = await open.call(window, { types });
    return { via: 'picker', text: await (await handle.getFile()).text() };
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = EXT;
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void file.text().then((text) => resolve({ via: 'input', text }));
      else reject(new DOMException('no file chosen', 'AbortError'));
    };
    input.click();
  });
}

export function saveBlob(name: string, blob: Blob): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// Excel splits "a;2,5" in Uzbek and Russian Windows, "a,2.5" in English
function csv(...cells: string[]): string {
  const sep = getLang() === 'en' ? ',' : ';';
  return cells.map((cell) => (cell.includes(sep) || cell.includes('"') ? `"${cell.replace(/"/g, '""')}"` : cell)).join(sep);
}

function airRows({ stats: { air }, project }: UiState): string[] {
  const row = (name: string, value: number, digits: number, unit: string) => csv(name, dec(value, digits), unit), people = project.objects.filter((o) => o.kind === 'person');
  return air ? [
    row(t('report.co2Max'), air.co2MaxPpm, 0, 'ppm'), row(t('report.co2Mean'), air.co2MeanPpm, 0, 'ppm'), row(t('report.o2Min'), air.o2MinPct, 2, '%'), row(t('report.ageMax'), air.ageMaxMin, 0, t('unit.min')), row(t('report.ageMean'), air.ageMeanMin, 0, t('unit.min')),
    ...air.people.map((p) => row(t('report.person', { n: people.findIndex((o) => o.id === p.id) + 1 }), p.co2Ppm, 0, 'ppm')),
  ] : [];
}

export function reportCsv(state: UiState): string {
  const { stats, project } = state, num = (v: number, digits = 2) => dec(v, digits);
  const row = (key: string, value: string, unit = '') => csv(t(key), value, unit);
  const lines = [
    csv(t('report.title')), csv(t('report.disclaimer')), '',
    t('report.summary'),
    row('report.simTime', num(stats.simTimeS, 0), t('unit.s')),
    row('report.quality', t(`quality.${stats.quality}`)),
    row('status.cells', String(stats.cells)),
    row('env.outdoor', num(project.env.outdoorTempC, 1), t('unit.c')),
    row('report.meanT', num(stats.meanTempC), t('unit.c')),
    row('report.minT', num(stats.minTempC), t('unit.c')),
    row('report.maxT', num(stats.maxTempC), t('unit.c')),
    row('report.ach', num(stats.ach), t('unit.ach')),
    row('dust.mean', num(stats.meanPm25), t('unit.ugm3')),
    row('dust.breath', num(stats.breathZonePm25), t('unit.ugm3')),
    row('dust.settle', num(stats.settleRateMgM2h, 4), t('unit.mgm2h')),
    ...(stats.air ? airRows(state) : []),
    '', t('report.series'), csv(t('report.colTime'), t('report.colTemp'), t('report.colPm')),
    ...state.history.map((p) => csv(num(p.t, 1), num(p.tempC), num(p.pm25))),
  ];
  return `﻿${lines.join('\r\n')}\r\n`;
}

export const browserFiles: FileIo = { save: saveText, open: async () => (await openText()).text };
export const isAbort = (error: unknown): boolean => error instanceof Error && error.name === 'AbortError';
export const serialize = (project: Project): string => JSON.stringify(project, null, 1);

export function parseProject(text: string): Project {
  const data = JSON.parse(text) as Project;
  const ok = data?.version === 2 && typeof data.room === 'object' && data.room !== null && typeof data.env === 'object'
    && [data.openings, data.heaters, data.objects].every(Array.isArray);
  if (!ok || validateProject(data)) throw new Error('invalid project file');
  return data;
}
