import { Capacitor, registerPlugin } from '@capacitor/core';

interface HorusNativePlugin {
  saveFile(options: { filename: string; data: string; mimeType?: string }): Promise<{ uri?: string; path?: string }>;
}

const HorusNative = registerPlugin<HorusNativePlugin>('HorusNative');

function safeFilename(filename: string): string {
  const cleaned = filename.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim();
  return cleaned || 'horus-download';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error('Gagal membaca file download'));
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.slice(result.indexOf(',') + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

function browserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeFilename(filename);
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function saveBlobToDownloads(blob: Blob, filename: string): Promise<void> {
  const cleanName = safeFilename(filename);
  if (!Capacitor.isNativePlatform()) {
    browserDownload(blob, cleanName);
    return;
  }

  showToast(`Sedang mendownload ${cleanName}`);
  try {
    const data = await blobToBase64(blob);
    await HorusNative.saveFile({
      filename: cleanName,
      data,
      mimeType: blob.type || 'application/octet-stream',
    });
    showToast(`Selesai: ${cleanName} ada di folder Download`);
  } catch (error) {
    showToast(`Gagal menyimpan ${cleanName}`);
    throw error;
  }
}

function showToast(message: string): void {
  document.getElementById('horus-download-toast')?.remove();
  const toast = document.createElement('div');
  toast.id = 'horus-download-toast';
  toast.setAttribute('role', 'status');
  toast.textContent = message;
  toast.style.cssText =
    'position:fixed;left:16px;right:16px;bottom:96px;z-index:2147483647;margin:auto;max-width:360px;' +
    'padding:12px 16px;border-radius:16px;background:#18181b;color:#fff;font-size:13px;text-align:center';
  document.body.appendChild(toast);
  window.setTimeout(() => toast.remove(), 3500);
}

export async function downloadUrlToDownloads(url: string, filename: string): Promise<void> {
  if (Capacitor.isNativePlatform()) showToast(`Sedang mendownload ${safeFilename(filename)}`);
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Download gagal (${response.status})`);
    await saveBlobToDownloads(await response.blob(), filename);
  } catch (error) {
    if (Capacitor.isNativePlatform()) showToast(`Gagal mendownload ${safeFilename(filename)}`);
    throw error;
  }
}

export async function downloadTextToDownloads(
  filename: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8',
): Promise<void> {
  await saveBlobToDownloads(new Blob([content], { type: mimeType }), filename);
}
