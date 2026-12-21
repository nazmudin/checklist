// Helper gambar tanda tangan untuk Finding Form (Reviewed by / Approved by).
// Semua diproses di browser lalu disimpan sebagai data URL PNG transparan.

const MAX_SIGNATURE_WIDTH = 900;
const MAX_SIGNATURE_HEIGHT = 400;

export const isImageDataUrl = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('data:image/');

export const readStoredSignature = (storageKey: string) => {
  if (typeof window === 'undefined') return '';
  try {
    const stored = window.localStorage.getItem(storageKey);
    return isImageDataUrl(stored) ? stored : '';
  } catch {
    return '';
  }
};

// Potong canvas ke area yang berisi coretan (+ sedikit jarak) agar tanda tangan
// memenuhi kotak tanda tangan saat dicetak. Mengembalikan '' bila canvas kosong.
export const trimCanvasToDataUrl = (canvas: HTMLCanvasElement, padding = 12) => {
  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width === 0 || canvas.height === 0) return '';
  const { width, height } = canvas;
  const pixels = ctx.getImageData(0, 0, width, height).data;
  let minX = width; let minY = height; let maxX = -1; let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return '';

  const left = Math.max(0, minX - padding);
  const top = Math.max(0, minY - padding);
  const cropWidth = Math.min(width, maxX + padding + 1) - left;
  const cropHeight = Math.min(height, maxY + padding + 1) - top;
  const output = document.createElement('canvas');
  output.width = cropWidth;
  output.height = cropHeight;
  output.getContext('2d')?.drawImage(canvas, left, top, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
  return output.toDataURL('image/png');
};

const loadImageFromFile = (file: File) => new Promise<HTMLImageElement>((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
  image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Gambar tidak bisa dibaca. Gunakan file PNG atau JPG.')); };
  image.src = url;
});

// Foto/scan tanda tangan: perkecil, ubah latar putih jadi transparan, lalu potong ke area tanda tangan.
export const prepareUploadedSignature = async (file: File) => {
  if (!file.type.startsWith('image/')) throw new Error('Pilih file gambar (PNG atau JPG).');
  const image = await loadImageFromFile(file);
  const scale = Math.min(1, MAX_SIGNATURE_WIDTH / image.naturalWidth, MAX_SIGNATURE_HEIGHT / image.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung pengolahan gambar.');
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const luminance = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
    if (luminance >= 225) {
      pixels[i + 3] = 0;
    } else if (luminance > 175) {
      // Tepi tinta dibuat memudar halus, bukan terpotong kasar.
      pixels[i + 3] = Math.round(pixels[i + 3] * ((225 - luminance) / 50));
    }
  }
  ctx.putImageData(imageData, 0, 0);

  const dataUrl = trimCanvasToDataUrl(canvas, 6);
  if (!dataUrl) throw new Error('Tanda tangan tidak terdeteksi. Gunakan foto tinta gelap di atas kertas putih.');
  return dataUrl;
};
