/**
 * Security Rules Specification Verification Suite (Dirty Dozen Payloads)
 * Maps each adversarial payload in security_spec.md to the Firestore rules invariants.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedBy: string;
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Note Create',
    operation: 'create',
    path: '/notes/note_spoof_1',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userB', title: 'Spoofed' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidNote(incoming()) -> data.ownerId == request.auth.uid',
  },
  {
    id: 2,
    name: 'Unverified Email Write',
    operation: 'create',
    path: '/notes/note_unverified_2',
    auth: { uid: 'userA', email_verified: false },
    payload: { ownerId: 'userA', title: 'Unverified' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isVerifiedUser() -> request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Cross-User Note Read',
    operation: 'get',
    path: '/notes/userB_note',
    auth: { uid: 'userA', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'existing().ownerId == request.auth.uid',
  },
  {
    id: 4,
    name: 'Cross-User PII Read',
    operation: 'get',
    path: '/users/userB',
    auth: { uid: 'userA', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isOwner(userId)',
  },
  {
    id: 5,
    name: 'Unscoped List Query',
    operation: 'list',
    path: '/notes',
    auth: { uid: 'userA', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'allow list: if isSignedIn() && resource.data.ownerId == request.auth.uid',
  },
  {
    id: 6,
    name: 'Shadow Field Injection on Create',
    operation: 'create',
    path: '/notes/note_shadow_6',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', isAdmin: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidNote -> data.keys().hasOnly([...])',
  },
  {
    id: 7,
    name: 'Shadow Field Injection on Update',
    operation: 'update',
    path: '/notes/note_1',
    auth: { uid: 'userA', email_verified: true },
    payload: { role: 'admin' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'affectedKeys().hasOnly([...])',
  },
  {
    id: 8,
    name: 'Ownership Hijack on Update',
    operation: 'update',
    path: '/notes/note_1',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userB' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().ownerId == existing().ownerId',
  },
  {
    id: 9,
    name: 'Immutable Timestamp Tampering',
    operation: 'update',
    path: '/notes/note_1',
    auth: { uid: 'userA', email_verified: true },
    payload: { createdAt: '1999-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'incoming().createdAt == existing().createdAt && incoming().updatedAt == request.time',
  },
  {
    id: 10,
    name: 'Oversized Content / Tag Overflow',
    operation: 'create',
    path: '/notes/note_big_10',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', content: 'x'.repeat(16000), tags: Array(20).fill('tag') },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'data.content.size() <= 15000 && data.tags.size() <= 15',
  },
  {
    id: 11,
    name: 'Value Poisoning on Enum',
    operation: 'update',
    path: '/notes/note_1',
    auth: { uid: 'userA', email_verified: true },
    payload: { color: 'neon-hack', lastEditedBy: 'root' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'isValidColor(data.color) && isValidEditor(data.lastEditedBy)',
  },
  {
    id: 12,
    name: 'Immutable Log Tampering & ID Poisoning',
    operation: 'update',
    path: '/agentLogs/log_1',
    auth: { uid: 'userA', email_verified: true },
    payload: { summary: 'Altered history' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedBy: 'agentLogs allow update: if false; and isValidId(noteId)',
  },
];
