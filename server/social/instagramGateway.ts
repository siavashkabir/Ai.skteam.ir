import {
  MEDIA_REQUIRED_MESSAGE, SESSION_EXPIRED_MESSAGE, SocialGatewayError,
  type SocialCredentials, type SocialGateway, type SocialMedia, type SocialProfile, type SocialPublishResult, type WebLoginResult,
} from "./types";

const WEB_ORIGIN = "https://www.instagram.com";
const UPLOAD_ORIGIN = "https://rupload.facebook.com";
const APP_ID = "936619743392459";
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Builds the cookie header that the official web app sends. Never returned to a caller. */
export function cookieHeader(credentials: SocialCredentials): string {
  if (credentials.cookies?.trim()) {
    const raw = credentials.cookies.trim();
    if (credentials.sessionId && !/(^|;\s*)sessionid=/.test(raw)) return `sessionid=${credentials.sessionId}; ${raw}`;
    return raw;
  }
  return credentials.sessionId ? `sessionid=${credentials.sessionId}` : "";
}

function baseHeaders(credentials: SocialCredentials, csrf?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": credentials.userAgent?.trim() || BROWSER_UA,
    "x-ig-app-id": APP_ID,
    "x-requested-with": "XMLHttpRequest",
    Referer: `${WEB_ORIGIN}/`,
    "Accept-Language": "en-US,en;q=0.9",
  };
  const cookie = cookieHeader(credentials);
  if (cookie) headers.Cookie = cookie;
  const token = csrf ?? credentials.csrfToken;
  if (token) headers["x-csrftoken"] = token;
  return headers;
}

