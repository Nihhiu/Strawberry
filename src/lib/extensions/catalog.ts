/**
 * Catálogo de extensões de terceiros (M4): um JSON remoto lista extensões
 * instaláveis. Dois tipos de entrada:
 *
 * 1. REMOTA (transport "bridge" com endpoint): instala já — a bridge corre
 *    onde o endpoint diz (PC/VPS/LAN) e a app fala HTTP+token (M3). Nenhum
 *    ficheiro local é preciso.
 * 2. PACOTE (transport "sidecar" com packageUrl .zip ou packages por
 *    plataforma): o zip traz manifest.json + server.mjs/binário nativo; no
 *    desktop o núcleo extrai para `.strawberry-extensions/<id>/` e a extensão
 *    corre via stdio (M2). Sem pacote instalável, uma entrada sidecar é
 *    listada mas não instalável daqui (mostrada com o motivo — nunca finge
 *    que instala).
 *
 * Formato do catálogo (aceitamos os dois):
 *   - array de manifestos, ou
 *   - { "extensions": [ entrada, … ] }  (também aceita a chave "catalog")
 * Entrada = manifesto direto, ou invólucro:
 *   { "manifest": {…} | "<url do manifesto>", "packageUrl": "<url do .zip>" }
 * ou, para pacotes por plataforma (sidecars nativos):
 *   { "manifest": {…} | "<url>", "packages": {
 *       "windows-x64": { "url": "<url do .zip>", "sha256": "<hex>" }, … } }
 * (packageUrl também aceita o alias "zip"; packages aceita url/packageUrl/zip
 * e sha256/packageSha256. URLs relativas são resolvidas contra a URL do
 * catálogo.) A entrada antiga packageUrl continua válida para todas as
 * plataformas; quando existe `packages`, só se usa o pacote da plataforma
 * atual — nunca se instala um binário de outra arquitetura.
 *
 * Sem segredos: o catálogo/manifesto nunca carrega tokens (política de
 * manifest.ts) — tokens de bridges remotas continuam só em memória (M3a).
 * Lógica pura (fetch injetável) para ser testável em Node.
 */
import { validateManifest, type ExtensionManifest } from "./manifest.ts";

/** Catálogo oficial das extensões Strawberry (repo público separado). */
export const OFFICIAL_CATALOG_URL =
  "https://raw.githubusercontent.com/Nihhiu/strawberry-extensions/main/catalog.json";

const CATALOG_URL_STORAGE_KEY = "strawberry.catalog.url";

/** URL do catálogo guardada pelo utilizador, ou o catálogo oficial. */
export function loadCatalogUrl(): string {
  try {
    const saved = globalThis.localStorage?.getItem(CATALOG_URL_STORAGE_KEY)?.trim();
    if (saved) return saved;
  } catch {
    /* localStorage indisponível (ex.: Node/testes) */
  }
  return OFFICIAL_CATALOG_URL;
}

/** Guarda a URL do catálogo escolhida pelo utilizador (best-effort). */
export function saveCatalogUrl(url: string): void {
  try {
    const clean = url.trim();
    if (clean) globalThis.localStorage?.setItem(CATALOG_URL_STORAGE_KEY, clean);
  } catch {
    /* localStorage indisponível */
  }
}

/** Normaliza uma hash SHA-256 (hex, com ou sem prefixo `sha256:`). */
export function normalizeSha256(value: string): string | undefined {
  const match = value.trim().match(/^(?:sha256:)?([0-9a-f]{64})$/i);
  return match ? match[1].toLowerCase() : undefined;
}

/** SHA-256 de bytes em hex minúsculo (Web Crypto; browser e Node 20+). */
export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const source = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const data = source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength) as ArrayBuffer;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compara versões estilo semver ("0.1.0" < "0.2.0"); prefixo `v` é aceite. */
export function compareVersions(a: string, b: string): number {
  const parse = (raw: string) => {
    const clean = raw.trim().replace(/^v/i, "");
    const [core, ...preParts] = clean.split("+")[0].split("-");
    const nums = core.split(".").map((part) => {
      const n = Number.parseInt(part, 10);
      return Number.isFinite(n) ? n : 0;
    });
    while (nums.length < 3) nums.push(0);
    return { nums: nums.slice(0, 3), pre: preParts.join("-") };
  };
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i++) {
    if (left.nums[i] !== right.nums[i]) return left.nums[i] < right.nums[i] ? -1 : 1;
  }
  if (!left.pre && right.pre) return 1;
  if (left.pre && !right.pre) return -1;
  if (left.pre === right.pre) return 0;
  return left.pre < right.pre ? -1 : 1;
}

