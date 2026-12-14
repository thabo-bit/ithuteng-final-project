import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type QueryConstraint,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';

export async function fetchCollection<T>(
  collectionName: string,
  constraints: QueryConstraint[] = [],
  maxDocs = 100
): Promise<T[]> {
  try {
    const q = query(collection(db, collectionName), ...constraints, limit(maxDocs));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as T);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

export function subscribeCollection<T>(
  collectionName: string,
  constraints: QueryConstraint[] = [],
  onData: (items: T[]) => void,
  onError?: (error: unknown) => void,
  maxDocs = 150
): Unsubscribe {
  const q = query(collection(db, collectionName), ...constraints, limit(maxDocs));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ ...d.data(), id: d.id }) as T));
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function fetchDocument<T>(collectionName: string, id: string): Promise<T | null> {
  try {
    const snap = await getDoc(doc(db, collectionName, id));
    if (!snap.exists()) return null;
    return { ...snap.data(), id: snap.id } as T;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${collectionName}/${id}`);
  }
}

export async function upsertDocument(
  collectionName: string,
  id: string,
  data: Record<string, unknown>,
  isNew = true
): Promise<void> {
  try {
    const ref = doc(db, collectionName, id);
    if (isNew) {
      await setDoc(ref, {
        ...data,
        id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...data,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `${collectionName}/${id}`
    );
  }
}

export async function removeDocument(collectionName: string, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, collectionName, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${collectionName}/${id}`);
  }
}

export async function createImmutableDoc(
  collectionName: string,
  id: string,
  data: Record<string, unknown>
): Promise<void> {
  try {
    await setDoc(doc(db, collectionName, id), {
      ...data,
      id,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${collectionName}/${id}`);
  }
}

export async function sendChatMessageDoc(
  roomId: string,
  messageId: string,
  data: Record<string, unknown>
): Promise<void> {
  try {
    await setDoc(doc(db, 'chatRooms', roomId, 'messages', messageId), {
      ...data,
      id: messageId,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `chatRooms/${roomId}/messages/${messageId}`);
  }
}

export async function updateChatMessageModeration(
  roomId: string,
  messageId: string,
  data: Record<string, unknown>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'chatRooms', roomId, 'messages', messageId), data);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `chatRooms/${roomId}/messages/${messageId}`);
  }
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function formatVideoEmbed(url: string): {
  platform: 'youtube' | 'facebook' | 'supabase' | 'other' | 'none';
  embedUrl: string | null;
  directVideoUrl: string | null;
} {
  const trimmed = url.trim();
  if (!trimmed) return { platform: 'none', embedUrl: null, directVideoUrl: null };
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      return { platform: 'none', embedUrl: null, directVideoUrl: null };
    }
    const host = u.hostname.toLowerCase();
    if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') {
      let videoId = u.searchParams.get('v') || '';
      if (!videoId && host === 'youtu.be') {
        videoId = u.pathname.replace(/^\/+/, '').split('/')[0] || '';
      }
      if (!videoId && u.pathname.includes('/embed/')) {
        videoId = u.pathname.split('/embed/')[1]?.split('/')[0] || '';
      }
      if (!videoId && u.pathname.includes('/shorts/')) {
        videoId = u.pathname.split('/shorts/')[1]?.split('/')[0] || '';
      }
      const safeVideoId = videoId.replace(/[^a-zA-Z0-9_-]/g, '');
      if (safeVideoId) {
        return {
          platform: 'youtube',
          embedUrl: `https://www.youtube.com/embed/${safeVideoId}`,
          directVideoUrl: null,
        };
      }
    }
    if (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.watch') {
      return {
        platform: 'facebook',
        embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(trimmed)}&show_text=false&width=560`,
        directVideoUrl: null,
      };
    }
    const isSupabaseStorage =
      (host.endsWith('.supabase.co') || host === 'supabase.co' || host.endsWith('.supabase.in')) &&
      u.pathname.includes('/storage/v1/object/');
    const isDirectVideoFile = /\.(mp4|webm|mov|m4v|ogv|ogg)$/i.test(u.pathname);
    if (isSupabaseStorage || isDirectVideoFile) {
      return {
        platform: 'supabase',
        embedUrl: null,
        directVideoUrl: trimmed,
      };
    }
    return { platform: 'other', embedUrl: null, directVideoUrl: null };
  } catch {
    return { platform: 'none', embedUrl: null, directVideoUrl: null };
  }
}

export { where, orderBy };
