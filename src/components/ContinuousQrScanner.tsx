import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  Flashlight,
  Keyboard,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Vibrate,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { cameraManager } from '../services/cameraManager';
import {
  loadHapticsPreference,
  saveHapticsPreference,
  triggerScanHaptic,
} from '../utils/haptics';
import type {
  ScanLogRecord,
  ScanResultType,
  ScanSource,
  ScannerPermissions,
} from '../types/event';
import { formatShortTimeTr } from '../utils/checkInEngine';

interface ContinuousQrScannerProps {
  isVisible: boolean;
  scanner: ScannerPermissions;
  recentScans: ScanLogRecord[];
  isOffline: boolean;
  pendingOfflineCount: number;
  defaultFullscreen?: boolean;
  onDetectPayload: (
    rawPayload: string,
    source: ScanSource
  ) => { result: ScanResultType; reason: string; holderName: string; ticketCode: string; category: string };
}

interface FlashBanner {
  id: number;
  result: ScanResultType;
  reason: string;
  holderName: string;
  ticketCode: string;
  category: string;
}

function playFeedbackTone(result: ScanResultType): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (result === 'approved' || result === 'reentry') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1320, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.14, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start();
      osc.stop(ctx.currentTime + 0.24);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(320, ctx.currentTime);
      osc.frequency.setValueAtTime(220, ctx.currentTime + 0.11);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    }
    setTimeout(() => {
      void ctx.close();
    }, 350);
  } catch {
    // Ignore audio context block before gesture
  }
}

const RESULT_META: Record<
  ScanResultType,
  { label: string; bannerClass: string; textClass: string }
> = {
  approved: {
    label: 'Giriş Onaylandı',
    bannerClass: 'bg-emerald-600/95 text-white',
    textClass: 'text-emerald-700',
  },
  reentry: {
    label: 'Tekrar Giriş Onaylandı',
    bannerClass: 'bg-blue-600/95 text-white',
    textClass: 'text-blue-700',
  },
  duplicate: {
    label: 'Mükerrer Bilet',
    bannerClass: 'bg-amber-600/95 text-white',
    textClass: 'text-amber-700',
  },
  unauthorized_gate: {
    label: 'Yetkisiz Kapı / İzin',
    bannerClass: 'bg-rose-600/95 text-white',
    textClass: 'text-rose-700',
  },
  invalid: {
    label: 'Geçersiz Bilet',
    bannerClass: 'bg-rose-700/95 text-white',
    textClass: 'text-rose-700',
  },
};

