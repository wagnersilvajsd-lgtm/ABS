import { OperatorAttachment } from '../types/abs';

const MAX_NON_IMAGE_BYTES = 2.5 * 1024 * 1024; // 2.5 MB
const MAX_IMAGE_INPUT_BYTES = 12 * 1024 * 1024; // 12 MB before compression

export function formatAttachmentSize(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isImageAttachment(att: OperatorAttachment): boolean {
  return (att.mimeType || '').startsWith('image/') || att.dataUrl.startsWith('data:image/');
}

export function isPdfAttachment(att: OperatorAttachment): boolean {
  return (
    att.mimeType === 'application/pdf' ||
    att.name.toLowerCase().endsWith('.pdf') ||
    att.dataUrl.startsWith('data:application/pdf')
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler o arquivo.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro na leitura do arquivo.'));
    reader.readAsDataURL(file);
  });
}

function compressImageDataUrl(dataUrl: string, mimeType: string): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1400;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl, mimeType });
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const outMime = mimeType === 'image/png' && dataUrl.length < 250_000 ? 'image/png' : 'image/jpeg';
      const compressed = canvas.toDataURL(outMime, 0.8);
      if (compressed.length < dataUrl.length) {
        resolve({ dataUrl: compressed, mimeType: outMime });
      } else {
        resolve({ dataUrl, mimeType });
      }
    };
    img.onerror = () => resolve({ dataUrl, mimeType });
    img.src = dataUrl;
  });
}

export async function processAttachmentFiles(
  fileList: FileList | File[]
): Promise<{ attachments: OperatorAttachment[]; errors: string[] }> {
  const files = Array.from(fileList);
  const attachments: OperatorAttachment[] = [];
  const errors: string[] = [];

  for (const file of files) {
    const isImg = file.type.startsWith('image/');
    if (isImg && file.size > MAX_IMAGE_INPUT_BYTES) {
      errors.push(`"${file.name}" excede o limite de 12 MB para imagens.`);
      continue;
    }
    if (!isImg && file.size > MAX_NON_IMAGE_BYTES) {
      errors.push(`"${file.name}" excede o limite de 2,5 MB para documentos PDF/DOC.`);
      continue;
    }

    try {
      let dataUrl = await readFileAsDataUrl(file);
      let mimeType = file.type || 'application/octet-stream';

      if (isImg && file.type !== 'image/svg+xml') {
        const compressed = await compressImageDataUrl(dataUrl, mimeType);
        dataUrl = compressed.dataUrl;
        mimeType = compressed.mimeType;
      }

      const estimatedBytes = Math.round((dataUrl.length * 3) / 4);
      attachments.push({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        mimeType,
        size: isImg ? Math.min(file.size, estimatedBytes) : file.size,
        dataUrl,
        uploadedAt: new Date().toISOString()
      });
    } catch {
      errors.push(`Não foi possível processar o arquivo "${file.name}".`);
    }
  }

  return { attachments, errors };
}

export function downloadAttachmentFile(att: OperatorAttachment): void {
  const link = document.createElement('a');
  link.href = att.dataUrl;
  link.setAttribute('download', att.name);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
