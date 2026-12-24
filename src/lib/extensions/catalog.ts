/**
 * Catálogo de extensões de terceiros (M4): um JSON remoto lista extensões
 * instaláveis. Dois tipos de entrada:
 *
 * 1. REMOTA (transport "bridge" com endpoint): instala já — a bridge corre
 *    onde o endpoint diz (PC/VPS/LAN) e a app fala HTTP+token (M3). Nenhum
 *    ficheiro local é preciso.
 * 2. PACOTE (transport "sidecar" com packageUrl .zip): o zip traz
 *    manifest.json + server.mjs; no desktop o núcleo extrai para
 *    `.strawberry-extensions/<id>/` e a extensão corre via stdio (M2).
 *    Sem packageUrl, uma entrada sidecar é listada mas não instalável daqui
 *    (mostrada com o motivo — nunca finge que instala).
 *
 * Formato do catálogo (aceitamos os dois):
 *   - array de manifestos, ou
 *   - { "extensions": [ entrada, … ] }  (também aceita a chave "catalog")
 * Entrada = manifesto direto, ou invólucro:
 *   { "manifest": {…} | "<url do manifesto>", "packageUrl": "<url do .zip>" }
 * (packageUrl também aceita o alias "zip". URLs relativas são resolvidas
 * contra a URL do catálogo.)
 *
 * Sem segredos: o catálogo/manifesto nunca carrega tokens (política de
 * manifest.ts) — tokens de bridges remotas continuam só em memória (M3a).
 * Lógica pura (fetch injetável) para ser testável em Node.
 */
import { validateManifest, type ExtensionManifest } from "./manifest.ts";

export type CatalogInstallKind = "remote" | "package" | "unavailable";

export interface CatalogEntry {
  manifest?: ExtensionManifest;
  /** URL do manifesto por resolver (fetchCatalog resolve; parseCatalog não). */
  manifestUrl?: string;
  /** URL (absoluta, já resolvida) do pacote .zip — só para sidecars. */
  packageUrl?: string;
  /** URL do catálogo de origem (para resolver relativos e mensagens). */
  sourceUrl: string;
  kind: CatalogInstallKind;
  /** Motivo honesto quando kind === "unavailable". */
  unavailableReason?: "sem-endpoint" | "requer-pacote";
}

export interface CatalogParseResult {
  entries: CatalogEntry[];
  errors: string[];
}

type FetchLike = (input: string, init?: { method?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

function str(obj: Record<string, unknown>, key: string): string {
  const v = obj[key];
  return typeof v === "string" ? v.trim() : "";
}

function classify(manifest: ExtensionManifest, packageUrl?: string): CatalogInstallKind {
  if (manifest.transport === "bridge") return manifest.endpoint ? "remote" : "unavailable";
  return packageUrl ? "package" : "unavailable";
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

function parseEntry(item: unknown, index: number, sourceUrl: string, errors: string[]): CatalogEntry | null {
  if (typeof item !== "object" || item === null) {
    errors.push(`Entrada ${index + 1} do catálogo não é um objeto.`);
    return null;
  }
  const obj = item as Record<string, unknown>;
  const hasWrapper = "manifest" in obj || "packageUrl" in obj || "zip" in obj;
  const packageRaw = str(obj, "packageUrl") || str(obj, "zip");
  const packageUrl = packageRaw ? resolveAgainst(packageRaw, sourceUrl) : undefined;

  if (hasWrapper && typeof obj.manifest === "string") {
    const manifestUrl = resolveAgainst(str(obj, "manifest"), sourceUrl);
    return { manifestUrl, packageUrl, sourceUrl, kind: "package", unavailableReason: undefined };
  }

  const rawManifest = hasWrapper ? obj.manifest : obj;
  const { manifest, errors: manifestErrors } = validateManifest(rawManifest);
  if (!manifest) {
    errors.push(`Entrada ${index + 1}: ${manifestErrors.join(" ")}`);
    return null;
  }
  const kind = classify(manifest, packageUrl);
  return {
    manifest,
    packageUrl,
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
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<CatalogParseResult> {
  const clean = url.trim();
  const res = await fetchImpl(clean);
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
      const mres = await fetchImpl(entry.manifestUrl);
      if (!mres.ok) throw new Error(`http-${mres.status}`);
      const mraw = await mres.json();
      const { manifest, errors: mErrors } = validateManifest(mraw);
      if (!manifest) {
        errors.push(`Manifesto ${entry.manifestUrl}: ${mErrors.join(" ")}`);
        continue;
      }
      const kind = classify(manifest, entry.packageUrl);
      resolved.push({
        ...entry,
        manifest,
        kind: kind === "unavailable" && entry.packageUrl ? "package" : kind,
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
