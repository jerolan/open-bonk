import jsQR from 'jsqr';
import qrcode from 'qrcode-generator';

/** Draws a QR code with its quiet zone, in whole pixels so cameras get sharp edges. */
export function drawQr(canvas: HTMLCanvasElement, text: string): void {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const scale = Math.max(3, Math.floor(840 / (n + 8)));
  canvas.width = canvas.height = (n + 8) * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect((c + 4) * scale, (r + 4) * scale, scale, scale);
}

export type CameraProblem = 'insecure' | 'refused' | 'missing';

const LOOK_MS = 120;

/** Looks for QR codes with the back camera. Pictures never leave this function. */
export class QrCamera {
  private stream: MediaStream | undefined;
  private timer = 0;
  private turn = 0;

  get on(): boolean {
    return !!this.stream;
  }

  /** `read` is called with every code seen, and says whether it was the right one. */
  async start(video: () => HTMLVideoElement | null, read: (text: string) => boolean): Promise<CameraProblem | null> {
    this.stop();
    const turn = this.turn;
    if (!navigator.mediaDevices?.getUserMedia) return 'insecure';
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
    } catch (e) {
      return (e as DOMException).name === 'NotAllowedError' ? 'refused' : 'missing';
    }
    // Somebody left the screen while the browser was asking.
    if (turn !== this.turn) {
      stream.getTracks().forEach((t) => t.stop());
      return null;
    }
    this.stream = stream;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const look = () => {
      if (turn !== this.turn) return;
      const on = video();
      if (on && on.srcObject !== stream) {
        on.srcObject = stream;
        void on.play().catch(() => {});
      }
      if (on?.videoWidth) {
        // The middle square at full resolution: dense codes need every pixel.
        const side = Math.min(on.videoWidth, on.videoHeight);
        canvas.width = canvas.height = Math.min(side, 1080);
        ctx.drawImage(on, (on.videoWidth - side) / 2, (on.videoHeight - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const found = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
        if (found?.data && read(found.data)) return this.stop();
      }
      this.timer = window.setTimeout(look, LOOK_MS);
    };
    look();
    return null;
  }

  stop(): void {
    this.turn++;
    clearTimeout(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
  }
}
