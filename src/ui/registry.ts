import type { ComponentType } from 'react';

export interface PanelDef {
  id: string;
  titleKey: string;
  side: 'left' | 'right';
  order: number;
  Component: ComponentType;
}

const panels = new Map<string, PanelDef>();

export function registerPanel(def: PanelDef): void {
  panels.set(def.id, def);
}

export function getPanels(side: PanelDef['side']): PanelDef[] {
  return [...panels.values()].filter((p) => p.side === side).sort((a, b) => a.order - b.order);
}

let pending: string | null = null;
const listeners = new Set<(panel: string) => void>();

export function revealSection(panel: string, section: string): void {
  pending = section;
  listeners.forEach((fn) => fn(panel));
}

export function onReveal(fn: (panel: string) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function takeReveal(section: string): boolean {
  if (pending !== section) return false;
  pending = null;
  return true;
}
