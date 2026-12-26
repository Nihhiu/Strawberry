/**
 * Verificação de atualizações da app (tab Sobre): consulta a release mais
 * recente do repositório público no GitHub e compara com a versão instalada.
 * Sem updater embutido — quando há versão nova, a UI aponta para a página da
 * release. Lógica pura (fetch injetável) para ser testável em Node, como em
 * extensions/catalog.ts.
 */
import { isNewerVersion } from "./extensions/catalog.ts";

/** Endpoint da release mais recente (exclui drafts/prereleases; 404 se não houver nenhuma). */
export const LATEST_RELEASE_URL =
  "https://api.github.com/repos/Nihhiu/Strawberry/releases/latest";

const RELEASES_PAGE_URL = "https://github.com/Nihhiu/Strawberry/releases";

export interface LatestRelease {
  /** Versão sem o prefixo `v` da tag (ex.: "0.2.0"). */
  version: string;
  /** URL pública da release (html_url), ou a página de releases como reserva. */
  url: string;
}

export type AppUpdateCheck =
  | { kind: "update-available"; version: string; url: string }
  | { kind: "up-to-date"; version: string }
  | { kind: "no-releases" };

type FetchLike = (
  input: string,
  init?: { headers?: Record<string, string> },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Interpreta a resposta de /releases/latest (sem rede). */
export function parseLatestRelease(raw: unknown): LatestRelease | null {
  if (typeof raw !== "object" || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.draft === true) return null;
  const tag = typeof obj.tag_name === "string" ? obj.tag_name.trim().replace(/^v/i, "") : "";
  if (!tag) return null;
  const url =
    typeof obj.html_url === "string" && obj.html_url.startsWith("https://")
      ? obj.html_url
      : RELEASES_PAGE_URL;
  return { version: tag, url };
}

/**
 * Vai buscar a release mais recente. Devolve null quando ainda não existe
 * nenhuma release pública (404 do GitHub); lança Error("http-<status>")
 * noutras respostas não-2xx.
 */
export async function fetchLatestRelease(
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<LatestRelease | null> {
  const res = await fetchImpl(LATEST_RELEASE_URL, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`http-${res.status}`);
  return parseLatestRelease(await res.json());
}

/** Compara a release mais recente com `currentVersion`. */
export async function checkForAppUpdate(
  currentVersion: string,
  fetchImpl?: FetchLike,
): Promise<AppUpdateCheck> {
  const latest = await fetchLatestRelease(fetchImpl);
  if (!latest) return { kind: "no-releases" };
  if (isNewerVersion(latest.version, currentVersion)) {
    return { kind: "update-available", version: latest.version, url: latest.url };
  }
  return { kind: "up-to-date", version: latest.version };
}
