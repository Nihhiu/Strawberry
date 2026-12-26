import type { TranslationKey } from "../i18n";
import { ExtensionInstallError } from "./install";
import { ZipPackageError } from "./zip";

type Translate = (key: TranslationKey, vars?: Record<string, string | number>) => string;

/** Texto de erro localizado para falhas de importação/atualização de pacotes. */
export function extensionInstallErrorText(err: unknown, t: Translate): string {
  if (err instanceof ExtensionInstallError) {
    switch (err.code) {
      case "sha-invalid":
        return t("catalog.errShaInvalid");
      case "sha-mismatch":
        return t("catalog.errShaMismatch", err.vars);
      case "invalid-manifest":
        return err.message || t("catalog.errInvalidManifest");
      case "id-mismatch":
        return t("catalog.errIdMismatch", err.vars);
      case "version-mismatch":
        return t("catalog.errVersionMismatch", err.vars);
      case "entrypoint":
        return t("catalog.errEntrypoint", err.vars);
      case "no-server":
        return t("catalog.errNoServer");
      case "desktop-only":
        return t("catalog.zipDesktopOnly");
    }
  }
  if (err instanceof ZipPackageError) {
    switch (err.code) {
      case "manifest-em-falta":
        return t("catalog.errNoManifest");
      case "manifest-invalido":
        return t("catalog.errInvalidManifest");
      case "path-inseguro":
        return t("catalog.errUnsafePath");
      case "zip64-nao-suportado":
      case "metodo-nao-suportado":
      case "sem-descompressao":
      case "zip-grande-demais":
      case "duplicado":
      case "zip-invalido":
        return `${t("catalog.errInvalidZip")} ${err.message}`;
    }
  }
  const message = err instanceof Error ? err.message : String(err);
  if (message.startsWith("http-")) {
    return t("catalog.errFetchStatus", { status: message.slice(5) });
  }
  return message;
}
