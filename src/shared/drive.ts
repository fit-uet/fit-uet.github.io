export type DriveResourceKind = 'google_slides' | 'drive_file';
export type DriveAssetRole = 'slides' | 'demo';

export interface ParsedDriveUrl {
  fileId: string;
  kind: DriveResourceKind;
  resourceKey: string | null;
  previewUrl: string;
  openUrl: string;
}

export interface DriveCheckResult {
  ok: boolean;
  role: DriveAssetRole;
  code?: 'INVALID_DRIVE_URL' | 'DRIVE_ACCESS_DENIED' | 'DRIVE_FILE_TRASHED' | 'DRIVE_INVALID_TYPE' | 'DRIVE_CHECK_UNAVAILABLE';
  message: string;
  fileId?: string;
  name?: string;
  mimeType?: string;
  previewUrl?: string;
  checkedBy?: 'drive_api' | 'http_probe' | 'test_bypass';
}

const FILE_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;
const ALLOWED_HOSTS = new Set(['drive.google.com', 'docs.google.com']);

function withResourceKey(baseUrl: string, resourceKey: string | null): string {
  if (!resourceKey) return baseUrl;
  const separator = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${separator}resourcekey=${encodeURIComponent(resourceKey)}`;
}

/**
 * Parses and validates a Google Drive or Google Slides file URL.
 * Rejects Drive home pages, folder links, Google Docs/Sheets links, and non-Google hosts.
 */
export function parseDriveUrl(rawValue: unknown): ParsedDriveUrl | null {
  const raw = String(rawValue ?? '').trim();
  if (!raw) return null;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' || url.username || url.password || !ALLOWED_HOSTS.has(url.hostname)) {
    return null;
  }

  const pathname = url.pathname;
  const resourceKey = url.searchParams.get('resourcekey')?.trim() || null;

  // Reject folders explicitly (e.g. /drive/folders/<id> or /drive/u/0/folders/<id>)
  if (/\/folders\//i.test(pathname)) return null;

  // 1. Google Slides: https://docs.google.com/presentation/d/<id>/... (optional /u/<n>/)
  if (url.hostname === 'docs.google.com') {
    const slidesMatch = pathname.match(/^\/presentation(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
    if (slidesMatch && FILE_ID_PATTERN.test(slidesMatch[1])) {
      const fileId = slidesMatch[1];
      return {
        fileId,
        kind: 'google_slides',
        resourceKey,
        previewUrl: withResourceKey(`https://docs.google.com/presentation/d/${fileId}/preview`, resourceKey),
        openUrl: url.toString(),
      };
    }

    // Legacy docs.google.com/file/d/<id>/...
    const docsFileMatch = pathname.match(/^\/file(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
    if (docsFileMatch && FILE_ID_PATTERN.test(docsFileMatch[1])) {
      const fileId = docsFileMatch[1];
      return {
        fileId,
        kind: 'drive_file',
        resourceKey,
        previewUrl: withResourceKey(`https://drive.google.com/file/d/${fileId}/preview`, resourceKey),
        openUrl: url.toString(),
      };
    }

    return null;
  }

  // 2. Google Drive file: /file/d/<id>/... (optional /u/<n>/)
  const driveFileMatch = pathname.match(/^\/file(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
  if (driveFileMatch && FILE_ID_PATTERN.test(driveFileMatch[1])) {
    const fileId = driveFileMatch[1];
    return {
      fileId,
      kind: 'drive_file',
      resourceKey,
      previewUrl: withResourceKey(`https://drive.google.com/file/d/${fileId}/preview`, resourceKey),
      openUrl: url.toString(),
    };
  }

  // 3. Google Drive query links: /open?id=<id> or /uc?id=<id>
  if (/^\/(?:open|uc)\/?$/i.test(pathname)) {
    const id = url.searchParams.get('id')?.trim() || '';
    if (FILE_ID_PATTERN.test(id)) {
      return {
        fileId: id,
        kind: 'drive_file',
        resourceKey,
        previewUrl: withResourceKey(`https://drive.google.com/file/d/${id}/preview`, resourceKey),
        openUrl: url.toString(),
      };
    }
  }

  return null;
}

export function drivePreviewUrl(rawValue: unknown): string | null {
  return parseDriveUrl(rawValue)?.previewUrl ?? null;
}
