# Traduções (locales)

Cada idioma da interface vive num JSON plano em `src/locales/<código>.json`, com chaves iguais às
de `pt.json` (idioma de origem). `pt.json` e `en.json` são carregados em `src/lib/i18n.ts`; chaves
em falta num idioma novo usam o inglês e depois o português como fallback, por isso um ficheiro
pode ser traduzido aos poucos.

## Adicionar ou editar um idioma

1. Edita o JSON desse idioma (ou cria `src/locales/<código>.json` copiando `en.json`).
2. Importa o JSON em `src/lib/i18n.ts` e adiciona-o ao objeto `dictionaries`.
3. Regista o idioma em `src/lib/languages.ts` (`id`, nome nativo, código, locale Intl e `htmlLang`).

O seletor de idioma, a validação do idioma guardado no perfil, o atributo `lang` do documento e
os formatadores de datas/horas passam a incluir o novo idioma automaticamente. Não é preciso
carregar traduções da internet em runtime: os ficheiros são incluídos no build.
