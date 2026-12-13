import { Capacitor } from '@capacitor/core';
import { downloadUrlToDownloads } from './nativeDownloads';

// Di dalam APK Horus, unduhan diteruskan ke Android (folder Download + notifikasi).
// Di browser biasa file ini tidak mengubah apa pun.
interface HorusAndroidBridge {
  download(url: string, name: string): void;
  saveBase64(name: string, base64: string): void;
}

// APK Capacitor menyimpan lewat plugin HorusNative; APK WebView memakai window.HorusAndroid
const capacitorBridge: HorusAndroidBridge = {
  download: (url, name) => void downloadUrlToDownloads(url, name).catch(() => {}),
  saveBase64: () => {},
};

const bridge = Capacitor.isNativePlatform()
  ? capacitorBridge
  : (window as unknown as { HorusAndroid?: HorusAndroidBridge }).HorusAndroid;

function fileName(anchor: HTMLAnchorElement, url: URL): string {
  const fromQuery = url.searchParams.get('path') || url.searchParams.get('name') || '';
  return anchor.getAttribute('download') || (fromQuery || url.pathname).split('/').pop() || 'horus-download';
}

function handOff(anchor: HTMLAnchorElement): boolean {
  if (!bridge || !anchor.hasAttribute('download') || !anchor.href) return false;
  const url = new URL(anchor.href, window.location.href);
  const name = fileName(anchor, url);
  // Capacitor bisa mengambil blob:/data: sendiri lewat fetch
  if (url.protocol === 'http:' || url.protocol === 'https:' || bridge === capacitorBridge) {
    bridge.download(url.href, name);
    return true;
  }
  // blob:/data: hanya ada di dalam halaman, jadi isinya yang dikirim
  void fetch(url.href)
    .then((res) => res.blob())
    .then((blob) => {
      const reader = new FileReader();
      reader.onload = () => bridge.saveBase64(name, String(reader.result).split(',')[1] || '');
      reader.readAsDataURL(blob);
    })
    .catch(() => window.alert(`Gagal mendownload ${name}`));
  return true;
}

if (bridge) {
  document.addEventListener(
    'click',
    (event) => {
      const anchor = (event.target as Element | null)?.closest?.('a');
      if (anchor && handOff(anchor as HTMLAnchorElement)) event.preventDefault();
    },
    true,
  );
  // Anchor yang di-click() tanpa dipasang ke halaman tidak lewat listener di atas
  const originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
    if (!this.isConnected && handOff(this)) return;
    originalClick.call(this);
  };
}
