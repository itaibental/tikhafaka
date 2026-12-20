import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, updatePassword, sendPasswordResetEmail, EmailAuthProvider, reauthenticateWithCredential,
  GoogleAuthProvider, signInWithPopup
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection, getDocs,
  query, where, orderBy, limit, serverTimestamp, writeBatch, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./config.js?v=20261220a";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut,
  updatePassword, sendPasswordResetEmail, EmailAuthProvider, reauthenticateWithCredential,
  GoogleAuthProvider, signInWithPopup,
  doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection, getDocs, query, where,
  orderBy, limit, serverTimestamp, writeBatch, onSnapshot
};

export const configMissing = String(firebaseConfig.apiKey).includes("REPLACE_ME");

/** מחזיר רשימת מסמכים {id, ...data} */
export async function list(q) {
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
export async function getOne(path, ...segs) {
  const snap = await getDoc(doc(db, path, ...segs));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/** רישום פעולה ביומן הפעילות (נקרא רק ע"י המנהל) */
export async function logAction(profile, action, target = "") {
  try {
    if (!auth.currentUser) return;
    await addDoc(collection(db, "logs"), {
      uid: auth.currentUser.uid,
      name: profile?.displayName || profile?.name || "",
      role: profile?.role || "",
      action, target,
      at: serverTimestamp()
    });
  } catch (e) { console.warn("log failed", e); }
}

/**
 * יצירת צוות על ידי מורה: נוצר חשבון לצוות באפליקציה משנית, והמסמכים נכתבים בשם הצוות –
 * בלי לנתק את המורה.  writeDocs(batch, db2, uid) מוסיף את המסמכים ל-batch.
 */
export async function createTeamAccount(authEmail, password, writeDocs) {
  const secondary = initializeApp(firebaseConfig, "team-" + Date.now());
  try {
    const a2 = getAuth(secondary);
    const db2 = getFirestore(secondary);
    const cred = await createUserWithEmailAndPassword(a2, authEmail, password);
    const batch = writeBatch(db2);
    writeDocs(batch, db2, cred.user.uid);
    await batch.commit();
    await signOut(a2);
    return cred.user.uid;
  } finally {
    await deleteApp(secondary);
  }
}

/**
 * שינוי סיסמה של צוות על ידי מנהל: מתחברים לצוות באפליקציה משנית
 * (בעזרת הסיסמה השמורה), מחליפים סיסמה, ומתנתקים — בלי לנתק את המנהל.
 */
export async function resetTeamPassword(authEmail, oldPassword, newPassword) {
  const secondary = initializeApp(firebaseConfig, "secondary-" + Date.now());
  try {
    const a2 = getAuth(secondary);
    const cred = await signInWithEmailAndPassword(a2, authEmail, oldPassword);
    await updatePassword(cred.user, newPassword);
    await signOut(a2);
  } finally {
    await deleteApp(secondary);
  }
}