export const ContinuousQrScanner: React.FC<ContinuousQrScannerProps> = ({
  isVisible,
  scanner,
  recentScans,
  isOffline,
  pendingOfflineCount,
  defaultFullscreen = true,
  onDetectPayload,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onDetectRef = useRef(onDetectPayload);
  onDetectRef.current = onDetectPayload;

  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'ready' | 'paused' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [hapticsEnabled, setHapticsEnabled] = useState<boolean>(() => loadHapticsPreference());
  const [torchOn, setTorchOn] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [manualSheetOpen, setManualSheetOpen] = useState(false);
  const [flash, setFlash] = useState<FlashBanner | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(defaultFullscreen);
  const prevVisibleRef = useRef<boolean>(isVisible);

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const hapticsRef = useRef(hapticsEnabled);
  hapticsRef.current = hapticsEnabled;
  const lastDecodedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const flashTimeoutRef = useRef<number | null>(null);

  const handleToggleHaptics = useCallback(() => {
    setHapticsEnabled((prev) => {
      const next = !prev;
      saveHapticsPreference(next);
      return next;
    });
  }, []);

  const triggerDetection = useCallback((rawPayload: string, source: ScanSource) => {
    const outcome = onDetectRef.current(rawPayload, source);
    if (soundRef.current) {
      playFeedbackTone(outcome.result);
    }
    triggerScanHaptic(outcome.result, hapticsRef.current);
    const nextFlash: FlashBanner = {
      id: Date.now(),
      ...outcome,
    };
    setFlash(nextFlash);
    if (flashTimeoutRef.current) {
      window.clearTimeout(flashTimeoutRef.current);
    }
    flashTimeoutRef.current = window.setTimeout(() => {
      setFlash(null);
    }, outcome.result === 'approved' || outcome.result === 'reentry' ? 1100 : 2400);
  }, []);

  useEffect(() => {
    if (isVisible && !prevVisibleRef.current) {
      setIsFullscreen(defaultFullscreen);
    }
    prevVisibleRef.current = isVisible;
  }, [isVisible, defaultFullscreen]);

  useEffect(() => {
    if (!isVisible || !isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isVisible, isFullscreen]);

  const attachWarmStream = useCallback(async () => {
    setCameraState('starting');
    setCameraError(null);
    try {
      const stream = await cameraManager.ensureStream();
      if (videoRef.current) {
        if (videoRef.current.srcObject !== stream) {
          videoRef.current.srcObject = stream;
        }
        await videoRef.current.play().catch(() => undefined);
      }
      setTorchOn(cameraManager.isTorchOn());
      setCameraState('ready');
    } catch (err) {
      setCameraState('error');
      setCameraError(
        err instanceof Error
          ? err.message
          : 'Kameraya erişilemedi. Lütfen tarayıcı kamera iznini onaylayın veya manuel kod girişini kullanın.'
      );
    }
  }, []);

  // Acquire camera ONCE on first view and keep MediaStream warm in background across tab changes
  useEffect(() => {
    if (isVisible && cameraState === 'idle') {
      void attachWarmStream();
    } else if (isVisible && cameraManager.isWarm() && videoRef.current) {
      const existingStream = cameraManager.getStream();
      if (existingStream && videoRef.current.srcObject !== existingStream) {
        videoRef.current.srcObject = existingStream;
      }
      void videoRef.current.play().catch(() => undefined);
      if (cameraState !== 'ready' && cameraState !== 'paused') {
        setCameraState('ready');
      }
    }
  }, [isVisible, cameraState, attachWarmStream]);

  // Continuous low-overhead decode loop while visible and camera is ready (never closes stream!)
  useEffect(() => {
    if (!isVisible || cameraState !== 'ready') return;

    let cancelled = false;
    let rafId = 0;
    let lastFrameTime = 0;

    type NativeBarcodeDetector = {
      detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
    };
    const BarcodeDetectorCtor = (
      window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => NativeBarcodeDetector }
    ).BarcodeDetector;
    const detector = BarcodeDetectorCtor
      ? new BarcodeDetectorCtor({ formats: ['qr_code'] })
      : null;

    const scanTick = async (ts: number) => {
      if (cancelled) return;

      // Throttle decode to ~10 frames/sec to keep mobile battery cool while remaining instant
      if (ts - lastFrameTime >= 100) {
        lastFrameTime = ts;
        const video = videoRef.current;
        if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          let decodedText = '';

          if (detector) {
            try {
              const results = await detector.detect(video);
              if (results.length > 0 && results[0].rawValue) {
                decodedText = results[0].rawValue;
              }
            } catch {
              // Fallback to jsQR below
            }
          }

          if (!decodedText) {
            const canvas = canvasRef.current;
            if (canvas) {
              const targetW = Math.min(640, video.videoWidth);
              const targetH = Math.round((video.videoHeight / video.videoWidth) * targetW);
              if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
              }
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, targetW, targetH);
                const imgData = ctx.getImageData(0, 0, targetW, targetH);
                const qr = jsQR(imgData.data, imgData.width, imgData.height, {
                  inversionAttempts: 'dontInvert',
                });
                if (qr?.data) {
                  decodedText = qr.data;
                }
              }
            }
          }

          if (decodedText) {
            const now = Date.now();
            const isSameWithinCooldown =
              lastDecodedRef.current.code === decodedText &&
              now - lastDecodedRef.current.at < 2600;

            if (!isSameWithinCooldown) {
              lastDecodedRef.current = { code: decodedText, at: now };
              triggerDetection(decodedText, 'camera');
            }
          }
        }
      }

      if (!cancelled) {
        rafId = window.requestAnimationFrame((nextTs) => {
          void scanTick(nextTs);
        });
      }
    };

    rafId = window.requestAnimationFrame((ts) => {
      void scanTick(ts);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [isVisible, cameraState, triggerDetection]);

  useEffect(() => {
    return () => {
      if (flashTimeoutRef.current) {
        window.clearTimeout(flashTimeoutRef.current);
      }
    };
  }, []);

  const handleSwitchCamera = async () => {
    setCameraState('starting');
    try {
      const nextStream = await cameraManager.switchFacing();
      if (videoRef.current) {
        videoRef.current.srcObject = nextStream;
        await videoRef.current.play().catch(() => undefined);
      }
      setTorchOn(false);
      setCameraState('ready');
    } catch (err) {
      setCameraState('error');
      setCameraError(err instanceof Error ? err.message : 'Kamera değiştirilemedi.');
    }
  };

  const handleToggleTorch = async () => {
    const next = await cameraManager.toggleTorch();
    setTorchOn(next);
  };

  const handleTogglePause = () => {
    if (cameraState === 'paused') {
      setCameraState('ready');
    } else if (cameraState === 'ready') {
      setCameraState('paused');
    } else {
      void attachWarmStream();
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    triggerDetection(cleaned, 'manual');
    setManualCode('');
  };

  const fullscreenActive = isVisible && isFullscreen;
  const statusLabel = isOffline
    ? `Çevrimdışı (${pendingOfflineCount})`
    : cameraState === 'ready'
      ? 'Hazır'
      : cameraState === 'paused'
        ? 'Duraklatıldı'
        : cameraState === 'starting'
          ? 'Başlatılıyor'
          : 'Bekliyor';

  const statusDotClass = isOffline
    ? 'bg-amber-400'
    : cameraState === 'ready'
      ? 'bg-emerald-400'
      : cameraState === 'paused'
        ? 'bg-amber-400'
        : 'bg-slate-400';

  return (
    <div className={isVisible ? 'block' : 'hidden'} aria-hidden={!isVisible}>
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Always-On Continuous Camera Viewfinder */}
        <div className="xl:col-span-7 space-y-5">
          <div
            className={
              fullscreenActive
                ? 'fixed inset-0 z-50 h-[100dvh] w-screen bg-[#0c0e16] flex flex-col overflow-hidden select-none'
                : 'bg-slate-950 rounded-2xl overflow-hidden border border-slate-800 relative'
            }
          >
            {/* Viewfinder Top Controls */}
            {fullscreenActive ? (
              <div className="absolute top-0 inset-x-0 z-20 px-3 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pointer-events-none">
                <div className="pointer-events-auto max-w-3xl mx-auto flex items-center justify-between gap-2 px-3 py-2 rounded-full bg-slate-950/75 border border-white/15 backdrop-blur-md text-white shadow-lg">
                  <div className="flex items-center gap-2 pl-1 min-w-0">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${statusDotClass}`} />
                    <span className="text-xs font-semibold truncate">{statusLabel}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleSwitchCamera()}
                      title="Ön / Arka Kamera Değiştir"
                      aria-label="Ön veya arka kameraya geç"
                      className="min-w-[38px] min-h-[38px] rounded-full hover:bg-white/10 text-slate-100 transition-colors cursor-pointer flex items-center justify-center"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleTorch()}
                      title="Feneri Aç / Kapat"
                      aria-label="Feneri aç veya kapat"
                      className={`min-w-[38px] min-h-[38px] rounded-full transition-colors cursor-pointer flex items-center justify-center ${
                        torchOn
                          ? 'bg-amber-400 text-slate-950'
                          : 'hover:bg-white/10 text-slate-100'
                      }`}
                    >
                      <Flashlight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSoundEnabled((prev) => !prev)}
                      title="Sesli Uyarı"
                      aria-label={soundEnabled ? 'Sesli uyarıyı kapat' : 'Sesli uyarıyı aç'}
                      className="min-w-[38px] min-h-[38px] rounded-full hover:bg-white/10 text-slate-100 transition-colors cursor-pointer flex items-center justify-center"
                    >
                      {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleHaptics}
                      title={hapticsEnabled ? 'Titreşimi kapat' : 'Titreşimi aç'}
                      aria-label={hapticsEnabled ? 'Titreşimi kapat' : 'Titreşimi aç'}
                      aria-pressed={hapticsEnabled}
                      className={`min-w-[38px] min-h-[38px] rounded-full transition-colors cursor-pointer flex items-center justify-center ${
                        hapticsEnabled
                          ? 'bg-emerald-500/25 text-emerald-300'
                          : 'hover:bg-white/10 text-slate-400'
                      }`}
                    >
                      <Vibrate className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleTogglePause}
                      title={cameraState === 'paused' ? 'Taramaya Devam' : 'Duraklat'}
                      aria-label={cameraState === 'paused' ? 'Taramaya devam et' : 'Taramayı duraklat'}
                      className="min-w-[38px] min-h-[38px] rounded-full hover:bg-white/10 text-slate-100 transition-colors cursor-pointer flex items-center justify-center"
                    >
                      {cameraState === 'paused' ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setManualSheetOpen(false);
                        setIsFullscreen(false);
                      }}
                      title="Tam ekrandan çık (Esc)"
                      aria-label="Tam ekrandan çık"
                      className="ml-0.5 px-3 h-9 rounded-full bg-slate-800/90 hover:bg-slate-700 border border-white/10 text-xs font-semibold text-white transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Minimize2 className="w-3.5 h-3.5" />
                      Küçült
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-900/95 border-b border-slate-800 text-white">
                <div className="flex items-center gap-2.5 text-sm">
                  <Camera className="w-4 h-4 text-blue-400 shrink-0" />
                  <span className="font-semibold">
                    {cameraState === 'ready'
                      ? 'Kamera Sürekli Hazır (Arka Planda Açık)'
                      : cameraState === 'paused'
                        ? 'Tarama Beklemede (Kamera Sıcak)'
                        : cameraState === 'starting'
                          ? 'Kamera Başlatılıyor...'
                          : 'Kamera Bekleniyor'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSwitchCamera()}
                    title="Ön / Arka Kamera Değiştir"
                    aria-label="Ön veya arka kameraya geç"
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Kamera Çevir
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleTorch()}
                    title="Feneri Aç / Kapat"
                    aria-label="Feneri aç veya kapat"
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                      torchOn
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                  >
                    <Flashlight className="w-3.5 h-3.5" />
                    Fener
                  </button>
                  <button
                    type="button"
                    onClick={() => setSoundEnabled((prev) => !prev)}
                    title="Sesli Uyarı"
                    aria-label={soundEnabled ? 'Sesli uyarıyı kapat' : 'Sesli uyarıyı aç'}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                  >
                    {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleHaptics}
                    title={hapticsEnabled ? 'Titreşimi kapat' : 'Titreşimi aç'}
                    aria-label={hapticsEnabled ? 'Titreşimi kapat' : 'Titreşimi aç'}
                    aria-pressed={hapticsEnabled}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                      hapticsEnabled
                        ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/40'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-400'
                    }`}
                  >
                    <Vibrate className="w-3.5 h-3.5" />
                    Titreşim
                  </button>
                  <button
                    type="button"
                    onClick={handleTogglePause}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {cameraState === 'paused' ? 'Taramaya Devam' : 'Duraklat'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsFullscreen(true)}
                    title="Tam ekran aç"
                    aria-label="Tam ekran aç"
                    className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Tam Ekran
                  </button>
                </div>
              </div>
            )}

            {/* Live Video Surface (kept mounted so stream never closes!) */}
            <div
              className={`relative bg-[#0c0e16] flex items-center justify-center overflow-hidden ${
                fullscreenActive ? 'flex-1 min-h-0 w-full' : 'aspect-[16/10]'
              }`}
            >
              <video
                ref={videoRef}
                muted
                playsInline
                autoPlay
                className={`${
                  fullscreenActive ? 'absolute inset-0 ' : ''
                }w-full h-full object-cover transition-opacity duration-200 ${
                  cameraState === 'ready' || cameraState === 'paused'
                    ? 'opacity-100'
                    : 'opacity-20'
                }`}
              />
              <canvas ref={canvasRef} className="hidden" />

              {/* Scanning Reticle */}
              {cameraState === 'ready' && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6">
                  <div
                    className={`w-64 h-64 sm:w-72 sm:h-72 relative rounded-xl ${
                      fullscreenActive
                        ? 'shadow-[0_0_0_9999px_rgba(2,6,23,0.52)]'
                        : ''
                    }`}
                  >
                    <span className="absolute top-0 left-0 w-9 h-9 border-t-4 border-l-4 border-blue-400 rounded-tl-xl" />
                    <span className="absolute top-0 right-0 w-9 h-9 border-t-4 border-r-4 border-blue-400 rounded-tr-xl" />
                    <span className="absolute bottom-0 left-0 w-9 h-9 border-b-4 border-l-4 border-blue-400 rounded-bl-xl" />
                    <span className="absolute bottom-0 right-0 w-9 h-9 border-b-4 border-r-4 border-blue-400 rounded-br-xl" />
                    <div className="absolute inset-x-3 top-3 bottom-3 overflow-hidden">
                      <div className="h-0.5 w-full bg-gradient-to-r from-transparent via-blue-400 to-transparent animate-scan-line" />
                    </div>
                  </div>
                  {!flash && (
                    <p className="mt-4 px-3.5 py-1 rounded-full bg-slate-950/75 border border-white/15 text-xs font-medium text-slate-200 backdrop-blur-sm">
                      QR kodu çerçevenin içine hizalayın
                    </p>
                  )}
                </div>
              )}

              {/* Camera Error / Fallback Overlay */}
              {cameraState === 'error' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 bg-slate-950/85 text-white">
                  <CameraOff className="w-10 h-10 text-slate-400 mb-3" />
                  <p className="text-base font-semibold mb-1.5">Kamera Kullanılamıyor</p>
                  <p className="text-sm text-slate-300 max-w-md mb-5">
                    {cameraError || 'Kamera izni verilmedi veya cihazda kamera bulunamadı.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => void attachWarmStream()}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-sm font-semibold text-white transition-colors cursor-pointer"
                  >
                    Kamerayı Tekrar Dene
                  </button>
                </div>
              )}

              {/* Non-Blocking Live Check-In Result Feedback (camera stays running underneath!) */}
              {flash &&
                (flash.result === 'approved' || flash.result === 'reentry' ? (
                  <div
                    key={flash.id}
                    role="status"
                    aria-live="assertive"
                    className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-emerald-500/40 border-[10px] border-emerald-400 shadow-[inset_0_0_120px_rgba(16,185,129,0.95)] animate-approved-green-light"
                  >
                    <div className="w-40 h-40 rounded-full bg-emerald-400/35 border-4 border-emerald-300 flex items-center justify-center shadow-[0_0_80px_rgba(74,222,128,0.85)]">
                      <div className="w-24 h-24 rounded-full bg-emerald-400 shadow-[0_0_52px_rgba(74,222,128,1)]" />
                    </div>
                    <span className="sr-only">Onaylandı</span>
                  </div>
                ) : (
                  <div
                    key={flash.id}
                    role="status"
                    aria-live="assertive"
                    className={`absolute inset-x-4 z-30 rounded-xl px-5 py-4 shadow-2xl backdrop-blur-md transition-all duration-150 ${
                      fullscreenActive
                        ? 'bottom-[max(6.25rem,calc(env(safe-area-inset-bottom)+5.25rem))] max-w-xl mx-auto'
                        : 'bottom-4'
                    } ${RESULT_META[flash.result].bannerClass}`}
                  >
                    <div className="flex items-start gap-3.5">
                      {flash.result === 'duplicate' ? (
                        <ShieldAlert className="w-7 h-7 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-7 h-7 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-base font-bold">
                            {RESULT_META[flash.result].label}
                          </span>
                          <span className="text-xs font-mono opacity-90">
                            · {flash.ticketCode}
                          </span>
                        </div>
                        {flash.holderName && (
                          <p className="text-sm font-semibold mt-0.5 truncate">
                            {flash.holderName} · {flash.category}
                          </p>
                        )}
                        <p className="text-xs opacity-90 mt-0.5">{flash.reason}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFlash(null)}
                        aria-label="Uyarıyı kapat"
                        className="p-1 rounded-full hover:bg-white/20 text-white cursor-pointer shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}

              {/* Fullscreen Floating Bottom HUD Pill + Inline Manual Sheet */}
              {fullscreenActive && (
                <div className="absolute bottom-0 inset-x-0 z-20 px-3 sm:px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pointer-events-none">
                  <div className="max-w-3xl mx-auto flex flex-col gap-2.5 pointer-events-auto">
                    {manualSheetOpen && scanner.canManualCheckIn && (
                      <form
                        onSubmit={(e) => {
                          handleManualSubmit(e);
                          setManualSheetOpen(false);
                        }}
                        className="rounded-2xl bg-slate-950/90 border border-white/15 backdrop-blur-md p-3.5 text-white shadow-xl space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-200">
                            Manuel Bilet Kodu
                          </span>
                          <button
                            type="button"
                            onClick={() => setManualSheetOpen(false)}
                            aria-label="Manuel girişi kapat"
                            className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            autoFocus
                            value={manualCode}
                            onChange={(e) => setManualCode(e.target.value)}
                            aria-label="Manuel bilet kodu girin"
                            placeholder="Örn: KAPI-VIP-1001"
                            className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-sm uppercase placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <button
                            type="submit"
                            disabled={!manualCode.trim()}
                            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            Doğrula
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-full bg-slate-950/80 border border-white/15 backdrop-blur-md text-white shadow-lg">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">
                          {scanner.gateName} · <span className="font-mono">{scanner.accessCode}</span>
                        </p>
                        <p className="text-xs font-mono tabular-nums text-slate-300">
                          {recentScans.length} okutma
                        </p>
                      </div>
                      {scanner.canManualCheckIn && (
                        <button
                          type="button"
                          onClick={() => setManualSheetOpen((prev) => !prev)}
                          className="px-3.5 h-9 rounded-full bg-slate-800/90 hover:bg-slate-700 border border-white/10 text-xs font-semibold text-white transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Keyboard className="w-3.5 h-3.5" />
                          Manuel Kod
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Fast Manual / USB Barcode Scanner Input */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <div className="flex items-center justify-between gap-4 mb-3">
              <div className="flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-slate-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Hızlı Kod / El Barkod Okuyucu Girişi
                </h3>
              </div>
              <span className="text-xs text-slate-500">
                {scanner.canManualCheckIn
                  ? 'Enter ile anında onaylar'
                  : 'Manuel giriş yetkiniz kapalı'}
              </span>
            </div>

            <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                disabled={!scanner.canManualCheckIn}
                aria-label="Manuel bilet kodu girin"
                placeholder={
                  scanner.canManualCheckIn
                    ? 'Bilet kodunu yazın veya barkod okuyucuyla okutun (örn. KAPI-VIP-1001)'
                    : 'Bu görevli profili yalnızca kamera ile QR okuyabilir'
                }
                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-950 font-mono text-sm uppercase focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-100 disabled:text-slate-400"
              />
              <button
                type="submit"
                disabled={!scanner.canManualCheckIn || !manualCode.trim()}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                Bileti Doğrula
              </button>
            </form>
          </div>
        </div>

        {/* Right: Scanner Permissions & Live Session Log */}
        <div className="xl:col-span-5 space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <p className="text-xs text-slate-500">Aktif Okuma İstasyonu</p>
                <h3 className="text-base font-bold text-slate-950 mt-0.5">
                  {scanner.label}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {scanner.gateName} · Kod:{' '}
                  <span className="font-mono font-semibold text-slate-800">
                    {scanner.accessCode}
                  </span>
                </p>
              </div>
              {isOffline && (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
                  <WifiOff className="w-3.5 h-3.5" />
                  Çevrimdışı ({pendingOfflineCount})
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-4 text-xs">
              <div>
                <p className="text-slate-500">Yetkili Kategoriler</p>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {scanner.allowedCategories.join(' · ')}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Özel Yetkiler</p>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {[
                    scanner.canManualCheckIn ? 'Manuel Giriş' : null,
                    scanner.canAllowReEntry ? 'Tekrar Giriş' : null,
                    scanner.canViewLiveStats ? 'İstatistik' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Yalnızca QR Okuma'}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950">Son Okutulan Biletler</h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {recentScans.length} kayıt
              </span>
            </div>

            {recentScans.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-slate-500">
                Kamera QR kodunu gördüğünde sonuçlar anında burada listelenir.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
                {recentScans.slice(0, 12).map((item) => (
                  <li
                    key={item.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-950 truncate">
                          {item.holderName || item.ticketCode}
                        </span>
                        <span className="text-xs font-mono text-slate-500 shrink-0">
                          {item.ticketCode}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {item.category} · {item.gateName}
                        {item.offlineSynced ? ' · Çevrimdışı' : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`text-xs font-semibold ${RESULT_META[item.result].textClass}`}
                      >
                        {RESULT_META[item.result].label}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-slate-400 mt-0.5">
                        {formatShortTimeTr(item.scannedAtIso)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