/** Verdadeiro se `candidate` for uma versão mais recente que `current`. */
export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0;
}

export type CatalogInstallKind = "remote" | "package" | "unavailable";

/**
 * Plataformas suportadas pelas chaves de `packages` do catálogo.
 * `android-arm64` é o que o `host_target` Rust já devolve na APK; pacotes
 * sidecar não correm lá (ids nativos saltam o pacote — ver nativeProviders.ts),
 * mas a chave tem de normalizar/aceitar-se como alvo conhecido.
 */
export const HOST_TARGETS = [
  "windows-x64",
  "windows-arm64",
  "linux-x64",
  "linux-arm64",
  "macos-x64",
  "macos-arm64",
  "android-arm64",
] as const;
export type HostTarget = (typeof HOST_TARGETS)[number];

/** Normaliza "Windows_X64", "macos-arm64", etc.; undefined se desconhecida. */
export function normalizeHostTarget(raw: string): HostTarget | undefined {
  const clean = raw.trim().toLowerCase().replace(/[_\s]+/g, "-");
  return (HOST_TARGETS as readonly string[]).includes(clean) ? (clean as HostTarget) : undefined;
}

export interface CatalogPackage {
  /** URL absoluta do pacote .zip da plataforma. */
  url: string;
  /** SHA-256 esperado (hex minúsculo), quando declarado. */
  sha256?: string;
}

export interface CatalogEntry {
  manifest?: ExtensionManifest;
  /** URL do manifesto por resolver (fetchCatalog resolve; parseCatalog não). */
  manifestUrl?: string;
  /** URL (absoluta, já resolvida) do pacote .zip — formato antigo, todas as plataformas. */
  packageUrl?: string;
  /** SHA-256 esperado do pacote .zip (hex minúsculo), quando o catálogo o declara. */
  packageSha256?: string;
  /** Pacotes nativos por plataforma (catálogo multi-target). */
  packages?: Partial<Record<HostTarget, CatalogPackage>>;
  /** URL do catálogo de origem (para resolver relativos e mensagens). */
  sourceUrl: string;
  kind: CatalogInstallKind;
  /** Motivo honesto quando kind === "unavailable". */
  unavailableReason?: "sem-endpoint" | "requer-pacote";
}

/**
 * Escolhe o pacote instalável para `target`. Entradas antigas (só packageUrl)
 * funcionam em qualquer plataforma; entradas com `packages` nunca caem no
 * packageUrl antigo nem noutra arquitetura.
 */
export function selectCatalogPackage(
  entry: Pick<CatalogEntry, "packageUrl" | "packageSha256" | "packages">,
  target: HostTarget | undefined,
): CatalogPackage | undefined {
  const packages = entry.packages;
  if (packages && Object.keys(packages).length > 0) {
    return target ? packages[target] : undefined;
  }
  if (entry.packageUrl) return { url: entry.packageUrl, sha256: entry.packageSha256 };
  return undefined;
}

export interface CatalogParseResult {
  entries: CatalogEntry[];
  errors: string[];
}

type FetchLike = (
  input: string,
  init?: { method?: string; cache?: RequestCache },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

/**
 * Fetch por omissão do catálogo: nunca reutiliza a cache HTTP do WebView.
 * O GitHub Raw responde com `Cache-Control: max-age=300`; sem isto, abrir a
 * lista de extensões pouco depois de um lançamento mostra versões antigas
 * durante minutos. O parâmetro `_sb` também evita caches locais que ignorem
 * o `cache: "no-store"`; o fetch injetado (testes) recebe os URLs intactos.
 */
const noStoreFetch: FetchLike = (input, init) =>
  fetch(input, { ...init, cache: "no-store" }) as Promise<{
    ok: boolean;
    status: number;
    json(): Promise<unknown>;
  }>;

function freshCatalogUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return url;
    parsed.searchParams.set("_sb", Date.now().toString(36));
    return parsed.toString();
  } catch {
    return url;
  }
}

function str(obj: Record<string, unknown>, key: string): string {
  const v = obj[key];
  return typeof v === "string" ? v.trim() : "";
}

