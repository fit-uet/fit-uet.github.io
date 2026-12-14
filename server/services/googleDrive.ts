import { parseDriveUrl, type DriveAssetRole, type DriveCheckResult, type ParsedDriveUrl } from '../../src/shared/drive';

const ROLE_LABELS: Record<DriveAssetRole, string> = {
  slides: 'Slide thuyết trình',
  demo: 'Video demo',
};

const SLIDE_MIME_TYPES = new Set([
  'application/vnd.google-apps.presentation',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
  'application/vnd.ms-powerpoint',
  'application/vnd.oasis.opendocument.presentation',
  'application/vnd.apple.keynote',
]);

const SLIDE_EXTENSIONS = /\.(?:pptx|ppt|ppsx|odp|pdf|key)$/i;
const VIDEO_EXTENSIONS = /\.(?:mp4|mov|webm|mkv|avi|m4v|wmv|flv)$/i;
const DRIVE_TIMEOUT_MS = 8_000;
const POSITIVE_CACHE_TTL_MS = 30_000;
const POSITIVE_CACHE_MAX_SIZE = 500;

type CustomVerifier = (role: DriveAssetRole, rawUrl: string, parsed: ParsedDriveUrl) => Promise<DriveCheckResult>;

let customVerifier: CustomVerifier | null = null;
let cachedDriveClientKey = '';
let cachedDriveClientPromise: Promise<any> | null = null;
const positiveCache = new Map<string, { expiresAt: number; result: DriveCheckResult }>();

export function setDriveVerifierForTests(verifier: CustomVerifier | null) {
  customVerifier = verifier;
  positiveCache.clear();
}

export function clearDriveCheckCache() {
  positiveCache.clear();
}

function accessDeniedMessage(role: DriveAssetRole): string {
  return `Không thể truy cập ${ROLE_LABELS[role]}. Tệp không tồn tại hoặc chưa mở quyền xem công khai. Vui lòng mở tệp trên Google Drive → Chia sẻ → Quyền truy cập chung → chọn "Bất kỳ ai có đường dẫn (Người xem / Viewer)" rồi thử lại.`;
}

function invalidTypeResult(role: DriveAssetRole, fileId: string, name: string, mimeType: string): DriveCheckResult {
  const display = name ? ` (${name})` : '';
  if (mimeType === 'application/vnd.google-apps.folder') {
    return {
      ok: false,
      role,
      code: 'DRIVE_INVALID_TYPE',
      fileId,
      name,
      mimeType,
      message: `Không chấp nhận đường dẫn thư mục Google Drive tại ô ${ROLE_LABELS[role]}. Vui lòng dán đường dẫn trực tiếp tới tệp.`,
    };
  }
  return {
    ok: false,
    role,
    code: 'DRIVE_INVALID_TYPE',
    fileId,
    name,
    mimeType,
    message: role === 'slides'
      ? `Tệp tại ô Slide thuyết trình${display} không đúng định dạng trình chiếu (chỉ chấp nhận Google Slides, PDF, PPTX, PPT, ODP).`
      : `Tệp tại ô Video demo${display} không phải định dạng video hợp lệ trên Google Drive (MP4, MOV, WebM, MKV...).`,
  };
}

export function isValidMimeForRole(role: DriveAssetRole, mimeType: string, name = ''): boolean {
  const mime = String(mimeType || '').toLowerCase();
  if (!mime || mime === 'application/vnd.google-apps.folder') return false;
  if (role === 'slides') {
    return SLIDE_MIME_TYPES.has(mime) || (mime === 'application/octet-stream' && SLIDE_EXTENSIONS.test(name));
  }
  return mime.startsWith('video/') || (mime === 'application/octet-stream' && VIDEO_EXTENSIONS.test(name));
}

async function getDriveClient() {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() || '';
  const key = process.env.GOOGLE_PRIVATE_KEY || '';
  if (!email || !key) return null;

  const cacheKey = `${email}:${key.length}`;
  if (!cachedDriveClientPromise || cachedDriveClientKey !== cacheKey) {
    cachedDriveClientKey = cacheKey;
    cachedDriveClientPromise = (async () => {
      const { google } = await import('googleapis');
      const auth = new google.auth.GoogleAuth({
        credentials: { client_email: email, private_key: key.replace(/\\n/g, '\n') },
        scopes: ['https://www.googleapis.com/auth/drive.readonly'],
      });
      return google.drive({ version: 'v3', auth });
    })();
  }
  return cachedDriveClientPromise;
}

