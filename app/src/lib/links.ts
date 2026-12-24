// Opening and sharing links: inside the app (in-app page), outside (the phone's browser), or the share sheet.
import { InAppBrowser, DefaultWebViewOptions } from '@capacitor/inappbrowser'
import { Share } from '@capacitor/share'
import { isNative } from '../search/core'

export async function openInside(url: string) {
  if (!isNative()) { window.open(url, '_blank', 'noopener'); return }
  await InAppBrowser.openInWebView({ url, options: DefaultWebViewOptions })
}
export async function openOutside(url: string) {
  if (!isNative()) { window.open(url, '_blank', 'noopener'); return }
  await InAppBrowser.openInExternalBrowser({ url })
}
/** Returns false when there is no share sheet (the caller then copies the link). */
export async function shareLink(title: string, url: string): Promise<boolean> {
  if (isNative()) { await Share.share({ title, text: title, url, dialogTitle: title }); return true }
  if (navigator.share) { await navigator.share({ title, url }); return true }
  return false
}

// Links the user marked as broken, kept on this device and shown with a mark in later searches.
const BKEY = 'omni.broken.v1'
export function brokenSet(): Set<string> { try { return new Set(JSON.parse(localStorage.getItem(BKEY) || '[]')) } catch { return new Set() } }
export function setBroken(key: string, on: boolean) {
  const s = brokenSet(); if (on) s.add(key); else s.delete(key)
  try { localStorage.setItem(BKEY, JSON.stringify([...s].slice(-2000))) } catch { /* fine */ }
}
