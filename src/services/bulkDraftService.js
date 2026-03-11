import { doc, setDoc, getDocs, collection, deleteDoc } from 'firebase/firestore';
import { db } from './firebase';

const DRAFT_COLLECTION = 'bulkUploadDrafts';

export async function saveDraft(sessionId, userId, data) {
  const draftRef = doc(db, DRAFT_COLLECTION, `${sessionId}__${userId}`);
  await setDoc(draftRef, {
    sessionId,
    userId,
    data,
    savedAt: new Date().toISOString(),
    status: 'draft'
  });
}

export async function loadDraftsForSession(sessionId) {
  const allDrafts = await getDocs(collection(db, DRAFT_COLLECTION));
  const result = new Map();
  allDrafts.forEach(docSnap => {
    const d = docSnap.data();
    if (d.sessionId === sessionId) result.set(d.userId, d.data);
  });
  return result;
}

export async function deleteDraft(sessionId, userId) {
  await deleteDoc(doc(db, DRAFT_COLLECTION, `${sessionId}__${userId}`));
}

export async function listAllDraftSessions() {
  const allDrafts = await getDocs(collection(db, DRAFT_COLLECTION));
  const sessions = new Map();
  allDrafts.forEach(docSnap => {
    const d = docSnap.data();
    if (!sessions.has(d.sessionId)) sessions.set(d.sessionId, { sessionId: d.sessionId, users: [], savedAt: d.savedAt });
    sessions.get(d.sessionId).users.push(d.userId);
  });
  return Array.from(sessions.values());
}