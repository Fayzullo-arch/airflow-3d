import editor from '../../config/editor.json';
import type { CatalogItem, Opening, WindowChambers } from '../contracts';
import data from './catalog.json';

export const catalog = data as CatalogItem[];

export function catalogItem(id: string | undefined): CatalogItem | undefined {
  return id ? catalog.find((item) => item.id === id) : undefined;
}

// Window depth -> profile: the deeper it is, the more chambers and the narrower the joint (last step = airtight)
export interface WindowProfile { chambers: WindowChambers; glazing: Opening['glazing'] }
const steps = editor.windowSteps as (WindowProfile & { fromM: number })[], EPS = 1e-6;
export const windowTightM = steps[steps.length - 1].fromM;
export function windowFor(depthM: number): WindowProfile {
  const { chambers, glazing } = steps.reduce((held, step) => (depthM >= step.fromM - EPS ? step : held), steps[0]);
  return { chambers, glazing };
}
