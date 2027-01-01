import type { GpsCoordinate, ImageFormat } from '../types/photobook';

export interface ParsedImageHeader {
  format: ImageFormat;
  mimeType: string;
  widthPx: number;
  heightPx: number;
  exifOrientation: number; // 1..8
  orientedWidthPx: number;
  orientedHeightPx: number;
  captureTimestamp: number | null;
  gps: GpsCoordinate | null;
  cameraModel: string | null;
  iso: number | null;
  focalLengthMm: number | null;
  aperture: string | null;
  hasIccProfile: boolean;
  iccProfileName: string | null;
  hasAlpha: boolean;
}

export function detectFormatFromMagic(bytes: Uint8Array, fileName = ''): { format: ImageFormat; mimeType: string } {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { format: 'jpeg', mimeType: 'image/jpeg' };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { format: 'png', mimeType: 'image/png' };
  }
  if (
    bytes.length >= 12 &&
    ascii(bytes, 0, 4) === 'RIFF' &&
    ascii(bytes, 8, 4) === 'WEBP'
  ) {
    return { format: 'webp', mimeType: 'image/webp' };
  }
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a')) {
    return { format: 'gif', mimeType: 'image/gif' };
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return { format: 'bmp', mimeType: 'image/bmp' };
  }
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))
  ) {
    return { format: 'tiff', mimeType: 'image/tiff' };
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
    const brand = ascii(bytes, 8, 4).toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'avif'].includes(brand)) {
      return { format: 'heic', mimeType: brand === 'avif' ? 'image/avif' : 'image/heic' };
    }
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return { format: 'jpeg', mimeType: 'image/jpeg' };
  if (lower.endsWith('.png')) return { format: 'png', mimeType: 'image/png' };
  if (lower.endsWith('.webp')) return { format: 'webp', mimeType: 'image/webp' };
  if (lower.endsWith('.heic') || lower.endsWith('.heif')) return { format: 'heic', mimeType: 'image/heic' };
  if (lower.endsWith('.tif') || lower.endsWith('.tiff')) return { format: 'tiff', mimeType: 'image/tiff' };
  return { format: 'other', mimeType: 'application/octet-stream' };
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, offset + length);
  for (let i = offset; i < end; i++) {
    const c = bytes[i];
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out;
}

export function getOrientedDimensions(width: number, height: number, orientation: number): { width: number; height: number } {
  if (orientation >= 5 && orientation <= 8) {
    return { width: height, height: width };
  }
  return { width, height };
}

export function normalizeQuarterRotation(deg: number): 0 | 90 | 180 | 270 {
  const n = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  return (n === 90 || n === 180 || n === 270 ? n : 0);
}

export function getEffectiveAssetDimensions(asset: {
  widthPx: number;
  heightPx: number;
  exifOrientation: number;
  userRotationDeg?: number;
}): { width: number; height: number; aspectRatio: number } {
  const base = getOrientedDimensions(asset.widthPx, asset.heightPx, asset.exifOrientation);
  const rot = normalizeQuarterRotation(asset.userRotationDeg ?? 0);
  const width = rot === 90 || rot === 270 ? base.height : base.width;
  const height = rot === 90 || rot === 270 ? base.width : base.height;
  return {
    width,
    height,
    aspectRatio: width / Math.max(1, height),
  };
}

export function exifOrientationToCssTransform(orientation: number): string {
  switch (orientation) {
    case 2:
      return 'scaleX(-1)';
    case 3:
      return 'rotate(180deg)';
    case 4:
      return 'scaleY(-1)';
    case 5:
      return 'rotate(90deg) scaleX(-1)';
    case 6:
      return 'rotate(90deg)';
    case 7:
      return 'rotate(270deg) scaleX(-1)';
    case 8:
      return 'rotate(270deg)';
    default:
      return 'none';
  }
}

function readU16(view: DataView, offset: number, le: boolean): number {
  if (offset + 2 > view.byteLength) return 0;
  return view.getUint16(offset, le);
}

function readU32(view: DataView, offset: number, le: boolean): number {
  if (offset + 4 > view.byteLength) return 0;
  return view.getUint32(offset, le);
}

function readRational(view: DataView, offset: number, le: boolean): number {
  if (offset + 8 > view.byteLength) return 0;
  const num = view.getUint32(offset, le);
  const den = view.getUint32(offset + 4, le);
  return den === 0 ? 0 : num / den;
}

