# SK Assistant API v1

Base path: `/api/v1`. Every endpoint except `/meta` and `/health` needs
`Authorization: Bearer <Supabase access token>` — the same token the Supabase SDK
(web or Android) gives after sign-in. Refresh tokens are handled by the Supabase SDK.

Errors are JSON: `{ "error": "CODE" }` with a matching HTTP status. Rate-limited calls
return `429` with `Retry-After` and `{ "error": "RATE_LIMITED", "retryAfterSec": n }`.

| Method & path | Purpose |
|---|---|
| `GET /api/v1/meta` | Public. `apiVersion`, `minClientVersion` per platform, feature flags. Check on app start. |
| `GET /api/health` | Public liveness check. |
| `POST /api/v1/chat/stream` | Send a message and stream the answer (Server-Sent Events, below). |
| `POST /api/v1/chat` | Same body; `"stream": true` streams, otherwise one JSON reply `{conversationId, messageId, message, tokens}`. |
| `GET /api/v1/conversations?search=&archived=&limit=&offset=` | List (search uses title and message text). |
| `POST /api/v1/conversations` | Create `{title?}`. |
| `PATCH /api/v1/conversations/:id` | Rename `{title}` and/or archive `{archived: true/false}`. |
| `DELETE /api/v1/conversations/:id` | Delete permanently (204). |
| `GET /api/v1/conversations/:id/messages?limit=&before=` | Oldest-first page; `before` is a message `created_at`. |
| `GET /api/v1/usage` | `{balance, entries}` — balance is the whole ledger. |
| `GET /api/v1/packages` | Active credit packages. |
| `POST /api/v1/orders` | `{packageCode, receiptObjectKey?}` — price/credits come from the package. |
| `GET /api/v1/profile`, `PATCH /api/v1/profile` | Display name, preferred language. |
| `POST /api/v1/files/upload-url` | `{name,type,size}` → one-time signed upload URL `{id,path,token,signedUrl}`. Upload the bytes straight to Supabase Storage (`uploadToSignedUrl`). |
| `POST /api/v1/files` | `{path,name,type,size}` after the upload: verifies the object and records it. |
| `GET /api/v1/files`, `GET /api/v1/files/:id/download-url`, `DELETE /api/v1/files/:id` | List, 60-second signed download URL, delete. |
| `GET/POST /api/v1/personas`, `PATCH/DELETE /api/v1/personas/:id` | Saved prompts / personalities (`name`, `description`, `systemPrompt`, `language`; only admins may publish `visibility: "public"`). |
| `GET /api/v1/models?category=chat` | Models members may see (cached). |
| `GET /api/v1/account/export` | JSON export of everything the member owns. |
| `DELETE /api/v1/account` | `{ "confirm": "DELETE" }` — permanent deletion (store requirement). |

## Chat request body

```json
{ "conversationId": "uuid (omit to start a new conversation)", "message": "text (max 50000 chars)" }
```
Optional: `"personaId"` (new conversations only; later messages reuse the conversation's persona), `"category": "coding"` (routes to the coding model chain and adds the coding-agent prompt).
Regenerate the last answer: `{ "conversationId": "uuid", "regenerate": true }`.

## Streaming (SSE) events

Success responds `200 text/event-stream`:

```
event: start   data: {"conversationId":"..."}
event: delta   data: {"text":"..."}          (repeated)
event: done    data: {"conversationId":"...","messageId":"...","tokens":123}
event: error   data: {"error":"AI_STREAM_FAILED"}   (instead of done, after streaming began)
```
Failures that happen BEFORE streaming starts are plain JSON with an HTTP status — always check
`Content-Type` first. To stop generation, close the connection (abort the request); the partial
answer is saved with `metadata.partial = true` and only the tokens produced are charged.

## Error codes

`UNAUTHORIZED` 401 · `ACCOUNT_SUSPENDED` 403 · `INVALID_MESSAGE` 400 · `CONVERSATION_NOT_FOUND` 404 ·
`INSUFFICIENT_CREDITS` 402 · `PERSONA_NOT_FOUND` 404 · `AI_NO_KEY_AVAILABLE` 503 · `AI_ALL_PROVIDERS_FAILED` 502 · `RATE_LIMITED` 429 · `AI_NOT_CONFIGURED` 503 · `AI_REQUEST_FAILED` /
`AI_EMPTY_RESPONSE` / `AI_STREAM_FAILED` 502 · `PACKAGE_NOT_FOUND` 404 · `TOO_MANY_PENDING_ORDERS` 409.

## Limits (defaults)

20 chat requests per minute per member · 1 MB JSON bodies · 600 API calls per minute per IP
(members) · model input budget about 24k tokens of recent history · output capped at 4096 tokens.

## Android notes

* Sign in with the Supabase Kotlin SDK (email/password, or OAuth with a deep-link redirect), send
  `Bearer <access_token>` on every call, store tokens in EncryptedSharedPreferences.
* Read the stream with OkHttp (`Accept: text/event-stream`), parse by blank-line-separated blocks
  exactly like `client/src/lib/chatStream.ts`.
* Call `/api/v1/meta` on launch and block the app when below `minClientVersion.android`.
* Provide in-app account deletion (`DELETE /api/v1/account`) and a privacy-policy link for the store.