function classify(manifest: ExtensionManifest, hasPackage: boolean): CatalogInstallKind {
  if (manifest.transport === "bridge") return manifest.endpoint ? "remote" : "unavailable";
  return hasPackage ? "package" : "unavailable";
}

function unavailableReason(manifest: ExtensionManifest): CatalogEntry["unavailableReason"] {
  return manifest.transport === "bridge" ? "sem-endpoint" : "requer-pacote";
}

/** Resolve uma URL possivelmente relativa contra a URL do catálogo. */
export function resolveAgainst(url: string, base: string): string {
  try {
    return new URL(url, base).href;
  } catch {
    return url;
  }
}

function parsePackages(
  raw: unknown,
  index: number,
  sourceUrl: string,
  errors: string[],
): Partial<Record<HostTarget, CatalogPackage>> | null | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    errors.push(`Entrada ${index + 1}: packages tem de ser um objeto por plataforma.`);
    return null;
  }
  const packages: Partial<Record<HostTarget, CatalogPackage>> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const target = normalizeHostTarget(key);
    if (!target) {
      errors.push(`Entrada ${index + 1}: plataforma desconhecida em packages: "${key}".`);
      return null;
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      errors.push(`Entrada ${index + 1}: packages.${key} tem de ser um objeto { url, sha256? }.`);
      return null;
    }
    const pkg = value as Record<string, unknown>;
    const urlRaw = str(pkg, "url") || str(pkg, "packageUrl") || str(pkg, "zip");
    if (!urlRaw) {
      errors.push(`Entrada ${index + 1}: packages.${key} sem url do pacote.`);
      return null;
    }
    const shaRaw = str(pkg, "sha256") || str(pkg, "packageSha256");
    let sha256: string | undefined;
    if (shaRaw) {
      sha256 = normalizeSha256(shaRaw);
      if (!sha256) {
        errors.push(`Entrada ${index + 1}: packages.${key}.sha256 inválido (esperado hex SHA-256 de 64 caracteres).`);
        return null;
      }
    }
    packages[target] = { url: resolveAgainst(urlRaw, sourceUrl), sha256 };
  }
  if (Object.keys(packages).length === 0) {
    errors.push(`Entrada ${index + 1}: packages vazio.`);
    return null;
  }
  return packages;
}

function parseEntry(item: unknown, index: number, sourceUrl: string, errors: string[]): CatalogEntry | null {
  if (typeof item !== "object" || item === null) {
    errors.push(`Entrada ${index + 1} do catálogo não é um objeto.`);
    return null;
  }
  const obj = item as Record<string, unknown>;
  const hasWrapper = "manifest" in obj || "packageUrl" in obj || "zip" in obj || "packages" in obj;
  const packageRaw = str(obj, "packageUrl") || str(obj, "zip");
  const packageUrl = packageRaw ? resolveAgainst(packageRaw, sourceUrl) : undefined;
  const shaRaw = str(obj, "packageSha256") || str(obj, "sha256");
  let packageSha256: string | undefined;
  if (shaRaw) {
    packageSha256 = normalizeSha256(shaRaw);
    if (!packageSha256) {
      errors.push(`Entrada ${index + 1}: packageSha256 inválido (esperado hex SHA-256 de 64 caracteres).`);
      return null;
    }
  }
  const parsedPackages = parsePackages(obj.packages, index, sourceUrl, errors);
  if (parsedPackages === null) return null;
  const packages = parsedPackages;
  const hasPackage = Boolean(packageUrl) || Boolean(packages && Object.keys(packages).length > 0);

  if (hasWrapper && typeof obj.manifest === "string") {
    const manifestUrl = resolveAgainst(str(obj, "manifest"), sourceUrl);
    return {
      manifestUrl,
      packageUrl,
      packageSha256,
      packages,
      sourceUrl,
      kind: "package",
      unavailableReason: undefined,
    };
  }

  const rawManifest = hasWrapper ? obj.manifest : obj;
  const { manifest, errors: manifestErrors } = validateManifest(rawManifest);
  if (!manifest) {
    errors.push(`Entrada ${index + 1}: ${manifestErrors.join(" ")}`);
    return null;
  }
  const kind = classify(manifest, hasPackage);
  return {
    manifest,
    packageUrl,
    packageSha256,
    packages,
    sourceUrl,
    kind,
    unavailableReason: kind === "unavailable" ? unavailableReason(manifest) : undefined,
  };
}

