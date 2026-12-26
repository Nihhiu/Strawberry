/**
 * Raw Hunspell dictionary sources bundled with the app (see NOTICE.md in the
 * same folder as the files). Imported lazily per language so only the active
 * dictionary chunks are fetched and parsed.
 */
import type { DictionaryId } from "./types";

export interface DictionarySource {
  aff: string;
  dic: string;
}

const DICTIONARY_LOADERS: Record<DictionaryId, () => Promise<DictionarySource>> = {
  pt: async () => {
    const [aff, dic] = await Promise.all([
      import("../../assets/dictionaries/pt-PT.aff?raw"),
      import("../../assets/dictionaries/pt-PT.dic?raw"),
    ]);
    return { aff: aff.default, dic: dic.default };
  },
  en: async () => {
    const [aff, dic] = await Promise.all([
      import("../../assets/dictionaries/en.aff?raw"),
      import("../../assets/dictionaries/en.dic?raw"),
    ]);
    return { aff: aff.default, dic: dic.default };
  },
};

/** Load one language's raw aff/dic pair on demand. */
export function loadDictionarySource(id: DictionaryId): Promise<DictionarySource> {
  return DICTIONARY_LOADERS[id]();
}
