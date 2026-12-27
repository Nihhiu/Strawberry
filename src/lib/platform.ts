/**
 * Deteção do dispositivo anfitrião, sem depender de plugins Tauri extra.
 * Na app Android (WebView) o user agent contém "Android"; o mesmo vale para
 * o browser num telemóvel/tablet Android.
 */
export function isAndroidRuntime(): boolean {
  if (typeof navigator === "undefined") return false;
  const uaData = (
    navigator as Navigator & { userAgentData?: { platform?: string } }
  ).userAgentData;
  if (uaData?.platform === "Android") return true;
  return /Android/i.test(navigator.userAgent ?? "");
}
