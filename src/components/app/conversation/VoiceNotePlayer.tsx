import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent,
} from "react";
import { ChevronDown, Paperclip, Pause, Play } from "lucide-react";
import { cn } from "../../../lib/cn";
import { useI18n } from "../../../lib/i18n";
import { useResolvedMediaUrl } from "../../../lib/media/useResolvedMediaUrl";
import {
  PLAYBACK_SPEEDS,
  formatPlaybackSpeed,
  isPlaybackSpeed,
  usePlaybackSpeedSettings,
} from "../../../lib/playbackSpeedSettings";
import {
  Dropdown,
  DropdownContent,
  DropdownLabel,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownTrigger,
} from "../../ui/Dropdown";

export interface VoiceNotePlayerProps {
  url?: string;
  waveform?: number[];
  durationMs?: number;
  mimeType?: string;
  compact?: boolean;
  /** Tamanho do anexo (para rejeitar mídia lazy acima do teto sem a resolver). */
  sizeBytes?: number;
}

const BAR_COUNT = 40;
const COMPACT_BAR_COUNT = 28;

/** Registo dos callbacks de pausa: só uma nota toca de cada vez. */
const activePlayers = new Set<() => void>();

/** Picos já descodificados (url+barCount -> picos), para não redescodificar. */
const decodedPeaksCache = new Map<string, number[]>();

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function cacheKey(url: string, barCount: number): string {
  return `${url}#${barCount}`;
}

/** Normaliza qualquer fonte de picos para exatamente `barCount` barras:
 *  amostras a mais viram o máximo do seu intervalo; a menos, interpolam. */
function normalizePeaks(source: readonly number[], barCount: number): number[] {
  if (barCount <= 0) return [];
  const clean = source.map((v) => clamp01(v));
  if (clean.length === 0) return new Array<number>(barCount).fill(0);
  if (clean.length === barCount) return clean;
  if (clean.length > barCount) {
    return Array.from({ length: barCount }, (_, i) => {
      const start = Math.floor((i * clean.length) / barCount);
      const end = Math.max(start + 1, Math.floor(((i + 1) * clean.length) / barCount));
      let peak = 0;
      for (let j = start; j < end && j < clean.length; j++) {
        peak = Math.max(peak, clean[j] ?? 0);
      }
      return peak;
    });
  }
  return Array.from({ length: barCount }, (_, i) => {
    const pos = barCount === 1 ? 0 : (i * (clean.length - 1)) / (barCount - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    const frac = pos - lo;
    const a = clean[lo] ?? 0;
    const b = clean[hi] ?? a;
    return a + (b - a) * frac;
  });
}

function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Barras pseudo-deterministas quando não há picos reais: a seed (duração +
 *  url/mime) mantém a forma estável entre renders da mesma nota. */
function pseudoPeaks(barCount: number, seedText: string): number[] {
  const random = mulberry32(hashSeed(seedText));
  return Array.from({ length: barCount }, (_, i) => {
    const t = barCount <= 1 ? 0.5 : i / (barCount - 1);
    const envelope = 0.55 + 0.45 * Math.sin(Math.PI * t);
    const value = (0.3 + 0.7 * random()) * envelope;
    return clamp01(0.14 + value * 0.86);
  });
}

/** Fecha um AudioContext sem rejeitar se já estiver fechado (ex.: desmontagem
 *  a meio da descodificação + `finally` do helper). */
function closeContext(ctx: AudioContext | null): void {
  if (!ctx) return;
  try {
    void ctx.close().catch(() => undefined);
  } catch {
    /* já fechado */
  }
}

function peaksFromBuffer(buffer: AudioBuffer, barCount: number): number[] {
  const channelCount = Math.min(buffer.numberOfChannels, 2);
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < channelCount; ch++) {
    const data = buffer.getChannelData(ch);
    if (data.length > 0) channels.push(data);
  }
  const total = channels[0]?.length ?? 0;
  if (total === 0 || barCount <= 0) return new Array<number>(barCount).fill(0);
  const peaks = new Array<number>(barCount).fill(0);
  let globalMax = 0;
  for (let i = 0; i < barCount; i++) {
    const start = Math.floor((i * total) / barCount);
    const end = Math.max(start + 1, Math.floor(((i + 1) * total) / barCount));
    let peak = 0;
    for (const data of channels) {
      const limit = Math.min(end, data.length);
      for (let j = start; j < limit; j++) {
        const abs = Math.abs(data[j] ?? 0);
        if (abs > peak) peak = abs;
      }
    }
    peaks[i] = peak;
    if (peak > globalMax) globalMax = peak;
  }
  if (globalMax <= 0) return peaks;
  return peaks.map((peak) => peak / globalMax);
}

