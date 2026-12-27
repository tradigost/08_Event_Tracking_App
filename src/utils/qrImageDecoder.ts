import { decodeQrFromRgbaBuffer } from './masterQr';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|svg|gif|bmp)$/i;
const QUIET_ZONE_PX = 24;

interface NativeBarcodeDetector {
  detect: (source: HTMLCanvasElement) => Promise<Array<{ rawValue?: string }>>;
}

type BarcodeDetectorConstructor = new (opts: {
  formats: string[];
}) => NativeBarcodeDetector;

function validateImageFile(file: File): void {
  if (!file || file.size === 0) {
    throw new Error('Seçilen görsel dosyası boş veya okunamıyor.');
  }
  const hasMime = typeof file.type === 'string' && file.type.trim().length > 0;
  const isImageMime = hasMime && file.type.toLowerCase().startsWith('image/');
  const isImageExt = !hasMime && ALLOWED_IMAGE_EXT_REGEX.test(file.name);

  if (!isImageMime && !isImageExt) {
    throw new Error(
      'Geçersiz dosya formatı. Lütfen PNG, JPEG, WebP, SVG, GIF veya BMP görseli seçin.'
    );
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Görsel dosyası en fazla 10 MB olabilir.');
  }
}

function loadImageElement(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new Error(
          'Görsel dosyası yüklenemedi. Dosyanın bozuk olmadığından emin olun.'
        )
      );
    img.src = objectUrl;
  });
}

function renderToWhiteCanvas(
  img: HTMLImageElement,
  drawWidth: number,
  drawHeight: number,
  crispScaling: boolean
): HTMLCanvasElement {
  const safeW = Math.max(1, Math.round(drawWidth));
  const safeH = Math.max(1, Math.round(drawHeight));
  const canvas = document.createElement('canvas');
  canvas.width = safeW + QUIET_ZONE_PX * 2;
  canvas.height = safeH + QUIET_ZONE_PX * 2;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Tarayıcı görsel işleme bağlamı (Canvas) başlatılamadı.');
  }

  // Fill solid white background before drawing so transparent PNGs/SVGs decode cleanly
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.imageSmoothingEnabled = !crispScaling;
  ctx.drawImage(img, QUIET_ZONE_PX, QUIET_ZONE_PX, safeW, safeH);
  return canvas;
}

async function tryBarcodeDetector(canvas: HTMLCanvasElement): Promise<string | null> {
  const DetectorCtor = (
    window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }
  ).BarcodeDetector;
  if (!DetectorCtor) return null;

  try {
    const detector = new DetectorCtor({ formats: ['qr_code'] });
    const results = await detector.detect(canvas);
    for (const item of results) {
      const value = item.rawValue?.trim();
      if (value) return value;
    }
  } catch {
    // Unsupported format or browser quirk — fall back to jsQR
  }
  return null;
}

function tryJsQrOnCanvas(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return decodeQrFromRgbaBuffer(imgData.data, imgData.width, imgData.height);
}

/**
 * Decodes a QR code string from an uploaded browser image File.
 * Uses white quiet-zone padding for transparent PNGs/SVGs, BarcodeDetector when available,
 * and multi-pass jsQR fallback.
 */
export async function decodeQrFromImageFile(file: File): Promise<string> {
  validateImageFile(file);

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const naturalW = img.naturalWidth || img.width || 512;
    const naturalH = img.naturalHeight || img.height || 512;
    const maxDim = Math.max(naturalW, naturalH);

    // Pass 1: Fit within 1024px max dimension on a white-backed quiet-zone canvas
    const pass1Scale = maxDim > 1024 ? 1024 / maxDim : 1;
    const pass1Canvas = renderToWhiteCanvas(
      img,
      naturalW * pass1Scale,
      naturalH * pass1Scale,
      false
    );

    const detectedNative = await tryBarcodeDetector(pass1Canvas);
    if (detectedNative) {
      return detectedNative;
    }

    const pass1JsQr = tryJsQrOnCanvas(pass1Canvas);
    if (pass1JsQr) {
      return pass1JsQr;
    }

    // Pass 2: Crisp 2x upscale for small images (<300px) or 512px downscale for larger photos
    const isSmall = maxDim < 300;
    const pass2Scale = isSmall ? 2 : 512 / maxDim;
    const pass2Canvas = renderToWhiteCanvas(
      img,
      naturalW * pass2Scale,
      naturalH * pass2Scale,
      isSmall
    );

    const pass2JsQr = tryJsQrOnCanvas(pass2Canvas);
    if (pass2JsQr) {
      return pass2JsQr;
    }

    throw new Error(
      'Görselde okunabilir bir QR kod bulunamadı. Lütfen net bir QR görseli seçin veya kodu elle girin.'
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
