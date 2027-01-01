import { useSyncExternalStore } from 'react';
import editor from '../../../config/editor.json';

// Narrow or low screen: the panels do not fit beside the 3D view
const list = () => window.matchMedia(editor.phone.query);
const subscribe = (fn: () => void) => { const m = list(); m.addEventListener('change', fn); return () => m.removeEventListener('change', fn); };

export const usePhone = (): boolean => useSyncExternalStore(subscribe, () => list().matches);
export const isLow = (): boolean => window.matchMedia(editor.phone.lowQuery).matches;
