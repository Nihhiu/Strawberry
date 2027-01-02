import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useI18n } from "../../lib/i18n";
import {
  isNewerVersion,
  selectCatalogPackage,
  type CatalogEntry,
} from "../../lib/extensions/catalog";
import { detectHostTarget } from "../../lib/extensions/hostTarget";
import { extensionInstallErrorText } from "../../lib/extensions/installErrorText";
import { downloadPackageBytes, installExtensionPackage } from "../../lib/extensions/install";
import type { ExtensionManifest, InstalledExtension } from "../../lib/extensions/manifest";
import {
  androidNativeInstall,
  androidSidecarBlocked,
  nativeAndroidLocalBridgeDir,
} from "../../lib/extensions/nativeProviders";
import { isAndroidRuntime } from "../../lib/platform";
import { useAppStore } from "../../lib/store";

export type InstallStatus = { kind: "ok" | "error"; text: string } | null;

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Instalação/atualização partilhada pelo catálogo oficial, pelo catálogo
 * personalizado e pelo importador de .zip. Mantém o estado de ocupado/erro
 * local a cada ecrã e trata do toast + registo na store.
 */
export function useExtensionInstall(onInstalled?: (name: string) => void) {
  const { t } = useI18n();
  const installExtension = useAppStore((s) => s.installExtension);
  const disconnectExtensionAccounts = useAppStore((s) => s.disconnectExtensionAccounts);
  const installedExtensions = useAppStore((s) => s.extensions);
  const installedVersions = useMemo(
    () => new Map(installedExtensions.map((e) => [e.manifest.id, e.manifest.version])),
    [installedExtensions],
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState<InstallStatus>(null);

  async function installFromBytes(
    bytes: ArrayBuffer,
    expected?: { id?: string; version?: string; sha256?: string },
  ): Promise<ExtensionManifest> {
    const liveExtensions = useAppStore.getState().extensions;
    const previousVersion = expected?.id
      ? liveExtensions.find((e) => e.manifest.id === expected.id)?.manifest.version
      : undefined;
    const isUpdate = Boolean(
      previousVersion && expected?.version && isNewerVersion(expected.version, previousVersion),
    );
    const manifest = await installExtensionPackage(bytes, {
      expectedId: expected?.id,
      expectedVersion: expected?.version,
      expectedSha256: expected?.sha256,
      beforeReplace: async (id) => {
        const exists = useAppStore.getState().extensions.some((e) => e.manifest.id === id);
        if (exists) await disconnectExtensionAccounts(id);
      },
      install: installExtension,
    });
    if (isUpdate) {
      const text = t("catalog.updated", { name: manifest.name, version: manifest.version });
      toast.success(t("catalog.updatedToast"), { description: text });
      setStatus({ kind: "ok", text });
    } else {
      toast.success(t("settings.installedToast"), {
        description: t("settings.installedToastDesc", { name: manifest.name }),
      });
      setStatus({ kind: "ok", text: t("catalog.installed", { name: manifest.name }) });
    }
    onInstalled?.(manifest.name);
    return manifest;
  }

  async function installEntry(entry: CatalogEntry) {
    const manifest = entry.manifest;
    if (!manifest) return;
    // Sidecars sem provider nativo correm via Node local: impossíveis no
    // Android (sem runtime Node). Bridges remotas (transport "bridge")
    // continuam instaláveis; ids nativos Android (nativeProviders.ts) saltam
    // o pacote e arrancam via host — ver ramo nativeOnAndroid abaixo.
    if (androidSidecarBlocked(manifest, isAndroidRuntime())) {
      setStatus({ kind: "error", text: t("catalog.androidUnsupportedDesc") });
      return;
    }
    const nativeOnAndroid = androidNativeInstall(manifest, isAndroidRuntime());
    setBusyId(manifest.id);
    setStatus(null);
    try {
      if (nativeOnAndroid || (entry.kind === "remote" && manifest.endpoint)) {
        const previous = installedVersions.get(manifest.id);
        const isUpdate = Boolean(previous && isNewerVersion(manifest.version, previous));
        installExtension({
          manifest: nativeOnAndroid
            ? { ...manifest, localBridgeDir: nativeAndroidLocalBridgeDir(manifest.id) }
            : { ...manifest, endpoint: manifest.endpoint },
        } satisfies InstalledExtension);
        if (isUpdate) {
          const text = t("catalog.updated", { name: manifest.name, version: manifest.version });
          toast.success(t("catalog.updatedToast"), { description: text });
          setStatus({ kind: "ok", text });
        } else {
          toast.success(t("settings.installedToast"), {
            description: t("settings.installedToastDesc", { name: manifest.name }),
          });
          setStatus({ kind: "ok", text: t("catalog.installed", { name: manifest.name }) });
        }
        onInstalled?.(manifest.name);
        return;
      }
      if (entry.kind === "package") {
        if (!isTauriRuntime()) {
          setStatus({ kind: "error", text: t("catalog.zipDesktopOnly") });
          return;
        }
        const pkg = selectCatalogPackage(entry, await detectHostTarget());
        if (!pkg) {
          setStatus({ kind: "error", text: t("catalog.noPackageForPlatform") });
          return;
        }
        await installFromBytes(await downloadPackageBytes(pkg.url), {
          id: manifest.id,
          version: manifest.version,
          sha256: pkg.sha256,
        });
        return;
      }
      setStatus({
        kind: "error",
        text: entry.unavailableReason === "requer-pacote" ? t("catalog.needsPackage") : t("catalog.noEndpoint"),
      });
    } catch (err) {
      setStatus({ kind: "error", text: extensionInstallErrorText(err, t) });
    } finally {
      setBusyId(null);
    }
  }

  async function installLocalZip(file: File | undefined) {
    if (!file) return;
    // Pacotes .zip são sempre sidecars (server.mjs): não correm no Android.
    // O id nativo também não vem daqui — instala-se da lista, sem pacote
    // (nativeProviders.ts); por isso este bloqueio continua total.
    if (isAndroidRuntime()) {
      setStatus({ kind: "error", text: t("catalog.androidUnsupportedDesc") });
      return;
    }
    setBusyId("__zip__");
    setStatus(null);
    try {
      await installFromBytes(await file.arrayBuffer());
    } catch (err) {
      setStatus({ kind: "error", text: extensionInstallErrorText(err, t) });
    } finally {
      setBusyId(null);
    }
  }

  return { installedVersions, busyId, status, setStatus, installEntry, installLocalZip };
}