/** Interpreta o JSON do catálogo (sem rede). Entradas com manifestUrl ficam por resolver. */
export function parseCatalog(raw: unknown, sourceUrl = ""): CatalogParseResult {
  const errors: string[] = [];
  let items: unknown[] | null = null;
  if (Array.isArray(raw)) {
    items = raw;
  } else if (typeof raw === "object" && raw !== null) {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.extensions)) items = obj.extensions;
    else if (Array.isArray(obj.catalog)) items = obj.catalog;
  }
  if (!items) {
    return { entries: [], errors: ["O catálogo tem de ser um array ou { extensions: [...] }."] };
  }

  const entries: CatalogEntry[] = [];
  items.forEach((item, i) => {
    const entry = parseEntry(item, i, sourceUrl, errors);
    if (entry) entries.push(entry);
  });

  // Dedup por id quando conhecido: a última entrada ganha (catálogo manda).
  const byId = new Map<string, CatalogEntry>();
  const anonymous: CatalogEntry[] = [];
  for (const e of entries) {
    if (e.manifest) byId.set(e.manifest.id, e);
    else anonymous.push(e);
  }
  return { entries: [...anonymous, ...byId.values()], errors };
}

/**
 * Vai buscar o catálogo a `url`, valida cada manifesto (incl. os referenciados
 * por URL) e classifica cada entrada para instalação. Lança Error("http-<status>")
 * em respostas não-2xx; JSON inválido propaga o erro de parse do fetch.
 */
export async function fetchCatalog(
  url: string,
  fetchImpl: FetchLike = noStoreFetch,
): Promise<CatalogParseResult> {
  const fresh = fetchImpl === noStoreFetch;
  const get = (target: string) =>
    fresh
      ? fetchImpl(freshCatalogUrl(target), { cache: "no-store" })
      : fetchImpl(target);
  const clean = url.trim();
  const res = await get(clean);
  if (!res.ok) throw new Error(`http-${res.status}`);
  const raw = await res.json();
  const { entries, errors } = parseCatalog(raw, clean);

  const resolved: CatalogEntry[] = [];
  for (const entry of entries) {
    if (!entry.manifestUrl) {
      resolved.push(entry);
      continue;
    }
    try {
      const mres = await get(entry.manifestUrl);
      if (!mres.ok) throw new Error(`http-${mres.status}`);
      const mraw = await mres.json();
      const { manifest, errors: mErrors } = validateManifest(mraw);
      if (!manifest) {
        errors.push(`Manifesto ${entry.manifestUrl}: ${mErrors.join(" ")}`);
        continue;
      }
      const hasPackage =
        Boolean(entry.packageUrl) ||
        Boolean(entry.packages && Object.keys(entry.packages).length > 0);
      const kind = classify(manifest, hasPackage);
      resolved.push({
        ...entry,
        manifest,
        kind,
        unavailableReason: kind === "unavailable" ? unavailableReason(manifest) : undefined,
      });
    } catch (err) {
      errors.push(
        `Não foi possível ler o manifesto ${entry.manifestUrl}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // Dedup final por id (resolveu URLs podem colidir com entradas diretas).
  const byId = new Map<string, CatalogEntry>();
  const out: CatalogEntry[] = [];
  for (const e of resolved) {
    if (!e.manifest) {
      out.push(e);
      continue;
    }
    const prev = byId.get(e.manifest.id);
    if (prev) out[out.indexOf(prev)] = e;
    else {
      byId.set(e.manifest.id, e);
      out.push(e);
    }
  }
  return { entries: out, errors };
}

/**
 * Atualizações disponíveis: entradas instaláveis do catálogo cuja versão é
 * mais recente que a versão instalada da mesma extensão. Devolve id → entry.
 */
export function findCatalogUpdates(
  entries: CatalogEntry[],
  installed: Array<{ manifest: { id: string; version: string } }>,
): Map<string, CatalogEntry> {
  const versions = new Map(installed.map((e) => [e.manifest.id, e.manifest.version]));
  const updates = new Map<string, CatalogEntry>();
  for (const entry of entries) {
    const manifest = entry.manifest;
    if (!manifest || entry.kind === "unavailable") continue;
    const current = versions.get(manifest.id);
    if (current && isNewerVersion(manifest.version, current)) {
      updates.set(manifest.id, entry);
    }
  }
  return updates;
}