function classifyDriveApiError(error: any): 'access_denied' | 'not_configured' | 'unavailable' {
  const status = Number(error?.code || error?.status || error?.response?.status || 0);
  const reasons = [
    ...(Array.isArray(error?.errors) ? error.errors : []),
    ...(Array.isArray(error?.response?.data?.error?.errors) ? error.response.data.error.errors : []),
  ].map((entry: any) => String(entry?.reason || ''));
  const message = String(error?.message || error?.response?.data?.error?.message || '');

  if (
    reasons.some(r => ['accessNotConfigured', 'serviceDisabled', 'SERVICE_DISABLED'].includes(r))
    || /Drive API has not been used|SERVICE_DISABLED|accessNotConfigured/i.test(message)
  ) {
    return 'not_configured';
  }

  if (
    status === 429
    || status >= 500
    || reasons.some(r => ['rateLimitExceeded', 'userRateLimitExceeded', 'dailyLimitExceeded', 'backendError'].includes(r))
    || error?.name === 'AbortError'
    || error?.name === 'TimeoutError'
  ) {
    return 'unavailable';
  }

  if (
    status === 404
    || status === 403
    || status === 401
    || reasons.some(r => ['notFound', 'fileNotFound', 'insufficientFilePermissions', 'cannotAccessFile', 'forbidden'].includes(r))
  ) {
    return 'access_denied';
  }

  return 'unavailable';
}

async function probeDriveHttp(role: DriveAssetRole, parsed: ParsedDriveUrl): Promise<DriveCheckResult> {
  try {
    const response = await fetch(parsed.previewUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(DRIVE_TIMEOUT_MS),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; UET-FIT-Verifier/1.0)' },
    });
    response.body?.cancel().catch(() => undefined);

    const status = response.status;
    const location = response.headers.get('location') || '';

    if (status >= 300 && status < 400) {
      if (/accounts\.google\.com|ServiceLogin/i.test(location)) {
        return { ok: false, role, code: 'DRIVE_ACCESS_DENIED', fileId: parsed.fileId, message: accessDeniedMessage(role), checkedBy: 'http_probe' };
      }
      // Follow one safe Google redirect if not heading to login
      if (/^https:\/\/(?:drive|docs)\.google\.com\//i.test(location)) {
        const second = await fetch(location, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(DRIVE_TIMEOUT_MS),
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; UET-FIT-Verifier/1.0)' },
        });
        second.body?.cancel().catch(() => undefined);
        const secondLoc = second.headers.get('location') || '';
        if (second.status === 200) {
          return {
            ok: true,
            role,
            fileId: parsed.fileId,
            previewUrl: parsed.previewUrl,
            message: `${ROLE_LABELS[role]} đã mở quyền xem công khai.`,
            checkedBy: 'http_probe',
          };
        }
        if (second.status === 401 || second.status === 403 || second.status === 404 || /accounts\.google\.com|ServiceLogin/i.test(secondLoc)) {
          return { ok: false, role, code: 'DRIVE_ACCESS_DENIED', fileId: parsed.fileId, message: accessDeniedMessage(role), checkedBy: 'http_probe' };
        }
      }
      return { ok: false, role, code: 'DRIVE_ACCESS_DENIED', fileId: parsed.fileId, message: accessDeniedMessage(role), checkedBy: 'http_probe' };
    }

    if (status === 200) {
      return {
        ok: true,
        role,
        fileId: parsed.fileId,
        previewUrl: parsed.previewUrl,
        message: `${ROLE_LABELS[role]} đã mở quyền xem công khai.`,
        checkedBy: 'http_probe',
      };
    }

    if (status === 401 || status === 403 || status === 404) {
      return { ok: false, role, code: 'DRIVE_ACCESS_DENIED', fileId: parsed.fileId, message: accessDeniedMessage(role), checkedBy: 'http_probe' };
    }

    return {
      ok: false,
      role,
      code: 'DRIVE_CHECK_UNAVAILABLE',
      fileId: parsed.fileId,
      message: `Tạm thời không thể xác minh quyền chia sẻ cho ${ROLE_LABELS[role]} trên Google Drive. Vui lòng thử lại sau ít phút.`,
      checkedBy: 'http_probe',
    };
  } catch {
    return {
      ok: false,
      role,
      code: 'DRIVE_CHECK_UNAVAILABLE',
      fileId: parsed.fileId,
      message: `Tạm thời không thể kết nối tới Google Drive để kiểm tra ${ROLE_LABELS[role]}. Vui lòng thử lại sau ít phút.`,
      checkedBy: 'http_probe',
    };
  }
}

