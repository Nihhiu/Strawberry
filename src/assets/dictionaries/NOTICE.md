# Third-party spell-check dictionaries — notices

Strawberry does not bundle dictionary content in the application build. Each
dictionary is downloaded on demand from jsDelivr
(`https://cdn.jsdelivr.net/npm/<package>@<version>/index.aff` and `index.dic`),
then cached locally in IndexedDB so later runs work offline. Packages are pinned
to the exact versions below (from `wooorm/dictionaries`, which repackages the
upstream Hunspell dictionaries). Full licence texts live in `licenses/`.

| Package @ version | Source | Licence |
| --- | --- | --- |
| `dictionary-pt-pt@2.0.0` (`index.aff`, `index.dic`) | Portuguese (Portugal) Hunspell dictionary, © 2006–2009 José João de Almeida, Rui Vilela, Alberto Simões (Dep. Informática, Universidade do Minho). | GPL-2.0 OR LGPL-2.1 OR MPL-1.1 (`licenses/pt-PT.LICENSE`) |
| `dictionary-en@4.0.0` (`index.aff`, `index.dic`) | en_US Hunspell Dictionary v2020.12.07, derived from wordlist.sourceforge.net (SCOWL). | MIT AND BSD (`licenses/en.LICENSE`) |
| `dictionary-es@4.0.0` (`index.aff`, `index.dic`) | Spanish Hunspell dictionary, generated from `sbosio/rla-es`. | GPL-3.0 OR LGPL-3.0 OR MPL-1.1 (`licenses/es.LICENSE`) |
| `dictionary-fr@3.0.0` (`index.aff`, `index.dic`) | French Hunspell dictionary, generated from `grammalecte.net`. | MPL-2.0 (`licenses/fr.LICENSE`) |
| `dictionary-de@3.0.0` (`index.aff`, `index.dic`) | German Hunspell dictionary, generated from `j3e.de`. | GPL-2.0 OR GPL-3.0 (`licenses/de.LICENSE`) |
| `dictionary-it@2.0.0` (`index.aff`, `index.dic`) | Italian Hunspell dictionary, generated from `plio.it`. | GPL-3.0 (`licenses/it.LICENSE`) |
| `dictionary-nl@2.0.0` (`index.aff`, `index.dic`) | Dutch Hunspell dictionary, generated from `OpenTaal/opentaal-hunspell`. | BSD-3-Clause OR CC-BY-3.0 (`licenses/nl.LICENSE`) |
| `dictionary-pl@2.0.0` (`index.aff`, `index.dic`) | Polish Hunspell dictionary, generated from `extensions.openoffice.org`. | GPL-3.0 OR LGPL-3.0 OR MPL-2.0 (`licenses/pl.LICENSE`) |
| `hunspell-wasm` (npm `hunspell-wasm@0.3.0`, `wasm/hunspell.wasm`) | WebAssembly port of Hunspell by Rotem Dan. Bundled with the app. | LGPL-2.0 OR GPL-2.0 OR MPL-1.1 (`licenses/hunspell-wasm.COPYING*`) |

Dictionary packages/versions are declared in `src/lib/spellcheck/dictionaries.ts`.
