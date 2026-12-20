// ===== יצירת צוות תלמידים – משותף להרשמה עצמית ולהוספה על ידי המורה =====
import { doc, serverTimestamp, createTeamAccount } from "./firebase.js?v=20261220a";

export const isFullName = s => String(s || "").trim().split(/\s+/).filter(w => w.length > 1).length >= 2;
export const cleanName = s => String(s || "").trim().replace(/\s+/g, " ");

/**
 * מוסיף ל-batch את כל המסמכים של צוות חדש.
 * info: { members, password, authEmail, username?, provider?, schoolId, schoolName, teacherUid, teacherName, topic?, projectName?, createdBy }
 */
export function addTeamDocs(batch, db, uid, info) {
  const displayName = info.members.join(", ");
  const base = { schoolId: info.schoolId, teacherUid: info.teacherUid };
  // שם משתמש שהצוות בחר / כניסה עם Google
  const login = {};
  if (info.username) login.username = info.username;
  if (info.provider) login.provider = info.provider;
  const main = {};
  if (info.topic) main.projectDescription = info.topic;
  if (info.projectName) main.projectName = info.projectName;
  batch.set(doc(db, "users", uid), {
    role: "team", status: "approved", displayName, members: info.members, authEmail: info.authEmail, ...login, ...base,
    schoolName: info.schoolName || "", teacherName: info.teacherName || "", createdBy: info.createdBy || "self", createdAt: serverTimestamp()
  });
  batch.set(doc(db, "teamDirectory", uid), { displayName, members: info.members, authEmail: info.authEmail, ...login, ...base });
  batch.set(doc(db, "secrets", uid), { password: info.password, ...login, ...base });
  batch.set(doc(db, "projects", uid), {
    teamUid: uid, displayName, members: info.members, ...base,
    schoolName: info.schoolName || "", teacherName: info.teacherName || "",
    stages: Object.keys(main).length ? { main: { data: main, status: "progress" } } : {},
    createdBy: info.createdBy || "self", createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
  return displayName;
}

// ---------- מורה שותף (משותף להרשמה ולדשבורד המורה) ----------
export function coTeacherFields() {
  return `<label>שם מלא של המורה השותף <input id="coName" maxlength="60"></label>
    <label>דוא"ל של המורה השותף <input type="email" id="coMail"></label>
    <label>סיסמה ראשונית למורה השותף (לפחות 6 תווים) <input type="text" id="coPass" autocomplete="off"></label>`;
}
export function readCoTeacher(root = document) {
  const q = id => root.querySelector("#" + id)?.value.trim() || "";
  const name = q("coName"), email = q("coMail"), password = q("coPass");
  if (!name && !email && !password) return {};
  if (!name || !email) return { error: "מלאו שם ודוא״ל של המורה השותף (או השאירו ריק)" };
  if (password.length < 6) return { error: "סיסמת המורה השותף חייבת להכיל לפחות 6 תווים" };
  return { name, email, password };
}
/** יוצר חשבון מורה שותף (ממתין לאישור המנהל) בלי לנתק את המשתמש הנוכחי */
export async function registerCoTeacher(co, leadUid, leadName, schoolIds) {
  return createTeamAccount(co.email, co.password, (batch, db2, uid) => {
    batch.set(doc(db2, "users", uid), {
      role: "teacher", status: "pending", name: co.name, displayName: co.name, email: co.email,
      schoolIds, requestedLeadUid: leadUid, requestedLeadName: leadName, createdAt: serverTimestamp()
    });
    batch.set(doc(db2, "staffSecrets", uid), { email: co.email, password: co.password, name: co.name, updatedAt: serverTimestamp() });
  });
}
