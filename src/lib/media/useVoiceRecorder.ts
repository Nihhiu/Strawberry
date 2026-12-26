import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";

/**
 * Gravação de nota de voz no browser: `getUserMedia` + `MediaRecorder`,
 * com nível RMS (AnalyserNode) para a UI pintar a forma de onda em direto.
 *
 * O nível vive em refs (`levelRef`/`peaksRef`), nunca em state a 60 fps:
 * quem lê refs a cada frame (canvas/rAF) não provoca re-renders. Só
 * `elapsedMs` é state, atualizado a baixa frequência para o relógio.
 * Funciona só em browser (não importar em testes Node).
 */

export type VoiceRecorderState = "idle" | "recording" | "stopping";

export interface VoiceRecordingResult {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  /** Picos normalizados (0..1) recolhidos durante a gravação (máx. 300). */
  waveform: number[];
}

export type VoiceRecorderErrorCode = "denied" | "unavailable" | "unsupported";

const VOICE_RECORDER_ERROR_MESSAGES: Record<VoiceRecorderErrorCode, string> = {
  denied: "Permissão de microfone negada.",
  unavailable: "Microfone indisponível.",
  unsupported: "Gravação de voz não suportada neste browser.",
};

export class VoiceRecorderError extends Error {
  readonly code: VoiceRecorderErrorCode;

  constructor(code: VoiceRecorderErrorCode, message?: string) {
    super(message ?? VOICE_RECORDER_ERROR_MESSAGES[code]);
    this.name = "VoiceRecorderError";
    this.code = code;
  }
}

export interface VoiceRecorder {
  state: VoiceRecorderState;
  /**
   * Relógio da gravação em ms (baixa frequência; 0 quando parado).
   * Conta apenas tempo ativo: intervalos em pausa são excluídos.
   */
  elapsedMs: number;
  /** Nível instantâneo suavizado (0..1), atualizado por frame via ref. 0 em pausa. */
  levelRef: MutableRefObject<number>;
  /** Picos (0..1) amostrados ~100 ms durante a gravação, via ref. Não amostrados em pausa. */
  peaksRef: MutableRefObject<number[]>;
  /** True enquanto a gravação está em pausa (mesma sessão/blob continua ao retomar). */
  paused: boolean;
  /**
   * True se o MediaRecorder suporta pause()/resume() (detetado uma vez,
   * quando o recorder é criado). False quando parado/cancelado.
   */
  canPause: boolean;
  start(): Promise<void>;
  stop(): Promise<VoiceRecordingResult | null>;
  cancel(): void;
  /** Pausa a gravação (só em `recording`, não pausado, e se `canPause`). */
  pause(): void;
  /** Retoma uma gravação pausada (só em pausa). */
  resume(): void;
}

/** Ordem de preferência para o contentor gravado pelo MediaRecorder. */
const VOICE_MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/mp4",
] as const;

const RECORDER_TIMESLICE_MS = 250;
const PEAK_INTERVAL_MS = 100;
const ELAPSED_INTERVAL_MS = 200;
const MAX_PEAKS = 300;
/** RMS típico de voz é baixo; o ganho leva o medidor a uma gama visível. */
const LEVEL_GAIN = 3;
const LEVEL_ATTACK = 0.55;
const LEVEL_RELEASE = 0.08;

interface RecorderSession {
  stream: MediaStream;
  audioContext: AudioContext;
  analyser: AnalyserNode;
  source: MediaStreamAudioSourceNode;
  recorder: MediaRecorder;
  chunks: Blob[];
  /** Contentor escolhido (candidato suportado); vazio = default do browser. */
  mimeType: string;
  /**
   * Contabilidade de tempo ativo (monotónico, `performance.now()`):
   * segmentos completados somam em `accumulatedActiveMs`; o segmento em
   * curso começa em `segmentStartedAt` (null em pausa/parado). Tempo em
   * pausa nunca entra em `elapsedMs`/`durationMs`.
   */
  accumulatedActiveMs: number;
  segmentStartedAt: number | null;
  paused: boolean;
  /** pause()/resume() existem neste MediaRecorder (detetado na criação). */
  canPause: boolean;
  durationMs: number | undefined;
  rafId: number;
  elapsedTimer: number;
  discarded: boolean;
  recorderError: boolean;
  cleanedUp: boolean;
  stopPromise: Promise<VoiceRecordingResult | null> | null;
  resolveStop: ((result: VoiceRecordingResult | null) => void) | null;
}