function readString(bytes: Uint8Array, offset: number, count: number): string {
  const end = Math.min(bytes.length, offset + count);
  let s = '';
  for (let i = offset; i < end; i++) {
    if (bytes[i] === 0) break;
    s += String.fromCharCode(bytes[i]);
  }
  return s.trim();
}

function parseExifDate(dateStr: string): number | null {
  // Format: "YYYY:MM:DD HH:MM:SS"
  const m = /^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(dateStr.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const min = Number(m[5]);
  const sec = Number(m[6]);
  if (year < 1900 || year > 2100) return null;
  const ts = new Date(year, month, day, hour, min, sec).getTime();
  return Number.isFinite(ts) ? ts : null;
}

interface ExifInfo {
  orientation: number;
  captureTimestamp: number | null;
  gps: GpsCoordinate | null;
  cameraModel: string | null;
  iso: number | null;
  focalLengthMm: number | null;
  aperture: string | null;
}

function parseTiffExifBlock(bytes: Uint8Array, startOffset: number, length: number): ExifInfo {
  const info: ExifInfo = {
    orientation: 1,
    captureTimestamp: null,
    gps: null,
    cameraModel: null,
    iso: null,
    focalLengthMm: null,
    aperture: null,
  };

  if (startOffset + 8 > bytes.length || length < 8) return info;
  const view = new DataView(bytes.buffer, bytes.byteOffset + startOffset, Math.min(length, bytes.length - startOffset));
  const subBytes = bytes.subarray(startOffset, startOffset + Math.min(length, bytes.length - startOffset));

  const endianMarker = readU16(view, 0, false);
  const le = endianMarker === 0x4949;
  if (!le && endianMarker !== 0x4d4d) return info;

  const magic = readU16(view, 2, le);
  if (magic !== 42) return info;

  const ifd0Offset = readU32(view, 4, le);
  let make = '';
  let model = '';
  let exifSubOffset = 0;
  let gpsSubOffset = 0;

  const parseIfd = (offset: number, cb: (tag: number, type: number, count: number, valOffset: number) => void) => {
    if (offset <= 0 || offset + 2 > view.byteLength) return;
    const count = readU16(view, offset, le);
    if (count > 512) return;
    for (let i = 0; i < count; i++) {
      const entry = offset + 2 + i * 12;
      if (entry + 12 > view.byteLength) break;
      const tag = readU16(view, entry, le);
      const type = readU16(view, entry + 2, le);
      const valCount = readU32(view, entry + 4, le);
      const valOffset = entry + 8;
      cb(tag, type, valCount, valOffset);
    }
  };

  const getValueString = (count: number, valOffset: number): string => {
    const off = count <= 4 ? valOffset : readU32(view, valOffset, le);
    if (off + count > subBytes.length) return '';
    return readString(subBytes, off, count);
  };

  parseIfd(ifd0Offset, (tag, _type, count, valOffset) => {
    if (tag === 0x0112) {
      const o = readU16(view, valOffset, le);
      if (o >= 1 && o <= 8) info.orientation = o;
    } else if (tag === 0x010f) {
      make = getValueString(count, valOffset);
    } else if (tag === 0x0110) {
      model = getValueString(count, valOffset);
    } else if (tag === 0x0132 && !info.captureTimestamp) {
      info.captureTimestamp = parseExifDate(getValueString(count, valOffset));
    } else if (tag === 0x8769) {
      exifSubOffset = readU32(view, valOffset, le);
    } else if (tag === 0x8825) {
      gpsSubOffset = readU32(view, valOffset, le);
    }
  });

  if (model) {
    info.cameraModel = make && !model.toLowerCase().includes(make.toLowerCase()) ? `${make} ${model}` : model;
  } else if (make) {
    info.cameraModel = make;
  }

  if (exifSubOffset > 0) {
    parseIfd(exifSubOffset, (tag, type, count, valOffset) => {
      if (tag === 0x9003 || tag === 0x9004) {
        const dt = parseExifDate(getValueString(count, valOffset));
        if (dt && (!info.captureTimestamp || tag === 0x9003)) info.captureTimestamp = dt;
      } else if (tag === 0x8827) {
        info.iso = type === 3 ? readU16(view, valOffset, le) : readU32(view, valOffset, le);
      } else if (tag === 0x920a) {
        const off = readU32(view, valOffset, le);
        const f = readRational(view, off, le);
        if (f > 0 && f < 2000) info.focalLengthMm = Math.round(f * 10) / 10;
      } else if (tag === 0x829d) {
        const off = readU32(view, valOffset, le);
        const ap = readRational(view, off, le);
        if (ap > 0 && ap < 64) info.aperture = `f/${Number(ap.toFixed(1))}`;
      }
    });
  }

  if (gpsSubOffset > 0) {
    let latRef = '';
    let lngRef = '';
    let latDms: number[] | null = null;
    let lngDms: number[] | null = null;

    parseIfd(gpsSubOffset, (tag, _type, count, valOffset) => {
      if (tag === 0x0001) latRef = getValueString(count, valOffset).toUpperCase();
      else if (tag === 0x0003) lngRef = getValueString(count, valOffset).toUpperCase();
      else if (tag === 0x0002 && count === 3) {
        const off = readU32(view, valOffset, le);
        latDms = [readRational(view, off, le), readRational(view, off + 8, le), readRational(view, off + 16, le)];
      } else if (tag === 0x0004 && count === 3) {
        const off = readU32(view, valOffset, le);
        lngDms = [readRational(view, off, le), readRational(view, off + 8, le), readRational(view, off + 16, le)];
      }
    });

    if (latDms && lngDms) {
      let lat = latDms[0] + latDms[1] / 60 + latDms[2] / 3600;
      let lng = lngDms[0] + lngDms[1] / 60 + lngDms[2] / 3600;
      if (latRef === 'S') lat = -lat;
      if (lngRef === 'W') lng = -lng;
      if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        info.gps = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
      }
    }
  }

  return info;
}

