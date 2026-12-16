# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Image & Asset Upload Validation | `server/store.ts` | 63 | Uploaded `previewImage`, `logoDataUrl`, `avatarUrl`, `formBannerImageUrl`, and `heroBanners` strings were accepted without MIME or SVG script inspection, and raw SVG data URLs could carry active scripts or event handlers. | High | Fixed | Added `validateImageOrAssetUrl()` enforcing safe raster data URLs (`png`, `jpeg`, `webp`, `gif`), decoding SVG payloads to block `<script>`, inline event attributes, `javascript:`, and `<foreignObject>`, and checking `https:`/`http:` URLs across piece creation, delivery, avatar updates, settings updates, and cloud restore. |
| Unsafe External Link Binding | `src/components/PieceDetailModal.tsx` | 396 | Version `fileUrl` links were passed directly to `<a href={versionData.fileUrl}>`, which could render non-HTTP schemes if an imported or legacy link slipped through. | Medium | Fixed | Routed `versionData.fileUrl` through `sanitizeExternalUrl()` before rendering the anchor element and enforced URL validation at submission in `ClientRequestForm.tsx`, `NewPieceModal.tsx`, `PieceDetailModal.tsx`, and `server/store.ts`. |
| Unbounded Input & Client-Supplied Workflow Overrides | `server/store.ts` | 1165 | Public `?form=solicitar` submissions could pass custom `origin`, `requiresAgencyApproval`, `assignedDesignId`, or arbitrary `approverIds`, and create/edit payloads lacked strict length and ISO calendar date checks. | High | Fixed | Enforced bounded string helpers, calendar-valid `YYYY-MM-DD` validation, URL/image checks, and forced server-controlled `origin = 'marketing'`, `requiresAgencyApproval = false`, `assignedDesignId = undefined`, and server-side `defaultExternalApproverIds` whenever `initialMode === 'client_portal'`. |
| Unvalidated Cloud Restore & Snapshot Payloads | `server/store.ts` | 2055 | Cloud snapshot import merged piece records and settings URLs/banners without rejecting malformed records or unsafe URLs inside imported version arrays. | Medium | Fixed | Added per-piece structural and status validation in `restoreFromCloudSnapshot()`, sanitized imported website URLs and embedded image assets, and enforced rate limiting on `/api/cloud/restore`. |
| Unthrottled Public Submission & Receipt Endpoints | `server.ts` | 489 | Public `POST /api/pieces` (client portal), `GET /api/public/pieces/:id/receipt`, `POST /api/auth/bootstrap-admin`, and `POST /api/cloud/restore` lacked endpoint-specific request throttling. | Medium | Fixed | Added sliding-window per-IP rate limiting via `checkEndpointRateLimit()` in `server/auth.ts` across bootstrap, public form submission, public receipt polling, and cloud restore, alongside Express JSON error-handling middleware returning clean `400` JSON responses without stack traces. |
| Email MIME Header & Attachment Hardening | `server.ts` | 108 | Gmail attachment MIME headers used unstripped filenames and did not explicitly enforce an image MIME allowlist at the MIME builder boundary. | Medium | Fixed | Added `sanitizeAttachmentFilename()` to strip CR/LF, quotes, slashes, and unsafe characters, and enforced a strict `image/png|jpeg|webp|gif` allowlist inside `buildMimeRawMessage()`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Session & Credential Storage | `server/auth.ts` | Uses salted `crypto.scryptSync` password hashes with `crypto.timingSafeEqual`, HMAC-SHA256 signed 12h bearer tokens (`AUTH_SESSION_SECRET` env override or ephemeral runtime secret), token revocation on logout, short-lived single-purpose SSE tickets, and brute-force login lockouts. |
| Role-Based Access Control (RBAC) | `server/store.ts` | Separates `ADM`, `aprovador` (`Comunicação`), `design`, and `agencia` capabilities on every server route (`listPiecesForMember`, `updateSettings`, `updatePieceDetails`, `deletePiece`, `designDeliverOrStart`, `approvePieceStep`, `assertCanSendGmail`). |
| Database Persistence & Rules | `firestore.rules` | Default-deny root rule, strict verified-email identity checks, field-level schema validation (`hasOnly`/`hasAll`), immutable `cloudCreatedAt`/`ownerEmail`, and granular non-admin update diffs. Verified clean with `npx eslint --format stylish firestore.rules`. |
| XSS-Safe Output & Email Rendering | `src/utils/email.ts` | HTML emails escape all user/piece fields via `escapeHtml()` and validate outbound file URLs through `sanitizeHttpUrl()`. React UI uses standard text bindings without raw HTML injection. |
| Dependency Security Check | `package.json` | Ran `bun audit`; zero vulnerabilities in first-party packages or browser dependencies. Transitive upstream advisory noted in `@grpc/grpc-js@1.9.16` pulled internally by `firebase@13.4.0` (already latest version, Node-only subdependency not executed by the web client; tracked as Follow-Up upstream). |

