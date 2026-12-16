export interface ImageCompressOptions {
  maxWidth: number;
  maxHeight: number;
  quality?: number;
  squareCrop?: boolean;
}

export async function compressImageFile(
  file: File,
  options: ImageCompressOptions
): Promise<string> {
  const { maxWidth, maxHeight, quality = 0.85, squareCrop = false } = options;

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Não foi possível ler a imagem selecionada.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao carregar arquivo de imagem.'));
    reader.readAsDataURL(file);
  });

  return compressDataUrlToLimit(dataUrl, { maxWidth, maxHeight, quality, squareCrop });
}

export async function compressDataUrlToLimit(
  dataUrl: string,
  options: ImageCompressOptions & { maxChars?: number }
): Promise<string> {
  const {
    maxWidth,
    maxHeight,
    quality = 0.85,
    squareCrop = false,
    maxChars = 650_000,
  } = options;

  if (!dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Formato de imagem inválido ou corrompido.'));
    el.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  const drawResized = (wLimit: number, hLimit: number, q: number): string => {
    if (squareCrop) {
      const size = Math.min(img.width, img.height);
      const sx = Math.max(0, Math.floor((img.width - size) / 2));
      const sy = Math.max(0, Math.floor((img.height - size) / 2));
      const targetSize = Math.min(wLimit, hLimit);
      canvas.width = targetSize;
      canvas.height = targetSize;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, sx, sy, size, size, 0, 0, targetSize, targetSize);
    } else {
      let targetW = img.width;
      let targetH = img.height;
      if (targetW > wLimit || targetH > hLimit) {
        const ratio = Math.min(wLimit / targetW, hLimit / targetH);
        targetW = Math.max(1, Math.round(targetW * ratio));
        targetH = Math.max(1, Math.round(targetH * ratio));
      }
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, targetW, targetH);
    }
    return canvas.toDataURL('image/jpeg', q);
  };

  let result = drawResized(maxWidth, maxHeight, quality);
  let curW = maxWidth;
  let curH = maxHeight;
  let curQ = quality;
  let attempts = 0;

  while (result.length > maxChars && attempts < 6) {
    attempts += 1;
    if (curQ > 0.55) {
      curQ = Math.max(0.5, curQ - 0.12);
    } else {
      curW = Math.max(320, Math.round(curW * 0.78));
      curH = Math.max(240, Math.round(curH * 0.78));
    }
    result = drawResized(curW, curH, curQ);
  }

  return result;
}