function parseJpegHeader(bytes: Uint8Array, out: ParsedImageHeader): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 2; // Skip FFD8
  while (pos + 4 < bytes.length) {
    if (bytes[pos] !== 0xff) {
      pos++;
      continue;
    }
    const marker = bytes[pos + 1];
    if (marker === 0xff) {
      pos++;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break; // SOS or EOI
    if (marker >= 0xd0 && marker <= 0xd8) {
      pos += 2;
      continue;
    }
    const segLen = readU16(view, pos + 2, false);
    if (segLen < 2) break;
    const dataStart = pos + 4;
    const dataLen = segLen - 2;

    // SOF markers for dimensions
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (dataStart + 5 <= bytes.length) {
        out.heightPx = readU16(view, dataStart + 1, false);
        out.widthPx = readU16(view, dataStart + 3, false);
      }
    } else if (marker === 0xe1 && dataLen >= 6 && ascii(bytes, dataStart, 4) === 'Exif') {
      const info = parseTiffExifBlock(bytes, dataStart + 6, dataLen - 6);
      out.exifOrientation = info.orientation;
      if (info.captureTimestamp) out.captureTimestamp = info.captureTimestamp;
      if (info.gps) out.gps = info.gps;
      if (info.cameraModel) out.cameraModel = info.cameraModel;
      if (info.iso) out.iso = info.iso;
      if (info.focalLengthMm) out.focalLengthMm = info.focalLengthMm;
      if (info.aperture) out.aperture = info.aperture;
    } else if (marker === 0xe2 && dataLen > 14 && ascii(bytes, dataStart, 11) === 'ICC_PROFILE') {
      out.hasIccProfile = true;
      if (!out.iccProfileName) out.iccProfileName = 'Embedded ICC Profile';
    }

    pos += 2 + segLen;
  }
}

function parsePngHeader(bytes: Uint8Array, out: ParsedImageHeader): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const length = readU32(view, pos, false);
    const type = ascii(bytes, pos + 4, 4);
    const dataStart = pos + 8;
    if (type === 'IHDR' && length >= 13) {
      out.widthPx = readU32(view, dataStart, false);
      out.heightPx = readU32(view, dataStart + 4, false);
      const colorType = bytes[dataStart + 9];
      out.hasAlpha = colorType === 4 || colorType === 6;
    } else if (type === 'iCCP' && length > 1) {
      out.hasIccProfile = true;
      out.iccProfileName = readString(bytes, dataStart, Math.min(length, 79)) || 'PNG ICC Profile';
    } else if (type === 'eXIf' && length >= 8) {
      const info = parseTiffExifBlock(bytes, dataStart, length);
      out.exifOrientation = info.orientation;
      if (info.captureTimestamp) out.captureTimestamp = info.captureTimestamp;
      if (info.gps) out.gps = info.gps;
      if (info.cameraModel) out.cameraModel = info.cameraModel;
    } else if (type === 'tRNS') {
      out.hasAlpha = true;
    } else if (type === 'IEND' || type === 'IDAT') {
      break;
    }
    pos += 12 + length;
  }
}