/** Reduz os picos a no máximo `maxPeaks`, conservando o máximo de cada balde. */
function downsamplePeaks(peaks: readonly number[], maxPeaks: number = MAX_PEAKS): number[] {
  if (peaks.length <= maxPeaks) return [...peaks];
  const bucketSize = Math.ceil(peaks.length / maxPeaks);
  const out: number[] = [];
  for (let i = 0; i < peaks.length; i += bucketSize) {
    let peak = 0;
    const end = Math.min(i + bucketSize, peaks.length);
    for (let j = i; j < end; j += 1) {
      peak = Math.max(peak, peaks[j] ?? 0);
    }
    out.push(peak);
  }
  return out;
}

/** Tempo ativo total: acumulado + segmento em curso (0 se pausado/parado). */
function activeElapsedMs(
  session: RecorderSession,
  now: number = performance.now(),
): number {
  const segmentMs =
    session.segmentStartedAt === null
      ? 0
      : Math.max(0, now - session.segmentStartedAt);
  return Math.max(0, Math.round(session.accumulatedActiveMs + segmentMs));
}

function mediaAccessError(error: unknown): VoiceRecorderError {
  const name = (error as { name?: unknown } | null | undefined)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") {
    return new VoiceRecorderError("denied");
  }
  return new VoiceRecorderError("unavailable");
}

function audioContextConstructor(): (new () => AudioContext) | undefined {
  if (typeof window === "undefined") return undefined;
  if (window.AudioContext) return window.AudioContext;
  return (window as unknown as { webkitAudioContext?: new () => AudioContext })
    .webkitAudioContext;
}

