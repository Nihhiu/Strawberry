import { ALL_CAPABILITIES, type Capability } from "../providers/types.ts";
import {
  isTextFormat,
  isValidFormatEscape,
  isValidFormatRule,
  TEXT_FORMATS,
  type FormatRule,
  type TextFormat,
  type TextFormatting,
  type TextFormattingRules,
} from "../formatting.ts";

/**
 * Manifesto de extensão Strawberry (`.strawberry-extension`).
 *
 * Uma extensão declara: quem é, como fala connosco (bridge HTTP/SSE ou
 * sidecar executado pelo core), que capabilities expõe e que
 * permissões pede. A validação aqui é a primeira barreira — a UI pede
 * confirmação explícita destas permissões antes de ativar.
 */

export type ExtensionTransport = "bridge" | "sidecar";
export type ExtensionAuthType = "none" | "apiKey" | "oauth2" | "qr" | "cookies" | "usernamePassword";
/** Tipo de extensão: providers criam contas/servidores; theme/ui ficam para o futuro. */
export type ExtensionKind = "provider" | "theme" | "ui";

const AUTH_TYPES: ExtensionAuthType[] = ["none", "apiKey", "oauth2", "qr", "cookies", "usernamePassword"];
const EXTENSION_KINDS: ExtensionKind[] = ["provider", "theme", "ui"];
const DEFAULT_ENDPOINT = "http://127.0.0.1:8787";

export interface AuthField {
  key: string;
  label: string;
  secret?: boolean;
  placeholder?: string;
}

/**
 * Descritor genérico de login web (ex.: abrir a página de login numa janela
 * própria e recolher os cookies de sessão aí definidos). Os valores concretos
 * (URL, domínios, nomes de cookies) vivem no manifesto de cada extensão;
 * a app só conhece esta forma. Independente de `auth.type`.
 */
export interface WebLoginDescriptor {
  /** URL de login; https apenas, URL válida. */
  url: string;
  /** Hostnames sem esquema/path/porta/espaços. */
  domains: string[];
  /** Nomes de cookies (token válido). */
  cookies: string[];
}

export interface ExtensionManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  /** Ausente = "provider" (extensão que disponibiliza contas/servidor). */
  kind?: ExtensionKind;
  platform: {
    name: string;
    color: string;
    /**
     * Logotipo incluído na extensão: caminho relativo (ex.: "icon.svg") ou
     * data URL / URL https para catálogos remotos. Sem isto a UI usa um
     * círculo na cor da plataforma com as iniciais.
     */
    icon?: string;
  };
  transport: ExtensionTransport;
  /**
   * URL base HTTP. Bridge externa: é o único transporte. Sidecar gerido:
   * usado só no browser/dev (hub); no desktop o núcleo fala stdio (M2).
   */
  endpoint?: string;
  /**
   * Pasta (relativa à pasta de dados da app) com o `server.mjs` da bridge
   * local que o núcleo pode arrancar/parar. Normalmente preenchida pelo
   * importador (`import_extension_files` → `.strawberry-extensions/<id>`).
   * Ausente = bridge gerida externamente (a app apenas liga ao `endpoint`).
   */
  localBridgeDir?: string;
  entrypoint?: string;
  capabilities: Capability[];
  auth: { type: ExtensionAuthType; fields: AuthField[]; webLogin?: WebLoginDescriptor };
  permissions: string[];
  /** Versão do protocolo bridge (ex.: "bridge/1.1" com fluxo de login /auth/*). */
  protocol?: string;
  /**
   * Onde a bridge guarda a sua sessão local (fora da app). Mostrado na
   * confirmação de remoção: a app não apaga esta pasta (Fase Rust fá-lo-á).
   */
  sessionDirHint?: string;
  /**
   * Limites de conteúdo aceites pela bridge, em bytes. Hoje só imagens:
   * acima de `limits.imageBytes` a app comprime a imagem antes do envio.
   * Ausente = default da app (10 MiB); a bridge continua a validar o
   * tamanho final (pode rejeitar; o erro aparece na bolha falhada).
   */
  limits?: { imageBytes?: number; mediaBytes?: number; inlineMediaBytes?: number };
  /**
   * Sintaxe de formatação suportada pela plataforma (ex.: WhatsApp usa
   * `*negrito*`, Signal usa `**negrito**`). Opcional: extensões sem este
   * campo continuam a funcionar e a app não mostra ações de formatação.
   * O texto enviado/recebido pela bridge continua a ser uma string simples;
   * a bridge traduz entre esta sintaxe declarada e o formato nativo.
   */
  formatting?: TextFormatting;
}

