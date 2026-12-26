import { validateManifest, type InstalledExtension } from "./manifest.ts";

export interface RefreshedManifests {
  extensions: InstalledExtension[];
  changed: boolean;
  errors: string[];
}

/**
 * Substitui os manifestos instalados pelos que estão na pasta local da
 * extensão (lidos no arranque pelo núcleo). Permite que campos novos, como
 * `formatting` ou `capabilities`, passem a valer sem reinstalar o pacote.
 * Manifestos ausentes/inválidos mantêm o snapshot anterior; `localBridgeDir`
 * do registo instalado nunca é perdido.
 */
export function applyRefreshedExtensionManifests(
  installed: InstalledExtension[],
  diskById: Record<string, unknown | undefined>,
): RefreshedManifests {
  const errors: string[] = [];
  let changed = false;
  const extensions = installed.map((entry) => {
    const id = entry.manifest.id;
    const raw = diskById[id];
    if (raw === undefined) return entry;
    const { manifest, errors: validationErrors } = validateManifest(raw);
    if (!manifest) {
      errors.push(`${id}: ${validationErrors.join(" ")}`);
      return entry;
    }
    if (manifest.id !== id) {
      errors.push(`${id}: manifesto em disco declara outro id (${manifest.id}).`);
      return entry;
    }
    const nextManifest = {
      ...manifest,
      localBridgeDir: entry.manifest.localBridgeDir ?? manifest.localBridgeDir,
    };
    if (JSON.stringify(nextManifest) === JSON.stringify(entry.manifest)) return entry;
    changed = true;
    return { manifest: nextManifest };
  });
  return { extensions: changed ? extensions : installed, changed, errors };
}