export function useVoiceRecorder(): VoiceRecorder {
  const [state, setState] = useState<VoiceRecorderState>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [paused, setPaused] = useState(false);
  const [canPause, setCanPause] = useState(false);
  const levelRef = useRef<number>(0);
  const peaksRef = useRef<number[]>([]);
  const sessionRef = useRef<RecorderSession | null>(null);
  const startingRef = useRef(false);
  /** cancel() durante o `getUserMedia` pendente: ao chegar o stream, para-o. */
  const cancelRequestedRef = useRef(false);

  const cleanupSession = useCallback((session: RecorderSession) => {
    if (session.cleanedUp) return;
    session.cleanedUp = true;
    if (session.rafId !== 0) cancelAnimationFrame(session.rafId);
    if (session.elapsedTimer !== 0) window.clearInterval(session.elapsedTimer);
    session.rafId = 0;
    session.elapsedTimer = 0;
    try {
      session.source.disconnect();
    } catch {
      /* já desligado */
    }
    try {
      session.analyser.disconnect();
    } catch {
      /* já desligado */
    }
    session.stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        /* já parado */
      }
    });
    try {
      void session.audioContext.close().catch(() => undefined);
    } catch {
      /* já fechado */
    }
    session.recorder.ondataavailable = null;
    session.recorder.onerror = null;
    session.recorder.onstop = null;
    session.paused = false;
    session.segmentStartedAt = null;
    if (sessionRef.current === session) sessionRef.current = null;
    levelRef.current = 0;
    peaksRef.current = [];
    setElapsedMs(0);
    setPaused(false);
    setCanPause(false);
    setState("idle");
  }, []);

  const finishSession = useCallback(
    (session: RecorderSession) => {
      if (session.cleanedUp) return;
      let result: VoiceRecordingResult | null = null;
      if (!session.discarded && !session.recorderError && session.chunks.length > 0) {
        const mimeType =
          session.recorder.mimeType || session.mimeType || session.chunks[0]?.type || "";
        const blob = new Blob(session.chunks, mimeType ? { type: mimeType } : undefined);
        if (blob.size > 0) {
          result = {
            blob,
            mimeType: blob.type,
            durationMs: Math.max(0, session.durationMs ?? activeElapsedMs(session)),
            waveform: downsamplePeaks(peaksRef.current),
          };
        }
      }
      const resolveStop = session.resolveStop;
      session.resolveStop = null;
      cleanupSession(session);
      resolveStop?.(result);
    },
    [cleanupSession],
  );

  const start = useCallback(async (): Promise<void> => {
    if (sessionRef.current || startingRef.current) return;
    setPaused(false);
    setCanPause(false);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      throw new VoiceRecorderError("unavailable");
    }
    startingRef.current = true;
    cancelRequestedRef.current = false;
    let stream: MediaStream | undefined;
    let audioContext: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let pendingSession: RecorderSession | undefined;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (error) {
        throw mediaAccessError(error);
      }
      if (cancelRequestedRef.current) {
        stream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            /* já parado */
          }
        });
        return;
      }
      const AudioContextCtor = audioContextConstructor();
      if (!AudioContextCtor) throw new VoiceRecorderError("unsupported");
      audioContext = new AudioContextCtor();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);
      // Analyser fora do caminho audível: ganho 0 mantém o grafo a correr
      // (o MediaRecorder lê o stream diretamente; nada soa nos auscultadores).
      const mutedOutput = audioContext.createGain();
      mutedOutput.gain.value = 0;
      analyser.connect(mutedOutput);
      mutedOutput.connect(audioContext.destination);
      try {
        void audioContext.resume().catch(() => undefined);
      } catch {
        /* sem resume o MediaRecorder continua; o medidor fica a 0 */
      }

      let preferredMimeType: string | undefined;
      if (typeof MediaRecorder.isTypeSupported === "function") {
        preferredMimeType = VOICE_MIME_CANDIDATES.find((candidate) => {
          try {
            return MediaRecorder.isTypeSupported(candidate);
          } catch {
            return false;
          }
        });
        if (!preferredMimeType) throw new VoiceRecorderError("unsupported");
      }
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(
          stream,
          preferredMimeType ? { mimeType: preferredMimeType } : undefined,
        );
      } catch {
        throw new VoiceRecorderError("unsupported");
      }
      // Deteção única, na criação do MediaRecorder (contrato VOICE2).
      const recorderCanPause =
        typeof recorder.pause === "function" &&
        typeof recorder.resume === "function";

      peaksRef.current = [];
      levelRef.current = 0;
      setElapsedMs(0);
      const chunks: Blob[] = [];
      const session: RecorderSession = {
        stream,
        audioContext,
        analyser,
        source,
        recorder,
        chunks,
        mimeType: preferredMimeType ?? "",
        accumulatedActiveMs: 0,
        segmentStartedAt: null,
        paused: false,
        canPause: recorderCanPause,
        durationMs: undefined,
        rafId: 0,
        elapsedTimer: 0,
        discarded: false,
        recorderError: false,
        cleanedUp: false,
        stopPromise: null,
        resolveStop: null,
      };
      pendingSession = session;
      sessionRef.current = session;
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => {
        session.recorderError = true;
      };

      const timeDomainData = new Float32Array(analyser.fftSize);
      let lastPeakAt = 0;
      const tick = () => {
        if (session.cleanedUp || sessionRef.current !== session) return;
        if (session.paused) {
          // Em pausa: nível forçado a 0, sem RMS nem novos picos.
          levelRef.current = 0;
          lastPeakAt = performance.now();
          session.rafId = requestAnimationFrame(tick);
          return;
        }
        analyser.getFloatTimeDomainData(timeDomainData);
        let sumSquares = 0;
        for (let i = 0; i < timeDomainData.length; i += 1) {
          const sample = timeDomainData[i] ?? 0;
          sumSquares += sample * sample;
        }
        const rawLevel = Math.min(
          1,
          Math.sqrt(sumSquares / timeDomainData.length) * LEVEL_GAIN,
        );
        const previous = levelRef.current;
        const coefficient = rawLevel > previous ? LEVEL_ATTACK : LEVEL_RELEASE;
        levelRef.current = Math.min(
          1,
          Math.max(0, previous + (rawLevel - previous) * coefficient),
        );
        const now = performance.now();
        if (now - lastPeakAt >= PEAK_INTERVAL_MS) {
          peaksRef.current.push(levelRef.current);
          lastPeakAt = now;
        }
        session.rafId = requestAnimationFrame(tick);
      };

      try {
        recorder.start(RECORDER_TIMESLICE_MS);
      } catch {
        throw new VoiceRecorderError("unsupported");
      }
      session.segmentStartedAt = performance.now();
      setState("recording");
      setCanPause(session.canPause);
      session.rafId = requestAnimationFrame(tick);
      session.elapsedTimer = window.setInterval(() => {
        if (sessionRef.current === session && !session.cleanedUp) {
          setElapsedMs(activeElapsedMs(session));
        }
      }, ELAPSED_INTERVAL_MS);
      setElapsedMs(0);
    } catch (error) {
      if (pendingSession) {
        cleanupSession(pendingSession);
      } else {
        stream?.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            /* já parado */
          }
        });
        try {
          source?.disconnect();
        } catch {
          /* já desligado */
        }
        if (audioContext) {
          try {
            void audioContext.close().catch(() => undefined);
          } catch {
            /* já fechado */
          }
        }
        levelRef.current = 0;
        peaksRef.current = [];
        setElapsedMs(0);
        setPaused(false);
        setCanPause(false);
        setState("idle");
      }
      throw error instanceof VoiceRecorderError
        ? error
        : new VoiceRecorderError("unsupported");
    } finally {
      startingRef.current = false;
    }
  }, [cleanupSession]);

  const pause = useCallback((): void => {
    const session = sessionRef.current;
    if (!session || session.cleanedUp) return;
    // Só em gravação ativa: sem stop pendente (`stopping`), não pausado,
    // recorder em `recording` e com suporte a pause/resume.
    if (session.stopPromise || session.paused || !session.canPause) return;
    if (session.segmentStartedAt === null) return;
    if (session.recorder.state !== "recording") return;
    try {
      session.recorder.pause();
    } catch {
      return; // fica não-pausado; a contabilidade não congela
    }
    const now = performance.now();
    session.accumulatedActiveMs += Math.max(0, now - session.segmentStartedAt);
    session.segmentStartedAt = null;
    session.paused = true;
    levelRef.current = 0;
    setPaused(true);
    setElapsedMs(activeElapsedMs(session, now));
  }, []);

  const resume = useCallback((): void => {
    const session = sessionRef.current;
    if (!session || session.cleanedUp) return;
    if (!session.paused || session.stopPromise) return;
    try {
      session.recorder.resume();
    } catch {
      return; // fica pausado
    }
    session.segmentStartedAt = performance.now();
    session.paused = false;
    setPaused(false);
  }, []);

  const stop = useCallback((): Promise<VoiceRecordingResult | null> => {
    const session = sessionRef.current;
    if (!session) return Promise.resolve(null);
    if (session.stopPromise) return session.stopPromise;
    setState("stopping");
    // Duração final = tempo ativo apenas. Congela o segmento ANTES de
    // qualquer resume interno, para o intervalo em pausa nunca contar.
    session.durationMs = activeElapsedMs(session);
    if (session.segmentStartedAt !== null) {
      session.accumulatedActiveMs += Math.max(
        0,
        performance.now() - session.segmentStartedAt,
      );
      session.segmentStartedAt = null;
    }
    if (session.paused) {
      // Retoma (guardado) para o onstop disparar limpo a partir de pausa.
      try {
        session.recorder.resume();
      } catch {
        /* recorder.stop() abaixo limpa na mesma */
      }
      session.paused = false;
      setPaused(false);
    }
    setCanPause(false);
    setElapsedMs(session.durationMs);
    session.stopPromise = new Promise<VoiceRecordingResult | null>((resolve) => {
      session.resolveStop = resolve;
    });
    if (session.recorder.state === "inactive") {
      finishSession(session);
    } else {
      session.recorder.onstop = () => finishSession(session);
      try {
        session.recorder.stop();
      } catch {
        finishSession(session);
      }
    }
    return session.stopPromise;
  }, [finishSession]);

  const cancel = useCallback((): void => {
    cancelRequestedRef.current = true;
    const session = sessionRef.current;
    if (!session) {
      levelRef.current = 0;
      peaksRef.current = [];
      setElapsedMs(0);
      setPaused(false);
      setCanPause(false);
      setState("idle");
      return;
    }
    session.discarded = true;
    if (session.paused) {
      // Funciona em pausa: resume guardado antes do stop, como em stop().
      try {
        session.recorder.resume();
      } catch {
        /* stop() abaixo limpa na mesma */
      }
      session.paused = false;
      setPaused(false);
    }
    setCanPause(false);
    if (session.recorder.state !== "inactive") {
      try {
        session.recorder.stop();
      } catch {
        /* finishSession abaixo limpa na mesma */
      }
    }
    // Descarte é síncrono: finishSession resolve um stop() pendente com
    // null e repõe refs/state já; um onstop tardio é ignorado (cleanedUp).
    finishSession(session);
  }, [finishSession]);

  useEffect(() => () => cancel(), [cancel]);

  return {
    state,
    elapsedMs,
    levelRef,
    peaksRef,
    paused,
    canPause,
    start,
    stop,
    cancel,
    pause,
    resume,
  };
}
