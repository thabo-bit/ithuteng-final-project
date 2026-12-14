import {
  collection,
  doc,
  getDocs,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import firebaseConfig from '../lib/firebaseProjectConfig';

export const MIGRATION_COLLECTIONS = [
  'subjects',
  'gradeBundles',
  'curriculumConfig',
  'directory',
  'userInvites',
  'groups',
  'lessons',
  'lessonProgress',
  'timetableSlots',
  'studyPlanner',
  'calendarEvents',
  'assessments',
  'submissions',
  'attendance',
  'fees',
  'aiReports',
  'parentFeedback',
  'notifications',
  'leaderboardEntries',
  'announcements',
  'chatRooms',
  'moderationConfig',
  'appSettings',
] as const;

export interface WorkspaceBackupPayload {
  version: 1;
  exportedAt: string;
  sourceProjectId: string;
  sourceDatabaseId: string;
  collections: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
  chatMessages: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
}

function serializeValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (
    typeof val === 'object' &&
    val !== null &&
    'toDate' in val &&
    typeof (val as { toDate?: unknown }).toDate === 'function'
  ) {
    return { __firestoreTimestamp: (val as { toDate: () => Date }).toDate().toISOString() };
  }
  if (Array.isArray(val)) {
    return val.map(serializeValue);
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = serializeValue(v);
      }
    }
    return out;
  }
  return val;
}

function stripTimestampMarkers(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (
    typeof val === 'object' &&
    val !== null &&
    '__firestoreTimestamp' in val
  ) {
    return serverTimestamp();
  }
  if (Array.isArray(val)) {
    return val.map(stripTimestampMarkers);
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripTimestampMarkers(v);
      }
    }
    return out;
  }
  return val;
}

export async function exportWorkspaceBackup(): Promise<{
  payload: WorkspaceBackupPayload;
  totalDocs: number;
}> {
  const collections: WorkspaceBackupPayload['collections'] = {};
  const chatMessages: WorkspaceBackupPayload['chatMessages'] = {};
  let totalDocs = 0;

  for (const colName of MIGRATION_COLLECTIONS) {
    try {
      const snap = await getDocs(collection(db, colName));
      const docs = snap.docs.map((d) => ({
        id: d.id,
        data: serializeValue(d.data()) as Record<string, unknown>,
      }));
      collections[colName] = docs;
      totalDocs += docs.length;
    } catch (err) {
      console.warn(`Skipped exporting ${colName}:`, err);
      collections[colName] = [];
    }
  }

  for (const roomDoc of collections.chatRooms ?? []) {
    try {
      const msgSnap = await getDocs(collection(db, 'chatRooms', roomDoc.id, 'messages'));
      const msgs = msgSnap.docs.map((m) => ({
        id: m.id,
        data: serializeValue(m.data()) as Record<string, unknown>,
      }));
      if (msgs.length > 0) {
        chatMessages[roomDoc.id] = msgs;
        totalDocs += msgs.length;
      }
    } catch (err) {
      console.warn(`Skipped exporting chatRooms/${roomDoc.id}/messages:`, err);
    }
  }

  return {
    payload: {
      version: 1,
      exportedAt: new Date().toISOString(),
      sourceProjectId: firebaseConfig.projectId,
      sourceDatabaseId: firebaseConfig.firestoreDatabaseId || '(default)',
      collections,
      chatMessages,
    },
    totalDocs,
  };
}

