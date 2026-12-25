export type UploadKind = 'IMAGE' | 'VIDEO' | 'DOCUMENT';

export interface InspectedUpload {
  mimeType: string;
  extension: string;
  kind: UploadKind;
}

const ZIP_DOCUMENTS: Record<string, { mimeType: string; kind: UploadKind }> = {
  docx: { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'DOCUMENT' },
  xlsx: { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind: 'DOCUMENT' },
  pptx: { mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', kind: 'DOCUMENT' },
  epub: { mimeType: 'application/epub+zip', kind: 'DOCUMENT' },
};

const IMAGE_SIGNATURES: Array<{ ext: string; mimeType: string; matches: (buf: Buffer) => boolean }> = [
  { ext: 'png', mimeType: 'image/png', matches: (b) => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'jpg', mimeType: 'image/jpeg', matches: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'gif', mimeType: 'image/gif', matches: (b) => b.length >= 6 && ['GIF87a', 'GIF89a'].includes(b.toString('latin1', 0, 6)) },
  { ext: 'webp', mimeType: 'image/webp', matches: (b) => b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
];

function extensionOf(name: string): string {
  const clean = cleanUploadFilename(name);
  const dot = clean.lastIndexOf('.');
  return dot > 0 ? clean.slice(dot + 1).toLowerCase() : '';
}

export function cleanUploadFilename(raw: string): string {
  const base = String(raw || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || '';
  return base
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'file';
}

/** Determines the real type from the bytes, never from the filename alone. */
export function inspectUploadBytes(buffer: Buffer, originalName: string): InspectedUpload {
  if (!buffer || buffer.length === 0) {
    throw new Error('The uploaded file is empty.');
  }

  const ext = extensionOf(originalName);
  const head = buffer.subarray(0, 512).toString('latin1').trimStart().toLowerCase();
  if (ext === 'svg' || head.startsWith('<svg') || head.startsWith('<?xml')) {
    throw new Error('SVG and XML files are not accepted. Upload a PNG, JPG or WebP image instead.');
  }
  if (ext === 'html' || ext === 'htm' || head.startsWith('<!doctype') || head.startsWith('<html')) {
    throw new Error('HTML files are not accepted.');
  }

  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('latin1') === '%PDF-') {
    return { mimeType: 'application/pdf', extension: 'pdf', kind: 'DOCUMENT' };
  }

  for (const sig of IMAGE_SIGNATURES) {
    if (sig.matches(buffer)) return { mimeType: sig.mimeType, extension: sig.ext, kind: 'IMAGE' };
  }

  if (buffer.length >= 12 && buffer.toString('latin1', 4, 8) === 'ftyp') {
    if (ext && ext !== 'mp4' && ext !== 'm4v') {
      throw new Error('Upload MP4 video files with a .mp4 extension.');
    }
    return { mimeType: 'video/mp4', extension: 'mp4', kind: 'VIDEO' };
  }

  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    const doc = ZIP_DOCUMENTS[ext];
    if (!doc) {
      throw new Error('ZIP archives are not accepted. Upload the PDF or Office document itself (DOCX, XLSX, PPTX).');
    }
    return { ...doc, extension: ext };
  }

  throw new Error('Unsupported file type. Upload a PDF, Office document (DOCX, XLSX, PPTX), image (PNG, JPG, WebP, GIF) or MP4 video.');
}

function stripJpegMetadata(buf: Buffer): Buffer {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
  const chunks: Buffer[] = [buf.subarray(0, 2)];
  let offset = 2;
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) return buf;
    const marker = buf[offset + 1];
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(buf.subarray(offset));
      return Buffer.concat(chunks);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      chunks.push(buf.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }
    const len = buf.readUInt16BE(offset + 2);
    if (len < 2 || offset + 2 + len > buf.length) return buf;
    // Drop APP1-APP15 (EXIF, XMP, ICC beyond APP2 etc.) and COM comments; keep APP0 JFIF.
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!drop) chunks.push(buf.subarray(offset, offset + 2 + len));
    offset += 2 + len;
  }
  return buf;
}

function stripPngMetadata(buf: Buffer): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(signature)) return buf;
  const drop = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME', 'pHyS']);
  const chunks: Buffer[] = [buf.subarray(0, 8)];
  let offset = 8;
  while (offset + 12 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const end = offset + 12 + len;
    if (end > buf.length) return buf;
    const type = buf.toString('latin1', offset + 4, offset + 8);
    if (!drop.has(type)) chunks.push(buf.subarray(offset, end));
    offset = end;
    if (type === 'IEND') break;
  }
  if (offset !== buf.length) return buf;
  return Buffer.concat(chunks);
}

/** Removes EXIF/GPS and text chunks from JPEG and PNG before storage. Other types pass through unchanged. */
export function stripImageMetadata(buffer: Buffer, mimeType: string): Buffer {
  try {
    if (mimeType === 'image/jpeg') return stripJpegMetadata(buffer);
    if (mimeType === 'image/png') return stripPngMetadata(buffer);
  } catch {
    return buffer;
  }
  return buffer;
}
