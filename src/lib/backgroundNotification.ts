import { Capacitor, registerPlugin } from '@capacitor/core';

interface HorusNativeNotificationPlugin {
  requestNotificationPermission(): Promise<void>;
}

const HorusNative = registerPlugin<HorusNativeNotificationPlugin>('HorusNative');

export async function initializeBackgroundNotification(): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) return () => undefined;
  await HorusNative.requestNotificationPermission();
  return () => undefined;
}
