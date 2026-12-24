/** Shared vocabulary for every social gateway (Instagram first; WhatsApp/Facebook/YouTube later). */
export const SOCIAL_PLATFORMS = ["instagram", "whatsapp", "facebook", "youtube"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const SOCIAL_ACTION_TYPES = ["post", "story", "profile_update", "comment", "dm", "like", "follow"] as const;
export type SocialActionType = (typeof SOCIAL_ACTION_TYPES)[number];

export const SOCIAL_ACTION_STATUSES = ["draft", "queued", "scheduled", "publishing", "published", "failed", "needs_review"] as const;
export type SocialActionStatus = (typeof SOCIAL_ACTION_STATUSES)[number];

export type SocialSessionKind = "sessionid" | "cookie" | "web_login";

/** Session material kept only in memory after decryption. Never put this in an API response or log. */
export type SocialCredentials = {
  sessionId?: string;
  cookies?: string;
  csrfToken?: string;
  userAgent?: string;
};

export type SocialProfile = {
  externalId?: string | null;
  username?: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
  csrfToken?: string | null;
  cookies?: string | null;
};

export type SocialPublishResult = {
  externalId?: string | null;
  url?: string | null;
  raw?: Record<string, unknown>;
};

export type SocialMedia = {
  bytes: Uint8Array;
  mimeType: string;
  idempotencyKey?: string;
};

export type SocialGatewayCapabilities = {
  post: boolean;
  story: boolean;
  profile: boolean;
  comment: boolean;
  dm: boolean;
  like: boolean;
  follow: boolean;
};

export type SocialGateway = {
  platform: SocialPlatform;
  capabilities: SocialGatewayCapabilities;
  verifySession(credentials: SocialCredentials, fetchImpl?: typeof fetch): Promise<SocialProfile>;
  publishPost(input: { credentials: SocialCredentials; caption: string; media: SocialMedia; fetchImpl?: typeof fetch }): Promise<SocialPublishResult>;
  publishStory(input: { credentials: SocialCredentials; caption?: string; media: SocialMedia; fetchImpl?: typeof fetch }): Promise<SocialPublishResult>;
  updateProfile(input: { credentials: SocialCredentials; biography?: string; fullName?: string; fetchImpl?: typeof fetch }): Promise<SocialPublishResult>;
  comment(input: { credentials: SocialCredentials; targetRef: string; text: string; fetchImpl?: typeof fetch }): Promise<SocialPublishResult>;
  sendDm(input: { credentials: SocialCredentials; targetRef: string; text: string; fetchImpl?: typeof fetch }): Promise<SocialPublishResult>;
  like(input: { credentials: SocialCredentials; targetRef: string; fetchImpl?: typeof fetch }): Promise<SocialPublishResult>;
  follow(input: { credentials: SocialCredentials; targetRef: string; fetchImpl?: typeof fetch }): Promise<SocialPublishResult>;
  loginWeb?(username: string, password: string, fetchImpl?: typeof fetch): Promise<WebLoginResult>;
  resolveChallenge?(pendingState: string, code: string, fetchImpl?: typeof fetch): Promise<WebLoginResult>;
};

export type WebLoginResult =
  | { status: "ok"; credentials: SocialCredentials }
  | { status: "challenge"; challengeUrl: string; pendingState: string }
  | { status: "failed"; message: string };

export const SESSION_EXPIRED_MESSAGE = "سشن تمام شده، دوباره وصل کن";
export const UNKNOWN_RESULT_MESSAGE = "نتیجهٔ انتشار نامشخص است؛ پیش از تلاش دوباره وضعیت پیج را بررسی کن";
export const MEDIA_REQUIRED_MESSAGE = "برای انتشار پست یا استوری، فایل عکس لازم است";

/** Errors from a gateway. The message is safe to show; no cookie or token is ever included. */
export class SocialGatewayError extends Error {
  constructor(public code: "SESSION_EXPIRED" | "MEDIA_REQUIRED" | "UNKNOWN_RESULT" | "REJECTED" | "LOGIN_FAILED" | "NOT_SUPPORTED", message: string, public status = 502) {
    super(message);
  }
}
