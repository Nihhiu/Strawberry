type SettingsTabListener = (tab: string) => void;

let pendingTab: string | null = null;
const listeners = new Set<SettingsTabListener>();

/** Pede ao diálogo de Settings para abrir num separador (ex.: "performance"). */
export function requestSettingsTab(tab: string) {
  pendingTab = tab;
  for (const listener of listeners) listener(tab);
}

export function consumeSettingsTab(): string | null {
  const tab = pendingTab;
  pendingTab = null;
  return tab;
}

export function subscribeSettingsTab(listener: SettingsTabListener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
