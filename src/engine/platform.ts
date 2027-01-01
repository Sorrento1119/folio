import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { StatusBar, Style } from '@capacitor/status-bar';

export interface SaveFileResult {
  savedTo: 'native' | 'browser';
  uri?: string;
  fileName: string;
}

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isAndroidApp(): boolean {
  try {
    return Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

/**
 * Configure native Android status bar so it matches the light studio header cleanly.
 * Safe no-op on web and desktop browsers.
 */
export async function initNativePlatform(): Promise<void> {
  if (!isNativePlatform()) return;
  try {
    await StatusBar.setStyle({ style: Style.Light });
    if (isAndroidApp()) {
      await StatusBar.setBackgroundColor({ color: '#FFFFFF' });
      await StatusBar.setOverlaysWebView({ overlay: false });
    }
  } catch {
    // Non-fatal on devices that do not support StatusBar theming
  }
}

/**
 * Convert a Blob to a raw base64 string (without data: prefix) in bounded chunks
 * so large lossless photobook PDFs and .folio archives do not overflow the call stack.
 */
async function blobToBase64Chunks(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000; // 32 KB chunks
  let binary = '';
  const parts: string[] = [];

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary = String.fromCharCode(...slice);
    parts.push(binary);
  }
  return btoa(parts.join(''));
}

/**
 * Write a binary Blob to a temporary/document location in Capacitor Filesystem.
 * For very large files (> 12 MB), writes in appended chunks to keep peak memory lower.
 */
async function writeNativeBlob(
  blob: Blob,
  fileName: string,
  directory: Directory
): Promise<string> {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, '_');
  const targetPath = `Folio/${safeName}`;

  try {
    await Filesystem.mkdir({
      path: 'Folio',
      directory,
      recursive: true,
    });
  } catch {
    // Directory may already exist
  }

  // Write in 3 MB byte chunks (aligned to multiples of 3 bytes for clean base64 concatenation)
  const chunkBytes = 3 * 1024 * 1024;
  if (blob.size <= chunkBytes) {
    const data = await blobToBase64Chunks(blob);
    const written = await Filesystem.writeFile({
      path: targetPath,
      data,
      directory,
    });
    return written.uri;
  }

  let offset = 0;
  let first = true;
  let uri = '';
  while (offset < blob.size) {
    const end = Math.min(offset + chunkBytes, blob.size);
    const part = blob.slice(offset, end);
    const base64Part = await blobToBase64Chunks(part);
    if (first) {
      const written = await Filesystem.writeFile({
        path: targetPath,
        data: base64Part,
        directory,
      });
      uri = written.uri;
      first = false;
    } else {
      await Filesystem.appendFile({
        path: targetPath,
        data: base64Part,
        directory,
      });
    }
    offset = end;
  }
  return uri;
}

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Save a Blob natively on Android (Documents/Folio/...) or via browser download on web/desktop.
 * Preserves byte-exact original quality with zero re-encoding.
 */
export async function saveBinaryFile(blob: Blob, fileName: string): Promise<SaveFileResult> {
  if (isNativePlatform()) {
    try {
      const uri = await writeNativeBlob(blob, fileName, Directory.Documents);
      return { savedTo: 'native', uri, fileName };
    } catch {
      // Fallback to Cache + native Share sheet if Scoped Storage restricts Documents on older/managed devices
      const uri = await writeNativeBlob(blob, fileName, Directory.Cache);
      await Share.share({
        title: fileName,
        url: uri,
        dialogTitle: `Save ${fileName}`,
      });
      return { savedTo: 'native', uri, fileName };
    }
  }

  triggerBrowserDownload(blob, fileName);
  return { savedTo: 'browser', fileName };
}

/**
 * Share a generated PDF, image, or .folio project file via Android's native share sheet,
 * or via the Web Share API when supported on mobile browsers. Falls back to saving if unavailable.
 */
export async function shareBinaryFile(
  blob: Blob,
  fileName: string,
  mimeType: string,
  title?: string
): Promise<'shared' | 'saved'> {
  if (isNativePlatform()) {
    const uri = await writeNativeBlob(blob, fileName, Directory.Cache);
    await Share.share({
      title: title || fileName,
      url: uri,
      dialogTitle: title || `Share ${fileName}`,
    });
    return 'shared';
  }

  // Mobile web browsers with Web Share Level 2 file support
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
  };
  if (typeof nav.share === 'function' && typeof nav.canShare === 'function') {
    const file = new File([blob], fileName, { type: mimeType });
    if (nav.canShare({ files: [file] })) {
      await nav.share({
        title: title || fileName,
        files: [file],
      });
      return 'shared';
    }
  }

  triggerBrowserDownload(blob, fileName);
  return 'saved';
}

export function canShareFiles(): boolean {
  if (isNativePlatform()) return true;
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
  };
  return typeof nav.share === 'function' && typeof nav.canShare === 'function';
}