function parseWebpHeader(bytes: Uint8Array, out: ParsedImageHeader): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const fourcc = ascii(bytes, pos, 4);
    const chunkSize = readU32(view, pos + 4, true);
    const dataStart = pos + 8;
    if (fourcc === 'VP8X' && chunkSize >= 10 && dataStart + 10 <= bytes.length) {
      const flags = bytes[dataStart];
      out.hasAlpha = (flags & 0x10) !== 0;
      out.hasIccProfile = (flags & 0x20) !== 0;
      const w = 1 + (bytes[dataStart + 4] | (bytes[dataStart + 5] << 8) | (bytes[dataStart + 6] << 16));
      const h = 1 + (bytes[dataStart + 7] | (bytes[dataStart + 8] << 8) | (bytes[dataStart + 9] << 16));
      out.widthPx = w;
      out.heightPx = h;
    } else if (fourcc === 'VP8 ' && chunkSize >= 10 && out.widthPx === 0 && dataStart + 10 <= bytes.length) {
      if (bytes[dataStart + 3] === 0x9d && bytes[dataStart + 4] === 0x01 && bytes[dataStart + 5] === 0x2a) {
        out.widthPx = readU16(view, dataStart + 6, true) & 0x3fff;
        out.heightPx = readU16(view, dataStart + 8, true) & 0x3fff;
      }
    } else if (fourcc === 'VP8L' && chunkSize >= 5 && out.widthPx === 0 && dataStart + 5 <= bytes.length) {
      if (bytes[dataStart] === 0x2f) {
        const b1 = bytes[dataStart + 1];
        const b2 = bytes[dataStart + 2];
        const b3 = bytes[dataStart + 3];
        const b4 = bytes[dataStart + 4];
        out.widthPx = 1 + (((b2 & 0x3f) << 8) | b1);
        out.heightPx = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
      }
    } else if (fourcc === 'EXIF' && chunkSize >= 8) {
      const exifOff = ascii(bytes, dataStart, 4) === 'Exif' ? dataStart + 6 : dataStart;
      const info = parseTiffExifBlock(bytes, exifOff, chunkSize - (exifOff - dataStart));
      out.exifOrientation = info.orientation;
      if (info.captureTimestamp) out.captureTimestamp = info.captureTimestamp;
      if (info.gps) out.gps = info.gps;
      if (info.cameraModel) out.cameraModel = info.cameraModel;
    }
    pos += 8 + chunkSize + (chunkSize & 1);
  }
}

export async function parseImageHeaderFromBlob(blob: Blob, fileName: string): Promise<ParsedImageHeader> {
  // Read at most the first 256 KiB from headers rather than decoding full pixels
  const sliceLen = Math.min(blob.size, 262144);
  const buffer = await blob.slice(0, sliceLen).arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const detected = detectFormatFromMagic(bytes, fileName);

  const out: ParsedImageHeader = {
    format: detected.format,
    mimeType: detected.mimeType,
    widthPx: 0,
    heightPx: 0,
    exifOrientation: 1,
    orientedWidthPx: 0,
    orientedHeightPx: 0,
    captureTimestamp: null,
    gps: null,
    cameraModel: null,
    iso: null,
    focalLengthMm: null,
    aperture: null,
    hasIccProfile: false,
    iccProfileName: null,
    hasAlpha: false,
  };

  try {
    if (detected.format === 'jpeg') parseJpegHeader(bytes, out);
    else if (detected.format === 'png') parsePngHeader(bytes, out);
    else if (detected.format === 'webp') parseWebpHeader(bytes, out);
    else if (detected.format === 'gif' && bytes.length >= 10) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      out.widthPx = readU16(view, 6, true);
      out.heightPx = readU16(view, 8, true);
    } else if (detected.format === 'bmp' && bytes.length >= 26) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      out.widthPx = view.getInt32(18, true);
      out.heightPx = Math.abs(view.getInt32(22, true));
    }
  } catch {
    // Keep partial values; caller validates pixel dimensions
  }

  const oriented = getOrientedDimensions(out.widthPx, out.heightPx, out.exifOrientation);
  out.orientedWidthPx = oriented.width;
  out.orientedHeightPx = oriented.height;
  return out;
}
