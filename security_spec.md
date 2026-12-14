# Ithuteng Extra Lessons — Security Specification (Phase 0)

## 1. Data Invariants
1. **Default-Deny Baseline**: Every path defaults to `false` unless explicitly matched with authenticated, email-verified RBAC checks.
2. **Admin-Controlled Provisioning**: Only verified Administrators (`richardramashala6@gmail.com` or docs in `/admins/{uid}`) may create/deactivate other users' roles, manage fees, approve AI parent reports, or edit moderation rules.
3. **PII & Financial Isolation**: `/users/{uid}` (containing email/phone) and `/fees/{feeId}` are readable strictly by the owning user, linked parent (`parentUids`), or Admin. Unrelated learners/parents cannot read each other's fees or PII.
4. **Submission Integrity**: Learners may create/submit their own `/submissions/{submissionId}` (`status` in `['in_progress', 'submitted']`), but ONLY verified Teachers or Admins may transition `status` to `'marked'`, set `finalScore`, or write `teacherFeedback`.
5. **Leaderboard Anonymization**: `/leaderboardEntries/{entryId}` stores only `maskedName` (e.g., `R*** M***` or `Learner 02`) and `averageScore`, never full names or PII.
6. **Parent Scoping**: Parents may only read `/directory`, `/submissions`, `/attendance`, `/fees`, and `/aiReports` (when `approvedForParent == true`) where `request.auth.uid in resource.data.parentUids`.
7. **Chat Participant Master Gate**: Access to `/chatRooms/{roomId}/messages/{messageId}` requires fetching the parent `/chatRooms/{roomId}` document and confirming `request.auth.uid in room.participantUids` (or Admin) and `room.isLocked == false` on message creation.
8. **Temporal & ID Integrity**: Single-document operations validate `isValidId(id)` (`^[a-zA-Z0-9_\\-]+$`, `<= 128` chars), string fields enforce `.size()` bounds, arrays enforce `.size() <= MAX`, and `createdAt`/`updatedAt` enforce `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read on `/users/learner-1`**: `auth = null` -> DENIED.
2. **Self-Privilege Escalation on `/users/{uid}`**: Learner updates `{ role: "admin" }` -> DENIED (`affectedKeys` blocks `role`, `isValidUserProfile` / tiered rule blocks non-admin role write).
3. **Spoofed Unverified Email Admin Claim**: `email = "richardramashala6@gmail.com", email_verified = false` -> DENIED (`email_verified == true` required).
4. **Shadow Field Injection on `/announcements/{id}`**: Admin/Teacher create includes extra `"isSystemVerified": true` -> DENIED (`data.keys().hasOnly(...)`).
5. **Cross-Learner Fee Snooping on `/fees/{feeId}`**: Learner A reads Learner B's fee record -> DENIED (`learnerUid == request.auth.uid`).
6. **Learner Self-Grading on `/submissions/{id}`**: Learner updates `{ status: "marked", finalScore: 100 }` -> DENIED (Tier 2 learner branch restricts `status` to `submitted`).
7. **Unapproved AI Report Leak to Parent on `/aiReports/{id}`**: Parent reads report where `approvedForParent == false` -> DENIED.
8. **ID Poisoning on `/lessons/{id}`**: Document ID is 200 chars or contains `$` -> DENIED (`isValidId` fails).
9. **Locked Chat Room Posting on `/chatRooms/{roomId}/messages/{msgId}`**: Learner posts message when `room.isLocked == true` -> DENIED (Master Gate `get()`).
10. **Non-Participant Chat Read**: User not in `participantUids` reads `/chatRooms/{roomId}/messages/{msgId}` -> DENIED.
11. **Client Timestamp Forgery on `/studyPlanner/{id}`**: Learner creates item with `createdAt` in 2020 -> DENIED (`incoming().createdAt == request.time`).
12. **Blanket List Scraping on `/submissions`**: Learner queries `collection(db, 'submissions')` without `where('learnerUid', '==', uid)` -> DENIED (`allow list` checks `resource.data.learnerUid == request.auth.uid`).
