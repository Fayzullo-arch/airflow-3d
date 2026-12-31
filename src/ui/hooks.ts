import { createContext, useContext, useSyncExternalStore } from 'react';
import type { UiActions, UiBridge, UiState } from '../contracts';

export const BridgeContext = createContext<UiBridge | null>(null);

function useBridge(): UiBridge {
  const bridge = useContext(BridgeContext);
  if (!bridge) throw new Error('UiBridge is missing');
  return bridge;
}

export function useUiState<T>(selector: (state: UiState) => T): T {
  const bridge = useBridge();
  const read = () => selector(bridge.getState());
  return useSyncExternalStore(bridge.subscribe, read, read);
}

export function useActions(): UiActions {
  return useBridge().actions;
}