async function verifyViaDriveApi(role: DriveAssetRole, parsed: ParsedDriveUrl): Promise<DriveCheckResult> {
  const drive = await getDriveClient();
  if (!drive) {
    console.warn('[drive-check] Chưa cấu hình Service Account; chuyển sang kiểm tra HTTP ẩn danh.');
    return probeDriveHttp(role, parsed);
  }

  try {
    const requestOptions = parsed.resourceKey
      ? { headers: { 'X-Goog-Drive-Resource-Keys': `${parsed.fileId}/${parsed.resourceKey}` }, signal: AbortSignal.timeout(DRIVE_TIMEOUT_MS) }
      : { signal: AbortSignal.timeout(DRIVE_TIMEOUT_MS) };

    const response = await drive.files.get(
      {
        fileId: parsed.fileId,
        fields: 'id,name,mimeType,trashed,size',
        supportsAllDrives: true,
      },
      requestOptions,
    );

    const file = response?.data || {};
    const name = String(file.name || '').trim();
    const mimeType = String(file.mimeType || '').trim();

    if (file.trashed) {
      return {
        ok: false,
        role,
        code: 'DRIVE_FILE_TRASHED',
        fileId: parsed.fileId,
        name,
        mimeType,
        message: `Tệp ${ROLE_LABELS[role]}${name ? ` (${name})` : ''} đang nằm trong Thùng rác của Google Drive. Vui lòng khôi phục tệp trước khi nộp.`,
        checkedBy: 'drive_api',
      };
    }

    if (!isValidMimeForRole(role, mimeType, name)) {
      return { ...invalidTypeResult(role, parsed.fileId, name, mimeType), checkedBy: 'drive_api' };
    }

    return {
      ok: true,
      role,
      fileId: parsed.fileId,
      name,
      mimeType,
      previewUrl: parsed.previewUrl,
      message: name ? `Đã xác minh quyền xem công khai · ${name}` : `${ROLE_LABELS[role]} đã mở quyền xem công khai.`,
      checkedBy: 'drive_api',
    };
  } catch (error: any) {
    const kind = classifyDriveApiError(error);
    if (kind === 'not_configured') {
      console.warn('[drive-check] Google Drive API chưa được bật trên Google Cloud Console; tạm chuyển sang kiểm tra HTTP ẩn danh.');
      return probeDriveHttp(role, parsed);
    }
    if (kind === 'access_denied') {
      return {
        ok: false,
        role,
        code: 'DRIVE_ACCESS_DENIED',
        fileId: parsed.fileId,
        message: accessDeniedMessage(role),
        checkedBy: 'drive_api',
      };
    }
    return {
      ok: false,
      role,
      code: 'DRIVE_CHECK_UNAVAILABLE',
      fileId: parsed.fileId,
      message: `Tạm thời không thể kết nối tới Google Drive để kiểm tra ${ROLE_LABELS[role]}. Vui lòng thử lại sau ít phút.`,
      checkedBy: 'drive_api',
    };
  }
}

function readPositiveCache(key: string): DriveCheckResult | null {
  const entry = positiveCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    positiveCache.delete(key);
    return null;
  }
  return entry.result;
}

function writePositiveCache(key: string, result: DriveCheckResult) {
  if (!result.ok) return;
  const now = Date.now();
  if (positiveCache.size >= POSITIVE_CACHE_MAX_SIZE) {
    for (const [k, v] of positiveCache) if (v.expiresAt <= now) positiveCache.delete(k);
    while (positiveCache.size >= POSITIVE_CACHE_MAX_SIZE) {
      const oldest = positiveCache.keys().next().value;
      if (oldest) positiveCache.delete(oldest);
      else break;
    }
  }
  positiveCache.set(key, { expiresAt: now + POSITIVE_CACHE_TTL_MS, result });
}

export async function verifyDriveLink(role: DriveAssetRole, rawUrl: unknown): Promise<DriveCheckResult> {
  const parsed = parseDriveUrl(rawUrl);
  if (!parsed) {
    return {
      ok: false,
      role,
      code: 'INVALID_DRIVE_URL',
      message: `Liên kết ${ROLE_LABELS[role]} không hợp lệ. Vui lòng dán liên kết HTTPS trực tiếp tới tệp Google Drive hoặc Google Slides (không dùng đường dẫn thư mục hay trang chủ Drive).`,
    };
  }

  if (customVerifier) {
    return customVerifier(role, parsed.openUrl, parsed);
  }

  if (process.env.NODE_ENV === 'test') {
    return {
      ok: true,
      role,
      fileId: parsed.fileId,
      previewUrl: parsed.previewUrl,
      message: `${ROLE_LABELS[role]} hợp lệ.`,
      checkedBy: 'test_bypass',
    };
  }

  const cacheKey = `${role}:${parsed.fileId}:${parsed.resourceKey || ''}`;
  const cached = readPositiveCache(cacheKey);
  if (cached) return cached;

  const result = await verifyViaDriveApi(role, parsed);
  if (result.ok) writePositiveCache(cacheKey, result);
  return result;
}
