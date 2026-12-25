# Bundled dictionaries — third-party notices

Strawberry ships these spell-checking dictionaries offline with the app. They are
loaded by `hunspell-wasm` (Hunspell compiled to WebAssembly). Full licence texts
live in `licenses/`.

| File | Source | Licence |
| --- | --- | --- |
| `pt-PT.aff`, `pt-PT.dic` | Portuguese (Portugal) Hunspell dictionary, © 2006–2009 José João de Almeida, Rui Vilela, Alberto Simões (Dep. Informática, Universidade do Minho). Packaged as `dictionary-pt-pt`. | GPL-2.0 OR LGPL-2.1 OR MPL-1.1 (`licenses/pt-PT.LICENSE`) |
| `en.aff`, `en.dic` | en_US Hunspell Dictionary v2020.12.07, derived from wordlist.sourceforge.net (SCOWL), packaged by `dictionary-en` from `wooorm/dictionaries`. | MIT AND BSD (`licenses/en.LICENSE`) |
| `hunspell-wasm` (npm `hunspell-wasm@0.3.0`, `wasm/hunspell.wasm`) | WebAssembly port of Hunspell by Rotem Dan. | LGPL-2.0 OR GPL-2.0 OR MPL-1.1 (`licenses/hunspell-wasm.COPYING*`) |

No dictionary content is fetched at runtime; the files above are bundled into the
application build.
