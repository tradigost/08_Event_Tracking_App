import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Flashlight,
  Keyboard,
  RefreshCw,
  ShieldAlert,
  Volume2,
  VolumeX,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { cameraManager } from '../services/cameraManager';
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
  onDetectPayload,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onDetectRef = useRef(onDetectPayload);
  onDetectRef.current = onDetectPayload;

  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'ready' | 'paused' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [torchOn, setTorchOn] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [flash, setFlash] = useState<FlashBanner | null>(null);

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const lastDecodedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const flashTimeoutRef = useRef<number | null>(null);

  const triggerDetection = useCallback((rawPayload: string, source: ScanSource) => {
    const outcome = onDetectRef.current(rawPayload, source);
    if (soundRef.current) {
      playFeedbackTone(outcome.result);
    }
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
    }, 2400);
  }, []);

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

  return (
    <div className={isVisible ? 'block' : 'hidden'} aria-hidden={!isVisible}>
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Always-On Continuous Camera Viewfinder */}
        <div className="xl:col-span-7 space-y-5">
          <div className="bg-slate-950 rounded-2xl overflow-hidden border border-slate-800 relative">
            {/* Viewfinder Top Controls */}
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
                  onClick={handleTogglePause}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {cameraState === 'paused' ? 'Taramaya Devam' : 'Duraklat'}
                </button>
              </div>
            </div>

            {/* Live Video Surface (kept mounted so stream never closes!) */}
            <div className="relative aspect-[16/10] bg-slate-950 flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                muted
                playsInline
                autoPlay
                className={`w-full h-full object-cover transition-opacity duration-200 ${
                  cameraState === 'ready' || cameraState === 'paused'
                    ? 'opacity-100'
                    : 'opacity-20'
                }`}
              />
              <canvas ref={canvasRef} className="hidden" />

              {/* Scanning Reticle */}
              {cameraState === 'ready' && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-56 h-56 sm:w-64 sm:h-64 relative">
                    <span className="absolute top-0 left-0 w-9 h-9 border-t-4 border-l-4 border-blue-400 rounded-tl-xl" />
                    <span className="absolute top-0 right-0 w-9 h-9 border-t-4 border-r-4 border-blue-400 rounded-tr-xl" />
                    <span className="absolute bottom-0 left-0 w-9 h-9 border-b-4 border-l-4 border-blue-400 rounded-bl-xl" />
                    <span className="absolute bottom-0 right-0 w-9 h-9 border-b-4 border-r-4 border-blue-400 rounded-br-xl" />
                    <div className="absolute inset-x-3 top-3 bottom-3 overflow-hidden">
                      <div className="h-0.5 w-full bg-gradient-to-r from-transparent via-blue-400 to-transparent animate-scan-line" />
                    </div>
                  </div>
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

              {/* Non-Blocking Live Check-In Result Banner (camera stays running underneath!) */}
              {flash && (
                <div
                  key={flash.id}
                  role="status"
                  aria-live="assertive"
                  className={`absolute inset-x-4 bottom-4 rounded-xl px-5 py-4 shadow-2xl backdrop-blur-md transition-all duration-150 ${RESULT_META[flash.result].bannerClass}`}
                >
                  <div className="flex items-start gap-3.5">
                    {flash.result === 'approved' || flash.result === 'reentry' ? (
                      <CheckCircle2 className="w-7 h-7 shrink-0 mt-0.5" />
                    ) : flash.result === 'duplicate' ? (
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
