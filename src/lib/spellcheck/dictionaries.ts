/**
 * Raw Hunspell dictionary sources bundled with the app (see NOTICE.md in the
 * same folder as the files). Imported as strings so the engine can hand them
 * to WASM without any network request.
 */
import ptAff from "../../assets/dictionaries/pt-PT.aff?raw";
import ptDic from "../../assets/dictionaries/pt-PT.dic?raw";
import enAff from "../../assets/dictionaries/en.aff?raw";
import enDic from "../../assets/dictionaries/en.dic?raw";
import type { DictionaryId } from "./types";

export interface DictionarySource {
  aff: string;
  dic: string;
}

export const DICTIONARY_SOURCES: Record<DictionaryId, DictionarySource> = {
  pt: { aff: ptAff, dic: ptDic },
  en: { aff: enAff, dic: enDic },
};
