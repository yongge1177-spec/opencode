import { useEffect } from 'react';
import { HorusFloatWidget } from './HorusFloatWidget';

/**
 * Halaman khusus untuk jendela aksesibilitas Android (?horus_overlay=1): hanya widget Horus di atas
 * latar transparan, supaya tampil di atas aplikasi lain dengan wajah dan panel yang sama seperti di dalam app.
 */
export function OverlayFloatPage() {
  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.margin = '0';
    document.body.style.overflow = 'hidden';
  }, []);
  return <HorusFloatWidget overlay pageContext="overlay" />;
}
