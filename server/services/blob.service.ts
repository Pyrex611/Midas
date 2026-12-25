import { env } from '../config/env';

export type StorageProvider = 'supabase' | 'vercel_blob';

export interface SignedUpload {
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  provider: StorageProvider;
  expiresAt: string;
}

function inferMimeType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.pptx')) return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (lower.endsWith('.epub')) return 'application/epub+zip';
  if (lower.endsWith('.md')) return 'text/markdown';
  if (lower.endsWith('.txt')) return 'text/plain';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

function cleanStoragePath(path: string): string {
  return String(path || '').replace(/^\/+/, '').replace(/\\/g, '/');
}

export class BlobService {
  private bucketEnsured = false;

  private shouldUseSupabase(): boolean {
    if (env.STORAGE_PROVIDER === 'vercel_blob') return false;
    if (env.STORAGE_PROVIDER === 'supabase') {
      return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
    }
    // 'auto': prefer Supabase Storage if configured, otherwise fallback to Vercel Blob
    return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY && !process.env.BLOB_READ_WRITE_TOKEN);
  }

  private supabaseBucket(): string {
    return env.SUPABASE_STORAGE_BUCKET || 'midas-uploads';
  }

  private async ensureSupabaseBucket(baseUrl: string, serviceKey: string, bucket: string): Promise<void> {
    if (this.bucketEnsured) return;
    await fetch(`${baseUrl}/storage/v1/bucket`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id: bucket, name: bucket, public: true }),
      signal: AbortSignal.timeout(8_000),
    }).catch(() => {});
    this.bucketEnsured = true;
  }

  private supabaseRef(pathOrUrl: string, bucket: string): { path: string; publicUrl?: string } {
    const raw = String(pathOrUrl || '').trim();
    if (/^https?:\/\//i.test(raw)) {
      const markers = [
        `/storage/v1/object/public/${bucket}/`,
        `/storage/v1/object/authenticated/${bucket}/`,
        `/storage/v1/object/${bucket}/`,
      ];
      for (const marker of markers) {
        const idx = raw.indexOf(marker);
        if (idx >= 0) {
          const path = raw.slice(idx + marker.length).split('?')[0];
          return { path, publicUrl: raw };
        }
      }
      return { path: '', publicUrl: raw };
    }
    return { path: cleanStoragePath(raw) };
  }

  private async uploadToSupabaseStorage(filename: string, fileBuffer: Buffer): Promise<string> {
    const baseUrl = env.SUPABASE_URL!.replace(/\/$/, '');
    const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY!;
    const bucket = this.supabaseBucket();
    const cleanPath = cleanStoragePath(filename);
    const contentType = inferMimeType(cleanPath);

    await this.ensureSupabaseBucket(baseUrl, serviceKey, bucket);
    const doUpload = () =>
      fetch(`${baseUrl}/storage/v1/object/${bucket}/${cleanPath}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          'Content-Type': contentType,
          'x-upsert': 'true',
        },
        body: new Uint8Array(fileBuffer),
        signal: AbortSignal.timeout(15_000),
      });

    let res = await doUpload();
    if (!res.ok && (res.status === 400 || res.status === 404)) {
      const errBody = await res.text();
      if (errBody.toLowerCase().includes('bucket') || errBody.toLowerCase().includes('not found')) {
        await this.ensureSupabaseBucket(baseUrl, serviceKey, bucket);
        res = await doUpload();
      } else {
        throw new Error(`Supabase Storage upload failed (${res.status}): ${errBody}`);
      }
    }

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Supabase Storage upload failed (${res.status}): ${errText}`);
    }

    return `${baseUrl}/storage/v1/object/public/${bucket}/${cleanPath}`;
  }

  async uploadFile(filename: string, fileBuffer: Buffer): Promise<string> {
    if (this.shouldUseSupabase()) {
      return this.uploadToSupabaseStorage(filename, fileBuffer);
    }

    const { put } = await import('@vercel/blob');
    const blob = await put(filename, fileBuffer, {
      access: 'public',
      addRandomSuffix: true,
      contentType: inferMimeType(filename),
    });
    return blob.url;
  }

  /** Short-lived direct-to-storage upload address so large files bypass the serverless body limit. */
  async createSignedUpload(path: string, contentType: string, maxBytes: number, ttlSeconds = 900): Promise<SignedUpload> {
    const cleanPath = cleanStoragePath(path);
    if (!cleanPath) throw new Error('A storage path is required for upload');
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    const normalizedType = contentType || inferMimeType(cleanPath);

    if (this.shouldUseSupabase()) {
      const baseUrl = env.SUPABASE_URL!.replace(/\/$/, '');
      const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY!;
      const bucket = this.supabaseBucket();
      await this.ensureSupabaseBucket(baseUrl, serviceKey, bucket);

      const res = await fetch(`${baseUrl}/storage/v1/object/upload/sign/${bucket}/${cleanPath}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ upsert: true, expiresIn: ttlSeconds }),
        signal: AbortSignal.timeout(10_000),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`Could not create signed upload (${res.status}): ${text}`);
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('Storage provider returned an invalid signed upload response');
      }
      const relative: string = typeof data?.url === 'string' ? data.url : '';
      if (!relative) throw new Error('Storage provider did not return a signed upload URL');
      const uploadUrl = /^https?:\/\//i.test(relative)
        ? relative
        : relative.startsWith('/storage/v1/')
        ? `${baseUrl}${relative}`
        : `${baseUrl}/storage/v1${relative.startsWith('/') ? '' : '/'}${relative}`;

      return {
        uploadUrl,
        method: 'PUT',
        headers: {
          'Content-Type': normalizedType,
          'x-upsert': 'true',
        },
        provider: 'supabase',
        expiresAt,
      };
    }

    const { issueSignedToken, presignUrl } = await import('@vercel/blob');
    const validUntil = Date.now() + ttlSeconds * 1000;
    const signedToken = await issueSignedToken({
      pathname: cleanPath,
      operations: ['put'],
      validUntil,
      allowedContentTypes: [normalizedType],
      maximumSizeInBytes: maxBytes,
    });
    const { presignedUrl } = await presignUrl(signedToken, {
      operation: 'put',
      access: 'public',
      pathname: cleanPath,
      validUntil,
      allowedContentTypes: [normalizedType],
      maximumSizeInBytes: maxBytes,
      addRandomSuffix: false,
    });
    return {
      uploadUrl: presignedUrl,
      method: 'PUT',
      headers: { 'Content-Type': normalizedType },
      provider: 'vercel_blob',
      expiresAt,
    };
  }

  async readFile(pathOrUrl: string): Promise<Buffer> {
    if (this.shouldUseSupabase()) {
      const baseUrl = env.SUPABASE_URL!.replace(/\/$/, '');
      const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY!;
      const bucket = this.supabaseBucket();
      const ref = this.supabaseRef(pathOrUrl, bucket);
      if (ref.path) {
        const res = await fetch(`${baseUrl}/storage/v1/object/${bucket}/${ref.path}`, {
          headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
          signal: AbortSignal.timeout(25_000),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          throw new Error(`Stored file could not be read (${res.status}): ${errText}`);
        }
        return Buffer.from(await res.arrayBuffer());
      }
      if (ref.publicUrl) {
        const res = await fetch(ref.publicUrl, { signal: AbortSignal.timeout(25_000) });
        if (!res.ok) throw new Error(`Stored file could not be read (${res.status})`);
        return Buffer.from(await res.arrayBuffer());
      }
      throw new Error('Stored file could not be read');
    }

    let url = /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : '';
    if (!url) {
      const { head } = await import('@vercel/blob');
      const info = await head(cleanStoragePath(pathOrUrl));
      url = info.url;
    }
    const res = await fetch(url, { signal: AbortSignal.timeout(25_000) });
    if (!res.ok) throw new Error(`Stored file could not be read (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }

  async deleteFile(pathOrUrl: string): Promise<void> {
    if (!pathOrUrl) return;
    if (this.shouldUseSupabase()) {
      const baseUrl = env.SUPABASE_URL!.replace(/\/$/, '');
      const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY!;
      const bucket = this.supabaseBucket();
      const ref = this.supabaseRef(pathOrUrl, bucket);
      if (!ref.path) return;
      const res = await fetch(`${baseUrl}/storage/v1/object/${bucket}/${ref.path}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok && res.status !== 404) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Storage delete failed (${res.status}): ${errText}`);
      }
      return;
    }

    const { del } = await import('@vercel/blob');
    await del(/^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : cleanStoragePath(pathOrUrl));
  }
}

export const blobService = new BlobService();