/** Descodificação preguiçosa dos picos reais a partir da URL. O contexto é
 *  fechado sempre (sucesso, falha ou desmontagem registada pelo chamador);
 *  qualquer falha devolve `null` e o chamador mantém as barras pseudo. */
async function decodePeaksFromUrl(
  url: string,
  barCount: number,
  registerContext: (ctx: AudioContext | null) => void,
): Promise<number[] | null> {
  const key = cacheKey(url, barCount);
  const cached = decodedPeaksCache.get(key);
  if (cached) return cached;
  const AudioContextCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) return null;
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContextCtor();
    registerContext(ctx);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`media ${response.status}`);
    const arrayBuffer = await response.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const peaks = peaksFromBuffer(decoded, barCount);
    decodedPeaksCache.set(key, peaks);
    return peaks;
  } catch {
    return null;
  } finally {
    closeContext(ctx);
    registerContext(null);
  }
}

function formatClock(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(sec / 60);
  const seconds = sec % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Seletor de velocidade (0.5×–2×) partilhado pelos players das mensagens.
 *  A escolha persiste e passa a ser a velocidade padrão de todos os áudios. */
export function PlaybackSpeedDropdown({ compact = false }: { compact?: boolean }): JSX.Element {
  const { t } = useI18n();
  const playbackSpeed = usePlaybackSpeedSettings((s) => s.playbackSpeed);
  const setPlaybackSpeed = usePlaybackSpeedSettings((s) => s.setPlaybackSpeed);
  const speedLabel = formatPlaybackSpeed(playbackSpeed);

  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <button
          type="button"
          aria-label={`${t("chat.playbackSpeed")}: ${speedLabel}`}
          title={`${t("chat.playbackSpeed")}: ${speedLabel}`}
          onClick={(event) => event.stopPropagation()}
          className={cn(
            "focus-aura group inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-md px-1 py-0.5 font-mono font-medium leading-none tabular-nums opacity-80 outline-none transition-opacity hover:opacity-100 max-sm:min-h-8 max-sm:px-1.5 max-sm:py-1",
            compact ? "text-[10px]" : "text-[11px]",
          )}
        >
          <span>{speedLabel}</span>
          <ChevronDown
            className="size-3 opacity-70 transition-transform duration-200 group-data-[state=open]:rotate-180"
            strokeWidth={2}
            aria-hidden
          />
        </button>
      </DropdownTrigger>
      <DropdownContent side="top" align="end" className="w-[148px] min-w-0">
        <DropdownLabel>{t("chat.playbackSpeed")}</DropdownLabel>
        <DropdownRadioGroup
          value={String(playbackSpeed)}
          aria-label={t("chat.playbackSpeed")}
          onValueChange={(value) => {
            const next = Number(value);
            if (isPlaybackSpeed(next)) setPlaybackSpeed(next);
          }}
        >
          {PLAYBACK_SPEEDS.map((speed) => (
            <DropdownRadioItem key={speed} value={String(speed)}>
              {formatPlaybackSpeed(speed)}
            </DropdownRadioItem>
          ))}
        </DropdownRadioGroup>
      </DropdownContent>
    </Dropdown>
  );
}

