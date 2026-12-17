# Security Specification & Payload-First TDD (`Kipra`)

## 1. Data Invariants

1. **Ownership Isolation**: Every document in `users/{userId}`, `notes/{noteId}`, `tagRules/{tagId}`, and `agentLogs/{logId}` belongs strictly to one verified authenticated user (`ownerId == request.auth.uid` or `userId == request.auth.uid`). No cross-user reads or writes are permitted.
2. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Immutable Audit & Ownership Fields**: `ownerId`, `uid`, and `createdAt` can never be mutated after document creation. `agentLogs` are append-only (updates forbidden; owners may only read or delete their own logs).
4. **Strict Timestamps**: `createdAt == request.time` on creation and `updatedAt == request.time` on creation and update.
5. **Bounded Payloads**: Every string enforces exact blueprint `maxLength` bounds; `tags` is bounded to `<= 15` lowercase slugs; `checklist` is bounded to `<= 50` items; document IDs satisfy `^[a-zA-Z0-9_\-]+$` (`<= 128` chars).
6. **Zero Shadow Fields**: Both creation (`keys().hasOnly(...)`) and action-based updates (`diff().affectedKeys().hasOnly(...)`) reject any undeclared or ghost fields.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Identity Spoofing on Note Create**: Authenticated as `userA`, attempt to create `/notes/n1` with `ownerId: "userB"`. Expected: `PERMISSION_DENIED`.
2. **Unverified Email Write**: Authenticated with `email_verified: false`, attempt to create `/notes/n2`. Expected: `PERMISSION_DENIED`.
3. **Cross-User Note Read**: Authenticated as `userA`, attempt `get` on `/notes/userB_note`. Expected: `PERMISSION_DENIED`.
4. **Cross-User PII Read**: Authenticated as `userA`, attempt `get` on `/users/userB`. Expected: `PERMISSION_DENIED`.
5. **Unscoped List Query**: Authenticated as `userA`, attempt `list` on `/notes` without `where('ownerId', '==', 'userA')`. Expected: `PERMISSION_DENIED`.
6. **Shadow Field Injection on Create**: Create `/notes/n3` with valid fields plus ghost key `isAdmin: true`. Expected: `PERMISSION_DENIED`.
7. **Shadow Field Injection on Update**: Update `/notes/n1` with `affectedKeys` including `role: "admin"`. Expected: `PERMISSION_DENIED`.
8. **Ownership Hijack on Update**: Update `/notes/n1` changing `ownerId` from `userA` to `userB`. Expected: `PERMISSION_DENIED`.
9. **Immutable Timestamp Tampering**: Update `/notes/n1` modifying `createdAt` or passing client-fabricated `updatedAt != request.time`. Expected: `PERMISSION_DENIED`.
10. **Denial-of-Wallet Oversized Content / Tag Overflow**: Create `/notes/n4` with `content.size() > 15000` or `tags.size() > 15`. Expected: `PERMISSION_DENIED`.
11. **Value Poisoning on Enum**: Update `/notes/n1` with `color: "neon-hack"` or `lastEditedBy: "root"`. Expected: `PERMISSION_DENIED`.
12. **Immutable Log Tampering & ID Poisoning**: Attempt `update` on `/agentLogs/log1` or create `/notes/bad$id!@#` with invalid path ID. Expected: `PERMISSION_DENIED`.