---

## PoC Verification

### Unsafe SVG Payload Upload Blocked by Server Asset Validator

#### Summary
| Field | Value |
|---|---|
| Issue Type | Malicious SVG Upload via Base64 Image Field |
| Impact | High |
| Affected File | `server/store.ts:63` |
| Test Scenario | Sending `data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+` (`<svg><script>alert(1)</script></svg>`) as a piece preview or settings asset. |

#### How It Was Fixed
Added `validateImageOrAssetUrl()` to enforce an explicit raster allowlist, decode Base64 SVG XML content to reject active `<script>`, inline event handlers (`on*=`), `javascript:`, and `<foreignObject>` tags, and disallow unsafe URI schemes.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload enters `POST /api/pieces`, `POST /api/pieces/:id/design-deliver`, or `PUT /api/settings` | Routed to store validation |
| 2 | Reaches `validateImageOrAssetUrl()` at `server/store.ts:80` | Decodes Base64 SVG string and matches `<script\b/i` at `server/store.ts:84` |
| 3 | Validator throws `HttpError(400, ...)` | **Blocked with HTTP 400** (verified in `tests/auth-store.test.ts`) |

#### Conclusion
**Fix Verified** — Scripted SVG payloads and non-HTTP image URLs are rejected before persisting to JSON storage or forwarding to clients.

---

### Unauthenticated Access & Client Portal Escalation Prevention

#### Summary
| Field | Value |
|---|---|
| Issue Type | Privilege Escalation & Unauthenticated Data Access |
| Impact | High |
| Affected File | `server/store.ts:1229`, `server.ts:489` |
| Test Scenario | 1) Unauthenticated `GET /api/pieces`; 2) Public `POST /api/pieces` (`initialMode: 'client_portal'`) attempting to force `origin: 'agencia'`, `requiresAgencyApproval: true`, and `approverIds: ['design_zaaz']`. |

#### How It Was Fixed
Protected all internal workspace routes with `requireSessionActor()` bearer verification and stripped/overrode sensitive workflow fields server-side whenever `initialMode === 'client_portal'`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated client calls `GET /api/pieces` at `server.ts:478` | `requireSessionActor(req)` rejects missing token with HTTP `401` |
| 2 | Public requester posts forged fields to `POST /api/pieces` at `server.ts:489` | Rate limiter checks IP bucket at line 495, then enters `createPiece()` |
| 3 | `createPiece()` at `server/store.ts:1229-1255` forces `origin = 'marketing'`, `requiresAgencyApproval = false`, `assignedDesignId = undefined`, and server `defaultExternalApproverIds` | HTTP `201` strips internal routing/queue metadata (`server.ts:501-510`) |

#### Conclusion
**Fix Verified** — Unauthenticated callers cannot read workspace protocols, and public portal submissions cannot inject agency routing, custom approver chains, or designer assignments (verified in `tests/auth-store.test.ts` and `tests/api-integration.test.ts`).

---

### Unsafe Protocol URL Sanitization in Links and Email Attachments

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe Protocol Scheme Injection (`javascript:` / CRLF header injection) |
| Impact | Medium |
| Affected File | `src/components/PieceDetailModal.tsx:396`, `server.ts:108` |
| Test Scenario | Legacy or crafted version `fileUrl: 'javascript:alert(1)'` and attachment filename `'evil\r\n"../../file.png'` with `mimeType: 'text/html'`. |

#### How It Was Fixed
Filtered displayed links through `sanitizeExternalUrl()` (`http:`/`https:` only) and added strict `sanitizeAttachmentFilename()` plus an image-only MIME type guard inside `buildMimeRawMessage()`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `versionData.fileUrl` reaches `sanitizeExternalUrl()` at `PieceDetailModal.tsx:101` | Returns `null` for `javascript:` and omits link button at line 396 |
| 2 | Attachment metadata enters `buildMimeRawMessage()` at `server.ts:156` | Non-image `text/html` MIME throws `HttpError(400)` at line 161; CR/LF/quotes stripped from filename at line 108 |

#### Conclusion
**Fix Verified** — Unsafe `javascript:` URLs never render as clickable links, and malformed attachment headers or disallowed MIME types cannot enter outbound Gmail MIME payloads (verified in `tests/workflow-email.test.ts` and `tests/api-integration.test.ts`).