export function VoiceNotePlayer(props: VoiceNotePlayerProps): JSX.Element {
  const { url, waveform, durationMs, mimeType, compact = false, sizeBytes } = props;
  const { t } = useI18n();
  const media = useResolvedMediaUrl(url, { sizeBytes });
  const resolvedUrl = media.status === "ready" ? media.src : undefined;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const decodeCtxRef = useRef<AudioContext | null>(null);
  const decodeAttemptedRef = useRef(false);
  const mountedRef = useRef(true);
  const urlRef = useRef(resolvedUrl);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [metadataDurationSec, setMetadataDurationSec] = useState<number | undefined>(undefined);
  const [hasError, setHasError] = useState(false);
  const [decodedPeaks, setDecodedPeaks] = useState<number[] | null>(null);
  const playbackSpeed = usePlaybackSpeedSettings((s) => s.playbackSpeed);

  const barCount = compact ? COMPACT_BAR_COUNT : BAR_COUNT;
  const totalDurationSec =
    metadataDurationSec ??
    (durationMs != null && durationMs > 0 ? durationMs / 1000 : undefined);
  const progress =
    totalDurationSec != null && totalDurationSec > 0
      ? clamp01(currentTimeSec / totalDurationSec)
      : 0;

  const pauseSelf = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
      } catch {
        /* elemento já libertado */
      }
    }
    setIsPlaying(false);
  }, []);

  const registerDecodeContext = useCallback((ctx: AudioContext | null) => {
    decodeCtxRef.current = ctx;
  }, []);

  // Registo para a regra "só um player de cada vez" + limpeza na desmontagem:
  // pausa o áudio, fecha um contexto de descodificação em curso e impede
  // setStates tardios de uma descodificação que acabe depois da desmontagem.
  useEffect(() => {
    mountedRef.current = true;
    activePlayers.add(pauseSelf);
    return () => {
      mountedRef.current = false;
      activePlayers.delete(pauseSelf);
      pauseSelf();
      closeContext(decodeCtxRef.current);
      decodeCtxRef.current = null;
    };
  }, [pauseSelf]);

  // Velocidade padrão partilhada: aplica-se já a este elemento (mesmo em
  // pausa) para todos os áudios usarem a mesma taxa.
  useEffect(() => {
    const audio = audioRef.current;
    if (audio) audio.playbackRate = playbackSpeed;
  }, [playbackSpeed]);

  // Nova URL resolvida = novo áudio: repõe tempo/erro e reaproveita picos
  // descodificados. Enquanto a URL lazy não resolve, não há áudio montado.
  useEffect(() => {
    urlRef.current = resolvedUrl;
    decodeAttemptedRef.current = false;
    setIsPlaying(false);
    setCurrentTimeSec(0);
    setMetadataDurationSec(undefined);
    setHasError(false);
    setDecodedPeaks(
      resolvedUrl ? (decodedPeaksCache.get(cacheKey(resolvedUrl, barCount)) ?? null) : null,
    );
    // barCount só muda com `compact`; o re-normalizar dos picos é do useMemo abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedUrl]);

  const peaks = useMemo<number[]>(() => {
    if (waveform && waveform.length > 0) return normalizePeaks(waveform, barCount);
    if (decodedPeaks && decodedPeaks.length > 0) return normalizePeaks(decodedPeaks, barCount);
    return pseudoPeaks(barCount, `${durationMs ?? ""}|${url ?? ""}|${mimeType ?? ""}`);
  }, [waveform, decodedPeaks, barCount, durationMs, url, mimeType]);

  /** Descodificação preguiçosa: só após o primeiro play desta instância e só
   *  quando não há picos do prop nem descodificados em cache. */
  const maybeDecodePeaks = useCallback(async () => {
    if (!resolvedUrl || (waveform && waveform.length > 0) || decodeAttemptedRef.current) return;
    const cached = decodedPeaksCache.get(cacheKey(resolvedUrl, barCount));
    if (cached) {
      setDecodedPeaks(cached);
      return;
    }
    decodeAttemptedRef.current = true;
    const decoded = await decodePeaksFromUrl(resolvedUrl, barCount, registerDecodeContext);
    if (!mountedRef.current || urlRef.current !== resolvedUrl || !decoded) return;
    setDecodedPeaks(decoded);
  }, [resolvedUrl, waveform, barCount, registerDecodeContext]);

  const handleTogglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !resolvedUrl || hasError) return;
    if (isPlaying || !audio.paused) {
      audio.pause();
      setIsPlaying(false);
      return;
    }
    for (const pauseOther of activePlayers) {
      if (pauseOther !== pauseSelf) pauseOther();
    }
    try {
      if (audio.ended) {
        audio.currentTime = 0;
        setCurrentTimeSec(0);
      }
      audio.playbackRate = playbackSpeed;
      await audio.play();
      if (!mountedRef.current) return;
      setIsPlaying(true);
      void maybeDecodePeaks();
    } catch (error) {
      if (!mountedRef.current) return;
      setIsPlaying(false);
      // AbortError = play interrompido por uma pausa (outro player): não é
      // um áudio inutilizável, por isso não cai para o chip de fallback.
      const aborted = error instanceof DOMException && error.name === "AbortError";
      if (!aborted) setHasError(true);
    }
  }, [resolvedUrl, hasError, isPlaying, pauseSelf, maybeDecodePeaks, playbackSpeed]);

  const handleLoadedMetadata = useCallback(() => {
    const audio = audioRef.current;
    if (audio) audio.playbackRate = playbackSpeed;
    if (audio && Number.isFinite(audio.duration)) {
      setMetadataDurationSec(audio.duration);
    }
    if (audio) setCurrentTimeSec(audio.currentTime);
  }, [playbackSpeed]);

  const handleTimeUpdate = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setCurrentTimeSec(audio.currentTime);
    if (Number.isFinite(audio.duration)) setMetadataDurationSec(audio.duration);
  }, []);

  const handleEnded = useCallback(() => {
    const audio = audioRef.current;
    setIsPlaying(false);
    if (audio && Number.isFinite(audio.duration)) {
      setCurrentTimeSec(audio.duration);
      setMetadataDurationSec(audio.duration);
    }
  }, []);

  const handleAudioError = useCallback((event: SyntheticEvent<HTMLAudioElement>) => {
    setIsPlaying(false);
    // MEDIA_ERR_ABORTED (1): pausa/abort durante load ou troca de src — não
    // invalida o áudio; os restantes erros mostram o fallback.
    if (event.currentTarget.error?.code !== 1) setHasError(true);
  }, []);

  const handleSeekPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const audio = audioRef.current;
      if (!audio || !resolvedUrl) return;
      const total =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : totalDurationSec;
      if (total == null || total <= 0) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const proportion = clamp01((event.clientX - rect.left) / rect.width);
      try {
        audio.currentTime = proportion * total;
        setCurrentTimeSec(audio.currentTime);
      } catch {
        /* seek indisponível enquanto os metadados carregam */
      }
    },
    [resolvedUrl, totalDurationSec],
  );

  // Sem URL utilizável (ou áudio que falha ao tocar): chip de fallback no
  // mesmo espírito do chip de anexo da bolha, nunca um player partido.
  if (!url || !resolvedUrl || hasError) {
    const waiting =
      Boolean(url) && !resolvedUrl && (media.status === "loading" || media.status === "idle");
    const canRetry = Boolean(url) && !resolvedUrl && media.status === "failed";
    return (
      <span
        className={cn(
          "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px]",
          compact ? "text-[11px]" : undefined,
          "bg-inset text-ink-secondary",
          waiting && "animate-pulse",
        )}
      >
        <Paperclip className="size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate font-medium">{t("chat.voiceNote")}</span>
        {canRetry ? (
          <button
            type="button"
            className="focus-aura shrink-0 text-[11px] font-semibold underline"
            onClick={media.retry}
          >
            {t("chat.tryAgain")}
          </button>
        ) : durationMs != null ? (
          <span className="shrink-0 font-mono tabular-nums opacity-70">
            {formatClock(durationMs / 1000)}
          </span>
        ) : null}
      </span>
    );
  }

  const currentLabel = formatClock(currentTimeSec);
  const totalLabel = totalDurationSec != null ? formatClock(totalDurationSec) : null;
  const timeLabel = compact
    ? currentTimeSec > 0 || isPlaying
      ? currentLabel
      : (totalLabel ?? currentLabel)
    : totalLabel
      ? `${currentLabel} / ${totalLabel}`
      : currentLabel;

  return (
    <div className={cn("flex items-center", compact ? "h-8 gap-2" : "h-9 gap-2.5")}>
      <button
        type="button"
        aria-label={isPlaying ? t("chat.voicePause") : t("chat.voicePlay")}
        onClick={() => {
          void handleTogglePlay();
        }}
        style={{ backgroundColor: "var(--aurora-1)" }}
        className={cn(
          "focus-aura inline-flex shrink-0 items-center justify-center rounded-full text-white transition-transform outline-none active:scale-95",
          compact ? "size-8" : "size-9",
        )}
      >
        {isPlaying ? (
          <Pause className="size-4" fill="currentColor" aria-hidden />
        ) : (
          <Play className="size-4 translate-x-[1px]" fill="currentColor" aria-hidden />
        )}
      </button>
      <div
        aria-hidden="true"
        onPointerDown={handleSeekPointerDown}
        className={cn(
          "flex min-w-0 flex-1 cursor-pointer items-center gap-[2px] overflow-hidden",
          compact ? "h-6" : "h-8",
        )}
      >
        {peaks.map((peak, index) => {
          const played = progress >= (index + 0.5) / peaks.length;
          return (
            <span
              key={index}
              className="min-w-0 flex-1 rounded-full transition-colors duration-150"
              style={{
                height: `${Math.round(18 + clamp01(peak) * 82)}%`,
                backgroundColor: played
                  ? "var(--aurora-1)"
                  : "color-mix(in srgb, currentColor 30%, transparent)",
              }}
            />
          );
        })}
      </div>
      <span
        className={cn(
          "shrink-0 font-mono leading-none tabular-nums opacity-80",
          compact ? "text-[10px]" : "text-[11px]",
        )}
      >
        {timeLabel}
      </span>
      <PlaybackSpeedDropdown compact={compact} />
      <audio
        ref={audioRef}
        hidden
        preload="metadata"
        src={resolvedUrl}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={handleTimeUpdate}
        onEnded={handleEnded}
        onLoadedMetadata={handleLoadedMetadata}
        onError={handleAudioError}
      />
    </div>
  );
}