const ID_RE = /^[a-z0-9][a-z0-9.-]+$/i;
/** Hostname simples para `auth.webLogin.domains`: letras/dígitos/ponto/hífen. */
const WEBLOGIN_HOSTNAME_RE = /^[a-z0-9.-]+$/i;
/** Nome de cookie (token) para `auth.webLogin.cookies`. */
const WEBLOGIN_COOKIE_RE = /^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/;

export function validateManifest(raw: unknown): { manifest: ExtensionManifest | null; errors: string[] } {
  const errors: string[] = [];
  if (typeof raw !== "object" || raw === null) {
    return { manifest: null, errors: ["O manifesto tem de ser um objeto JSON."] };
  }
  const m = raw as Record<string, unknown>;
  const str = (k: string) => (typeof m[k] === "string" ? (m[k] as string) : "");

  if (!ID_RE.test(str("id"))) errors.push("id em falta ou inválido (ex.: com.exemplo.whatsapp).");
  if (!str("name")) errors.push("name em falta.");
  if (!str("version")) errors.push("version em falta.");
  const transport = str("transport") || "bridge";
  if (transport !== "bridge" && transport !== "sidecar") errors.push("transport tem de ser 'bridge' ou 'sidecar'.");

  const platform = (typeof m.platform === "object" && m.platform !== null ? m.platform : {}) as Record<string, unknown>;
  const platformName = typeof platform.name === "string" && platform.name ? platform.name : "";
  if (!platformName) errors.push("platform.name em falta.");
  if (m.kind !== undefined && !EXTENSION_KINDS.includes(m.kind as ExtensionKind)) {
    errors.push("kind inválido (provider|theme|ui).");
  }
  let platformIcon: string | undefined;
  if (platform.icon !== undefined) {
    if (typeof platform.icon !== "string") {
      errors.push("platform.icon tem de ser texto (ex.: \"icon.svg\").");
    } else {
      const icon = platform.icon.trim();
      if (icon.length > 200_000) {
        errors.push("platform.icon demasiado grande (máx. 200 KB).");
      } else if (icon) {
        const isData = /^data:image\/(svg\+xml|png|jpeg|webp);base64,/i.test(icon);
        const isHttp = /^https?:\/\//i.test(icon);
        const isRelativeFile = /^[a-z0-9][a-z0-9._-]*\.(svg|png|jpe?g|webp)$/i.test(icon) && !icon.includes("..");
        if (!isData && !isHttp && !isRelativeFile) {
          errors.push("platform.icon inválido (icon.svg/png ou data URL de imagem).");
        } else {
          platformIcon = icon;
        }
      }
    }
  }

  const capsRaw = Array.isArray(m.capabilities) ? (m.capabilities as unknown[]) : [];
  const capabilities = capsRaw.filter((c): c is Capability =>
    typeof c === "string" && (ALL_CAPABILITIES as string[]).includes(c),
  );
  if (capabilities.length === 0) errors.push("capabilities vazia ou inválida.");
  if (capsRaw.length !== capabilities.length) errors.push("capabilities contém valores desconhecidos.");

  const authRaw = (typeof m.auth === "object" && m.auth !== null ? m.auth : {}) as Record<string, unknown>;
  const authType = (typeof authRaw.type === "string" ? authRaw.type : "none") as ExtensionAuthType;
  if (!AUTH_TYPES.includes(authType)) errors.push("auth.type inválido (none|apiKey|oauth2|qr|cookies|usernamePassword).");
  const authFields = Array.isArray(authRaw.fields)
    ? (authRaw.fields as unknown[]).filter(
        (f): f is AuthField =>
          typeof f === "object" && f !== null &&
          typeof (f as AuthField).key === "string" && typeof (f as AuthField).label === "string",
      )
    : [];

  // auth.webLogin (opcional e independente de auth.type): descritor genérico
  // de login web. Regra simples de hostname: após trim, só [a-z0-9.-], sem
  // "..", sem começar/terminar com "."/"-" e nenhum rótulo a começar/terminar
  // com "-". Os domínios são guardados como vieram (só o trim acima; o
  // matching faz lowercase).
  let webLogin: WebLoginDescriptor | undefined;
  if (authRaw.webLogin !== undefined) {
    if (
      typeof authRaw.webLogin !== "object" ||
      authRaw.webLogin === null ||
      Array.isArray(authRaw.webLogin)
    ) {
      errors.push(
        'auth.webLogin tem de ser um objeto (ex.: { "url": "https://...", "domains": ["..."], "cookies": ["..."] }).',
      );
    } else {
      const webLoginRaw = authRaw.webLogin as Record<string, unknown>;
      for (const key of Object.keys(webLoginRaw)) {
        if (key !== "url" && key !== "domains" && key !== "cookies") {
          errors.push(`auth.webLogin.${key} não é um campo conhecido (url|domains|cookies).`);
        }
      }

      let webLoginUrl: string | undefined;
      const urlRaw = webLoginRaw.url;
      if (typeof urlRaw !== "string" || !urlRaw) {
        errors.push("auth.webLogin.url em falta ou inválida (https apenas).");
      } else if (urlRaw.length > 2048) {
        errors.push("auth.webLogin.url demasiado longa (máx. 2048 caracteres).");
      } else {
        try {
          const parsed = new URL(urlRaw);
          if (parsed.protocol !== "https:") {
            errors.push("auth.webLogin.url tem de ser https (protocolo https:).");
          } else {
            webLoginUrl = urlRaw;
          }
        } catch {
          errors.push("auth.webLogin.url inválida (ex.: https://...).");
        }
      }

      let webLoginDomains: string[] | undefined;
      const domainsRaw = webLoginRaw.domains;
      if (!Array.isArray(domainsRaw) || domainsRaw.length === 0) {
        errors.push("auth.webLogin.domains tem de ser uma lista não vazia de hostnames.");
      } else if (domainsRaw.length > 20) {
        errors.push("auth.webLogin.domains tem no máximo 20 entradas.");
      } else {
        const domains: string[] = [];
        let domainsValid = true;
        for (const entry of domainsRaw) {
          const hostname = typeof entry === "string" ? entry.trim() : "";
          const valid =
            typeof entry === "string" &&
            WEBLOGIN_HOSTNAME_RE.test(hostname) &&
            !hostname.includes("..") &&
            !/^[.-]/.test(hostname) &&
            !/[.-]$/.test(hostname) &&
            hostname
              .split(".")
              .every(
                (label) =>
                  label.length > 0 && !label.startsWith("-") && !label.endsWith("-"),
              );
          if (!valid) {
            errors.push(
              `auth.webLogin.domains contém um hostname inválido: ${JSON.stringify(entry)} (sem esquema/path/porta/espaços, sem '..', a não começar/terminar com '.'/'-').`,
            );
            domainsValid = false;
          } else {
            domains.push(hostname);
          }
        }
        if (domainsValid) webLoginDomains = domains;
      }

      let webLoginCookies: string[] | undefined;
      const cookiesRaw = webLoginRaw.cookies;
      if (!Array.isArray(cookiesRaw) || cookiesRaw.length === 0) {
        errors.push("auth.webLogin.cookies tem de ser uma lista não vazia de nomes de cookies.");
      } else if (cookiesRaw.length > 20) {
        errors.push("auth.webLogin.cookies tem no máximo 20 entradas.");
      } else {
        const cookies: string[] = [];
        let cookiesValid = true;
        for (const entry of cookiesRaw) {
          if (
            typeof entry !== "string" ||
            entry.length > 128 ||
            !WEBLOGIN_COOKIE_RE.test(entry)
          ) {
            errors.push(
              `auth.webLogin.cookies contém um nome de cookie inválido: ${JSON.stringify(entry)} (token válido, máx. 128 caracteres).`,
            );
            cookiesValid = false;
          } else {
            cookies.push(entry);
          }
        }
        if (cookiesValid) webLoginCookies = cookies;
      }

      if (webLoginUrl !== undefined && webLoginDomains !== undefined && webLoginCookies !== undefined) {
        webLogin = { url: webLoginUrl, domains: webLoginDomains, cookies: webLoginCookies };
      }
    }
  }

  const endpoint = typeof m.endpoint === "string" ? m.endpoint : "";
  if (transport === "bridge" && endpoint) {
    try {
      const url = new URL(endpoint);
      if (!/^https?:$/.test(url.protocol)) errors.push("endpoint tem de ser http(s).");
    } catch {
      errors.push("endpoint inválido (ex.: http://127.0.0.1:8787).");
    }
  }
  if (transport === "sidecar" && typeof m.entrypoint !== "string") {
    errors.push("Extensão sidecar precisa de entrypoint (executado numa fase seguinte).");
  }

  const localBridgeDir = typeof m.localBridgeDir === "string" ? m.localBridgeDir.replace(/\\/g, "/") : "";
  if (localBridgeDir) {
    const segments = localBridgeDir.split("/").filter(Boolean);
    if (
      localBridgeDir.startsWith("/") ||
      /^[a-z]:/i.test(localBridgeDir) ||
      segments.includes("..") ||
      segments.length === 0
    ) {
      errors.push("localBridgeDir tem de ser um caminho relativo dentro da pasta de dados da app (sem '..' nem unidades).");
    }
  }

  let limits: { imageBytes?: number; mediaBytes?: number; inlineMediaBytes?: number } | undefined;
  if (m.limits !== undefined) {
    if (typeof m.limits !== "object" || m.limits === null || Array.isArray(m.limits)) {
      errors.push('limits tem de ser um objeto (ex.: { "imageBytes": 10485760 }).');
    } else {
      const limitsRaw = m.limits as Record<string, unknown>;
      limits = {};
      for (const key of ["imageBytes", "mediaBytes", "inlineMediaBytes"] as const) {
        const value = limitsRaw[key];
        if (value === undefined) continue;
        if (
          typeof value !== "number" ||
          !Number.isInteger(value) ||
          value <= 0
        ) {
          errors.push(`limits.${key} tem de ser um inteiro positivo (bytes).`);
        } else {
          limits[key] = value;
        }
      }
    }
  }

  const validateRulesObject = (
    source: Record<string, unknown>,
    prefix: string,
    out: TextFormattingRules,
  ) => {
    for (const key of Object.keys(source)) {
      if (!isTextFormat(key)) {
        errors.push(`${prefix}.${key} não é um formato conhecido (${TEXT_FORMATS.join("|")}).`);
        continue;
      }
      const format: TextFormat = key;
      const rule = source[key];
      if (!isValidFormatRule(format, rule)) {
        errors.push(
          format === "quote"
            ? `${prefix}.quote tem de ser { "type": "line", "prefix": "> " } (prefixo não vazio, máx. 16 caracteres).`
            : `${prefix}.${format} tem de ser { "type": "wrap", "start": "...", "end": "..." } (marcadores não vazios, sem espaços, máx. 16 caracteres).`,
        );
        continue;
      }
      out[format] = rule as FormatRule;
    }
  };

  let formatting: TextFormatting | undefined;
  if (m.formatting !== undefined) {
    if (typeof m.formatting !== "object" || m.formatting === null || Array.isArray(m.formatting)) {
      errors.push(
        'formatting tem de ser um objeto (ex.: { "rules": { "bold": { "type": "wrap", "start": "*", "end": "*" } }, "escape": "\\\\" }).',
      );
    } else {
      const formattingRaw = m.formatting as Record<string, unknown>;
      const hasOwn = (key: string) => Object.prototype.hasOwnProperty.call(formattingRaw, key);
      const nested = hasOwn("rules") || hasOwn("escape") || hasOwn("combinations");
      const rules: TextFormattingRules = {};
      if (!nested) {
        // Forma antiga (compatibilidade): mapa direto formato → regra.
        validateRulesObject(formattingRaw, "formatting", rules);
        if (Object.keys(rules).length > 0) formatting = { rules };
      } else {
        for (const key of Object.keys(formattingRaw)) {
          if (key !== "rules" && key !== "escape" && key !== "combinations") {
            errors.push(`formatting.${key} não é um campo conhecido (rules|escape|combinations).`);
          }
        }
        const rulesRaw = formattingRaw.rules;
        if (typeof rulesRaw !== "object" || rulesRaw === null || Array.isArray(rulesRaw)) {
          errors.push('formatting.rules tem de ser um objeto com os formatos suportados.');
        } else {
          validateRulesObject(rulesRaw as Record<string, unknown>, "formatting.rules", rules);
        }

        let escape: string | undefined;
        if (formattingRaw.escape !== undefined) {
          if (!isValidFormatEscape(formattingRaw.escape)) {
            errors.push('formatting.escape tem de ser um único carácter não vazio (ex.: "\\\\").');
          } else {
            escape = formattingRaw.escape;
          }
        }

        let combinations: TextFormat[][] | undefined;
        if (formattingRaw.combinations !== undefined) {
          if (!Array.isArray(formattingRaw.combinations)) {
            errors.push("formatting.combinations tem de ser uma lista de grupos de formatos (ex.: [[\"bold\",\"italic\"]]).");
          } else {
            const groups: TextFormat[][] = [];
            formattingRaw.combinations.forEach((group, groupIndex) => {
              if (!Array.isArray(group) || group.length < 2) {
                errors.push(`formatting.combinations[${groupIndex}] tem de ser uma lista com pelo menos dois formatos.`);
                return;
              }
              const valid: TextFormat[] = [];
              for (const item of group) {
                if (!isTextFormat(item) || !rules[item]) {
                  errors.push(
                    `formatting.combinations[${groupIndex}] contém um formato inválido ou não declarado em rules (${TEXT_FORMATS.join("|")}).`,
                  );
                  return;
                }
                if (valid.includes(item)) {
                  errors.push(`formatting.combinations[${groupIndex}] repete o formato ${item}.`);
                  return;
                }
                valid.push(item);
              }
              groups.push(valid);
            });
            combinations = groups;
          }
        }

        if (Object.keys(rules).length > 0) {
          formatting = {
            rules,
            ...(escape !== undefined ? { escape } : {}),
            ...(combinations !== undefined ? { combinations } : {}),
          };
        }
      }
    }
  }

  if (errors.length > 0) return { manifest: null, errors };

  return {
    manifest: {
      id: str("id"),
      name: str("name"),
      version: str("version"),
      description: str("description") || undefined,
      kind: (m.kind as ExtensionKind | undefined) ?? "provider",
      platform: {
        name: platformName,
        color: typeof platform.color === "string" ? platform.color : "#FF2D55",
        ...(platformIcon ? { icon: platformIcon } : {}),
      },
      transport: transport as ExtensionTransport,
      endpoint: endpoint || undefined,
      localBridgeDir: localBridgeDir || undefined,
      entrypoint: typeof m.entrypoint === "string" ? m.entrypoint : undefined,
      capabilities,
      auth: { type: authType, fields: authFields, ...(webLogin ? { webLogin } : {}) },
      permissions: Array.isArray(m.permissions)
        ? (m.permissions as unknown[]).filter((p): p is string => typeof p === "string")
        : [],
      protocol: typeof m.protocol === "string" ? m.protocol : undefined,
      sessionDirHint: typeof m.sessionDirHint === "string" ? m.sessionDirHint : undefined,
      ...(limits ? { limits } : {}),
      ...(formatting ? { formatting } : {}),
    },
    errors: [],
  };
}

/**
 * Extensão instalada: só a definição (manifesto). As contas — instâncias de
 * uma extensão provider, com sessão/processo/endpoint próprios — vivem no
 * store (`accounts`). `endpoint`/`enabled` do formato antigo são migrados
 * para uma conta com o mesmo id da extensão.
 */
export interface InstalledExtension {
  manifest: ExtensionManifest;
}

/** Extensões provider são as que disponibilizam contas/servidor. */
export function isProviderExtension(manifest: ExtensionManifest): boolean {
  return (manifest.kind ?? "provider") === "provider";
}

/** Endpoint por omissão quando o manifesto não traz endpoint. */
export const DEFAULT_EXTENSION_ENDPOINT = DEFAULT_ENDPOINT;