function prepareCreatePayload(
  colName: string,
  docId: string,
  raw: Record<string, unknown>,
  actorUid: string,
  now: ReturnType<typeof serverTimestamp>
): Record<string, unknown> {
  const data = stripTimestampMarkers(raw) as Record<string, unknown>;

  if (colName !== 'moderationConfig') {
    data.id = docId;
  }

  if (
    colName === 'subjects' ||
    colName === 'directory' ||
    colName === 'userInvites' ||
    colName === 'groups' ||
    colName === 'lessons' ||
    colName === 'assessments' ||
    colName === 'fees' ||
    colName === 'chatRooms' ||
    colName === 'aiReports'
  ) {
    data.createdAt = now;
    data.updatedAt = now;
  } else if (
    colName === 'timetableSlots' ||
    colName === 'calendarEvents' ||
    colName === 'announcements' ||
    colName === 'attendance' ||
    colName === 'notifications' ||
    colName === 'parentFeedback' ||
    colName === 'studyPlanner'
  ) {
    data.createdAt = now;
  } else if (
    colName === 'gradeBundles' ||
    colName === 'curriculumConfig' ||
    colName === 'lessonProgress' ||
    colName === 'leaderboardEntries' ||
    colName === 'moderationConfig' ||
    colName === 'appSettings'
  ) {
    data.updatedAt = now;
  } else if (colName === 'submissions') {
    data.submittedAt = now;
    data.updatedAt = now;
  }

  if ('createdByUid' in data || colName === 'directory' || colName === 'userInvites' || colName === 'timetableSlots' || colName === 'groups' || colName === 'calendarEvents' || colName === 'fees' || colName === 'notifications' || colName === 'chatRooms') {
    data.createdByUid = actorUid;
  }
  if ('updatedByUid' in data || colName === 'gradeBundles' || colName === 'curriculumConfig' || colName === 'moderationConfig' || colName === 'appSettings') {
    data.updatedByUid = actorUid;
  }
  if (colName === 'lessons' || colName === 'assessments') {
    data.teacherUid = actorUid;
  }
  if (colName === 'announcements') {
    data.authorUid = actorUid;
  }
  if (colName === 'attendance') {
    data.recordedByUid = actorUid;
  }
  if (colName === 'aiReports') {
    data.generatedByUid = actorUid;
  }

  return data;
}

export async function importWorkspaceBackup(
  payload: WorkspaceBackupPayload,
  actorUid: string
): Promise<{ imported: number; skippedExisting: number }> {
  if (!payload || payload.version !== 1 || !payload.collections) {
    throw new Error('Invalid backup file format. Expected an Ithuteng workspace export JSON.');
  }

  const now = serverTimestamp();
  const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  let skippedExisting = 0;

  for (const colName of MIGRATION_COLLECTIONS) {
    const entries = payload.collections[colName] ?? [];
    if (entries.length === 0) continue;

    let existingIds = new Set<string>();
    try {
      const snap = await getDocs(collection(db, colName));
      existingIds = new Set(snap.docs.map((d) => d.id));
    } catch {
      existingIds = new Set<string>();
    }

    for (const item of entries) {
      if (!item?.id || !/^[a-zA-Z0-9_-]+$/.test(item.id)) continue;
      if (existingIds.has(item.id)) {
        skippedExisting += 1;
        continue;
      }
      const docData = prepareCreatePayload(colName, item.id, item.data ?? {}, actorUid, now);
      operations.push((batch) => {
        batch.set(doc(db, colName, item.id), docData);
      });
    }
  }

  for (const [roomId, messages] of Object.entries(payload.chatMessages ?? {})) {
    if (!roomId || !/^[a-zA-Z0-9_-]+$/.test(roomId)) continue;
    let existingMsgIds = new Set<string>();
    try {
      const snap = await getDocs(collection(db, 'chatRooms', roomId, 'messages'));
      existingMsgIds = new Set(snap.docs.map((d) => d.id));
    } catch {
      existingMsgIds = new Set<string>();
    }

    for (const msg of messages) {
      if (!msg?.id || !/^[a-zA-Z0-9_-]+$/.test(msg.id)) continue;
      if (existingMsgIds.has(msg.id)) {
        skippedExisting += 1;
        continue;
      }
      const msgData = stripTimestampMarkers(msg.data ?? {}) as Record<string, unknown>;
      msgData.id = msg.id;
      msgData.senderUid = actorUid;
      msgData.createdAt = now;
      operations.push((batch) => {
        batch.set(doc(db, 'chatRooms', roomId, 'messages', msg.id), msgData);
      });
    }
  }

  for (let i = 0; i < operations.length; i += 350) {
    const chunk = operations.slice(i, i + 350);
    const batch = writeBatch(db);
    chunk.forEach((op) => op(batch));
    await batch.commit();
  }

  return {
    imported: operations.length,
    skippedExisting,
  };
}