function parseCookies(response: Response): { cookies: string; csrfToken: string | null; sessionId: string | null } {
  const values: string[] = [];
  const getSetCookie = (response.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const raw = response.headers.get("set-cookie");
  if (typeof getSetCookie === "function") values.push(...getSetCookie.call(response.headers));
  else if (raw) values.push(raw);
  const lines: string[] = [];
  for (const value of values) lines.push(...value.split(/,(?=\s*[^;,=]+=)/));
  const jar = new Map<string, string>();
  for (const line of lines) {
    const pair = line.split(";")[0]?.trim() ?? "";
    const index = pair.indexOf("=");
    if (index > 0) jar.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
  }
  const csrf = jar.get("csrftoken") ?? null;
  const session = jar.get("sessionid") ?? null;
  return { cookies: [...jar.entries()].map(([key, value]) => `${key}=${value}`).join("; "), csrfToken: csrf, sessionId: session };
}

function formBody(values: Record<string, string>): string {
  return Object.entries(values).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
}

/**
 * Reads the response without ever copying a cookie or raw body into an error. A 401/403, a login
 * redirect or `require_login` all mean the stored session is dead.
 */
async function readJson(response: Response): Promise<Record<string, unknown>> {
  let payload: Record<string, unknown> = {};
  try { payload = (await response.json()) as Record<string, unknown>; } catch { /* non-JSON */ }
  const checkpoint = payload.checkpoint_url ?? payload.challenge_url;
  const requireLogin = payload.require_login === true || payload.authenticated === false;
  const status = String(payload.status ?? "").toLowerCase();
  if (response.status === 401 || response.status === 403 || requireLogin || checkpoint || status === "checkpoint_required" || status === "challenge_required") {
    throw new SocialGatewayError("SESSION_EXPIRED", SESSION_EXPIRED_MESSAGE, 401);
  }
  if (!response.ok) {
    const errorType = typeof payload.error_type === "string" ? payload.error_type.slice(0, 80) : "REQUEST_REJECTED";
    throw new SocialGatewayError("REJECTED", `اینستاگرام درخواست را نپذیرفت (${errorType}).`, response.status);
  }
  return payload;
}

async function apiRequest(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<Record<string, unknown>> {
  let response: Response;
  try { response = await fetchImpl(url, init); }
  catch { throw new SocialGatewayError("UNKNOWN_RESULT", "ارتباط با اینستاگرام قطع شد و نتیجه معلوم نیست؛ پیش از تلاش دوباره وضعیت پیج را بررسی کن.", 502); }
  return readJson(response);
}

function resolveTarget(payload: Record<string, unknown>): SocialPublishResult {
  const media = (payload.media ?? {}) as Record<string, unknown>;
  const externalId = media.pk ?? media.id ?? payload.upload_id ?? payload.media_id ?? null;
  const code = typeof media.code === "string" ? media.code : null;
  const url = code ? `${WEB_ORIGIN}/p/${code}/` : null;
  return { externalId: externalId === null || externalId === undefined ? null : String(externalId), url };
}

const IMAGE_EXT: Record<string, string> = { "image/png": "png", "image/webp": "webp", "image/jpeg": "jpg", "image/jpg": "jpg" };
const VIDEO_EXT: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };

async function uploadMedia(
  credentials: SocialCredentials,
  media: SocialMedia,
  uploadId: string,
  fetchImpl: typeof fetch,
): Promise<string> {
  const isVideo = media.mimeType.startsWith("video/");
  const extension = (isVideo ? VIDEO_EXT[media.mimeType] : IMAGE_EXT[media.mimeType]) ?? (isVideo ? "mp4" : "jpg");
  const headers: Record<string, string> = {
    ...baseHeaders(credentials),
    "Content-Type": "application/octet-stream",
    Offset: "0",
    "x-entity-name": `${(media.idempotencyKey ?? uploadId).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 60)}.${extension}`,
    "x-entity-length": String(media.bytes.byteLength),
    "x-instagram-rupload-params": JSON.stringify(isVideo
      ? { media_type: 2, upload_id: uploadId, upload_media_type: "video" }
      : { media_type: 1, upload_id: uploadId, upload_media_type: "image" }),
  };
  const payload = await apiRequest(`${UPLOAD_ORIGIN}/ig-api-upload/v1/media/upload`, {
    method: "POST", headers, body: media.bytes as unknown as BodyInit,
  }, fetchImpl);
  const returned = payload.upload_id;
  return typeof returned === "string" && returned ? returned : uploadId;
}

function requireMedia(media: SocialMedia | undefined): SocialMedia {
  if (!media || media.bytes.byteLength === 0) throw new SocialGatewayError("MEDIA_REQUIRED", MEDIA_REQUIRED_MESSAGE, 400);
  return media;
}

/** Instagram private-web gateway. Uses the member's own sessionid/cookie; never a password store. */
export const instagramGateway: SocialGateway = {
  platform: "instagram",
  capabilities: { post: true, story: true, profile: true, comment: true, dm: true, like: true, follow: true },

  async verifySession(credentials, fetchImpl = fetch): Promise<SocialProfile> {
    const payload = await apiRequest(`${WEB_ORIGIN}/api/v1/accounts/current_user/?edit=true`, {
      method: "GET", headers: baseHeaders(credentials),
    }, fetchImpl);
    const user = (payload.user ?? payload) as Record<string, unknown>;
    const username = typeof user.username === "string" ? user.username : null;
    const pk = user.pk ?? user.id ?? user.user_id ?? null;
    const hd = (user.hd_profile_pic_url_info ?? {}) as Record<string, unknown>;
    return {
      externalId: pk === null || pk === undefined ? null : String(pk),
      username,
      displayName: typeof user.full_name === "string" ? user.full_name : null,
      avatarUrl: typeof hd.url === "string" ? hd.url : (typeof user.profile_pic_url === "string" ? user.profile_pic_url : null),
    };
  },

  async publishPost({ credentials, caption, media, fetchImpl = fetch }): Promise<SocialPublishResult> {
    const uploadId = String(Date.now());
    const checked = requireMedia(media);
    const uploaded = await uploadMedia(credentials, checked, uploadId, fetchImpl);
    const isVideo = checked.mimeType.startsWith("video/");
    const payload = await apiRequest(`${WEB_ORIGIN}/api/v1/media/configure/`, {
      method: "POST",
      headers: { ...baseHeaders(credentials), "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ upload_id: uploaded, caption, source_type: "1", media_type: isVideo ? "2" : "1", timezone_offset: "12600" }),
    }, fetchImpl);
    return resolveTarget(payload);
  },

  async publishStory({ credentials, caption = "", media, fetchImpl = fetch }): Promise<SocialPublishResult> {
    const uploadId = String(Date.now());
    const checked = requireMedia(media);
    const uploaded = await uploadMedia(credentials, checked, uploadId, fetchImpl);
    const payload = await apiRequest(`${WEB_ORIGIN}/api/v1/media/configure_to_story/`, {
      method: "POST",
      headers: { ...baseHeaders(credentials), "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ upload_id: uploaded, caption, source_type: "1", timezone_offset: "12600" }),
    }, fetchImpl);
    return resolveTarget(payload);
  },

  async updateProfile({ credentials, biography, fullName, fetchImpl = fetch }): Promise<SocialPublishResult> {
    const fields: Record<string, string> = { biography: biography ?? "", chaining_enabled: "on" };
    if (fullName !== undefined) fields.full_name = fullName;
    const payload = await apiRequest(`${WEB_ORIGIN}/api/v1/accounts/edit/`, {
      method: "POST",
      headers: { ...baseHeaders(credentials), "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody(fields),
    }, fetchImpl);
    return { externalId: typeof payload.user_id === "string" ? payload.user_id : null };
  },

  async comment({ credentials, targetRef, text, fetchImpl = fetch }): Promise<SocialPublishResult> {
    const payload = await apiRequest(`${WEB_ORIGIN}/api/v1/media/${encodeURIComponent(targetRef)}/comment/`, {
      method: "POST",
      headers: { ...baseHeaders(credentials), "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ comment_text: text }),
    }, fetchImpl);
    const row = (payload.comment ?? {}) as Record<string, unknown>;
    return { externalId: row.pk ? String(row.pk) : null, raw: { status: payload.status ?? null } };
  },

  async sendDm({ credentials, targetRef, text, fetchImpl = fetch }): Promise<SocialPublishResult> {
    const payload = await apiRequest(`${WEB_ORIGIN}/api/v1/direct_v2/threads/broadcast/text/`, {
      method: "POST",
      headers: { ...baseHeaders(credentials), "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ recipient_users: JSON.stringify([targetRef]), text }),
    }, fetchImpl);
    const thread = (payload.thread ?? {}) as Record<string, unknown>;
    return { externalId: thread.thread_id ? String(thread.thread_id) : null, raw: { status: payload.status ?? null } };
  },

  async like({ credentials, targetRef, fetchImpl = fetch }): Promise<SocialPublishResult> {
    const payload = await apiRequest(`${WEB_ORIGIN}/api/v1/media/${encodeURIComponent(targetRef)}/like/`, {
      method: "POST", headers: { ...baseHeaders(credentials), "Content-Type": "application/x-www-form-urlencoded" }, body: "action=like",
    }, fetchImpl);
    return { externalId: targetRef, raw: { status: payload.status ?? null } };
  },

  async follow({ credentials, targetRef, fetchImpl = fetch }): Promise<SocialPublishResult> {
    const payload = await apiRequest(`${WEB_ORIGIN}/api/v1/friendships/create/${encodeURIComponent(targetRef)}/`, {
      method: "POST", headers: { ...baseHeaders(credentials), "Content-Type": "application/x-www-form-urlencoded" }, body: "",
    }, fetchImpl);
    return { externalId: targetRef, raw: { status: payload.status ?? null, friendship_status: payload.friendship_status ?? null } };
  },

  async loginWeb(username, password, fetchImpl = fetch): Promise<WebLoginResult> {
    try {
      let csrf: string | null = null;
      try {
        const home = await fetchImpl(`${WEB_ORIGIN}/`, { method: "GET", headers: { "User-Agent": BROWSER_UA } });
        const parsed = parseCookies(home);
        csrf = parsed.csrfToken;
      } catch { /* login may still work without a pre-fetched csrf */ }
      const response = await fetchImpl(`${WEB_ORIGIN}/api/v1/web/accounts/login/ajax/`, {
        method: "POST",
        headers: {
          "User-Agent": BROWSER_UA,
          "x-ig-app-id": APP_ID,
          "x-csrftoken": csrf ?? "",
          "Content-Type": "application/x-www-form-urlencoded",
          Referer: `${WEB_ORIGIN}/accounts/login/`,
          ...(csrf ? { Cookie: `csrftoken=${csrf}` } : {}),
        },
        body: formBody({
          username,
          enc_password: `#PWD_INSTAGRAM_BROWSER:0:${Date.now()}:${password}`,
          queryParams: "{}",
          optIntoOneTap: "false",
        }),
      });
      let payload: Record<string, unknown> = {};
      try { payload = (await response.json()) as Record<string, unknown>; } catch { /* ignore */ }
      const cookies = parseCookies(response);
      if (payload.authenticated === true && cookies.sessionId) {
        return { status: "ok", credentials: { sessionId: cookies.sessionId, cookies: cookies.cookies, csrfToken: cookies.csrfToken ?? csrf ?? undefined, userAgent: BROWSER_UA } };
      }
      const challenge = payload.challenge_url ?? payload.checkpoint_url;
      if (typeof challenge === "string" && challenge) {
        const pendingState = JSON.stringify({ cookies: cookies.cookies || (csrf ? `csrftoken=${csrf}` : ""), csrfToken: cookies.csrfToken ?? csrf, challengeUrl: challenge });
        return { status: "challenge", challengeUrl: challenge, pendingState };
      }
      return { status: "failed", message: "ورود وب انجام نشد؛ نام کاربری، رمز یا تأیید دومرحله‌ای را بررسی کن یا از sessionid استفاده کن." };
    } catch {
      return { status: "failed", message: "ارتباط با صفحهٔ ورود اینستاگرام برقرار نشد." };
    }
  },

  async resolveChallenge(pendingState, code, fetchImpl = fetch): Promise<WebLoginResult> {
    try {
      const state = JSON.parse(pendingState) as { cookies?: string; csrfToken?: string; challengeUrl?: string };
      const challengeUrl = String(state.challengeUrl ?? "");
      if (!challengeUrl) return { status: "failed", message: "چالش ورود معتبر نیست؛ دوباره تلاش کن." };
      const response = await fetchImpl(challengeUrl, {
        method: "POST",
        headers: {
          "User-Agent": BROWSER_UA,
          "x-ig-app-id": APP_ID,
          "x-csrftoken": state.csrfToken ?? "",
          "Content-Type": "application/x-www-form-urlencoded",
          ...(state.cookies ? { Cookie: state.cookies } : {}),
        },
        body: formBody({ security_code: code }),
      });
      const cookies = parseCookies(response);
      // A successful challenge often sets sessionid already in the same response.
      if (cookies.sessionId) {
        return { status: "ok", credentials: { sessionId: cookies.sessionId, cookies: cookies.cookies, csrfToken: cookies.csrfToken ?? state.csrfToken, userAgent: BROWSER_UA } };
      }
      // Otherwise try the session cookies from the pending state and verify them.
      const merged = [state.cookies, cookies.cookies].filter(Boolean).join("; ");
      const creds: SocialCredentials = { cookies: merged, csrfToken: cookies.csrfToken ?? state.csrfToken, userAgent: BROWSER_UA };
      try {
        const profile = await this.verifySession(creds, fetchImpl);
        if (profile.username) return { status: "ok", credentials: creds };
      } catch { /* not yet verified */ }
      return { status: "failed", message: "کد تأیید پذیرفته نشد یا هنوز کامل نشده است." };
    } catch {
      return { status: "failed", message: "بررسی کد تأیید انجام نشد." };
    }
  },
};
