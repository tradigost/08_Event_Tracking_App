// Persistent Camera Stream Manager
// Acquires MediaStream ONCE and keeps it warm in the background across view switches
// and consecutive scans so the camera never flickers, re-initializes, or closes between tickets.

export type CameraFacing = 'environment' | 'user';

class PersistentCameraManager {
  private stream: MediaStream | null = null;
  private facing: CameraFacing = 'environment';
  private torchOn = false;
  private activePromise: Promise<MediaStream> | null = null;
  private listeners = new Set<() => void>();

  public subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private notify(): void {
    for (const cb of this.listeners) cb();
  }

  public isWarm(): boolean {
    return Boolean(
      this.stream &&
        this.stream.getVideoTracks().some((t) => t.readyState === 'live')
    );
  }

  public getFacing(): CameraFacing {
    return this.facing;
  }

  public isTorchOn(): boolean {
    return this.torchOn;
  }

  public getStream(): MediaStream | null {
    return this.isWarm() ? this.stream : null;
  }

  public async ensureStream(preferredFacing?: CameraFacing): Promise<MediaStream> {
    if (preferredFacing && preferredFacing !== this.facing) {
      this.facing = preferredFacing;
      this.release();
    }

    if (this.isWarm() && this.stream) {
      return this.stream;
    }

    if (this.activePromise) {
      return this.activePromise;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Bu tarayıcıda kamera erişimi desteklenmiyor veya HTTPS gerekiyor.');
    }

    this.activePromise = (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: this.facing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        this.stream = stream;
        this.torchOn = false;
        this.notify();
        return stream;
      } catch {
        // Fallback to any available camera
        const fallback = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
        this.stream = fallback;
        this.torchOn = false;
        this.notify();
        return fallback;
      } finally {
        this.activePromise = null;
      }
    })();

    return this.activePromise;
  }

  public async switchFacing(): Promise<MediaStream> {
    const next: CameraFacing = this.facing === 'environment' ? 'user' : 'environment';
    return this.ensureStream(next);
  }

  public async toggleTorch(): Promise<boolean> {
    const track = this.stream?.getVideoTracks()[0];
    if (!track) return false;
    try {
      const capabilities = track.getCapabilities?.() as { torch?: boolean } | undefined;
      if (!capabilities?.torch) return false;
      const next = !this.torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      this.torchOn = next;
      this.notify();
      return next;
    } catch {
      return false;
    }
  }

  public release(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
      this.torchOn = false;
      this.notify();
    }
  }
}

export const cameraManager = new PersistentCameraManager();
