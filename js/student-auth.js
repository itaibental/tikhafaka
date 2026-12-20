// ===== כניסת תלמידים: שם משתמש וסיסמה שהצוות בוחר, או חשבון Google =====
// משותף לתיק ההפקה (התיקייה הראשית) ולאפליקציית ההגשות (submissions).
import {
  auth, db, GoogleAuthProvider, signInWithPopup, signOut, signInWithEmailAndPassword,
  collection, list, writeBatch, logAction
} from "./firebase.js?v=20261220a";
import { TEAM_EMAIL_DOMAIN, ADMIN_EMAIL } from "./config.js?v=20261220a";
import { esc, $, toast, errMsg } from "./ui.js?v=20261220a";
import { addTeamDocs, isFullName, cleanName } from "./teams.js?v=20261220a";

// ---------- שם משתמש ----------
// שם המשתמש הופך לכתובת הפנימית של החשבון: <שם>@teams.podcast-studio.app (לא נשלח אליה דואר)
const RESERVED = new Set(["admin", "administrator", "root", "teacher", "examiner", "manager", "test"]);
export const normUsername = u => String(u || "").trim().toLowerCase();
/** מחזיר הודעת שגיאה, או "" אם שם המשתמש תקין */
export function usernameError(u) {
  const n = normUsername(u);
  if (!n) return "בחרו שם משתמש";
  if (!/^[a-z0-9][a-z0-9._-]{2,19}$/.test(n)) return "שם משתמש: 3–20 תווים באנגלית, ספרות, נקודה, מקף או קו תחתון, ומתחיל באות או ספרה";
  if (RESERVED.has(n) || `${n}@${TEAM_EMAIL_DOMAIN}` === ADMIN_EMAIL) return "שם המשתמש הזה שמור. בחרו שם אחר";
  return "";
}
export const usernameEmail = u => `${normUsername(u)}@${TEAM_EMAIL_DOMAIN}`;

/** כניסה עם שם משתמש וסיסמה */
export async function loginWithUsername(username, password) {
  const err = usernameError(username);
  if (err && !normUsername(username)) throw new Error(err);
  try { await signInWithEmailAndPassword(auth, usernameEmail(username), password); }
  catch (e) {
    if (["auth/invalid-credential", "auth/user-not-found", "auth/wrong-password", "auth/invalid-email"].includes(e.code))
      throw new Error("שם המשתמש או הסיסמה שגויים");
    throw e;
  }
}

/** טופס כניסה בשם משתמש (HTML) */
export const usernameLoginHtml = () => `
  <label>שם משתמש <input id="uName" dir="ltr" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
  <label>סיסמה <input type="password" id="uPass" autocomplete="current-password"></label>
  <button class="btn full" id="uLogin">כניסה</button>`;
export function bindUsernameLogin(root = document) {
  const go = async () => {
    try { await loginWithUsername(root.querySelector("#uName").value, root.querySelector("#uPass").value); }
    catch (e) { toast(e.code ? errMsg(e) : e.message, "err"); }
  };
  root.querySelector("#uLogin").onclick = go;
  root.querySelector("#uPass").onkeydown = e => { if (e.key === "Enter") go(); };
}

// ---------- Google ----------
export const googleButtonHtml = (label = "כניסה עם חשבון Google") => `
  <button class="btn ghost full google-btn" id="gLogin" type="button">
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
    ${esc(label)}</button>`;
export function bindGoogleLogin(root = document) {
  root.querySelector("#gLogin").onclick = async () => {
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await signInWithPopup(auth, provider);
      // אם לחשבון אין עדיין צוות – האפליקציה תציג את מסך "השלמת ההרשמה"
    } catch (e) {
      if (e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request") return;
      if (e.code === "auth/operation-not-allowed") return toast("הכניסה עם Google עדיין לא הופעלה במערכת. פנו למנהל", "err");
      if (e.code === "auth/unauthorized-domain") return toast("הכתובת של האתר לא מורשית לכניסה עם Google. פנו למנהל", "err");
      toast(errMsg(e), "err");
    }
  };
}
export const isGoogleUser = user => !!user?.providerData?.some(p => p.providerId === "google.com");

/**
 * מסך השלמת הרשמה למי שנכנס עם Google ועדיין אין לו צוות: בית ספר ושמות התלמידים.
 * onDone() נקרא אחרי שהצוות נוצר.
 */
export async function renderGoogleOnboarding(view, session, onDone) {
  const user = auth.currentUser;
  view.innerHTML = `<p class="muted">טוען...</p>`;
  const schools = (await list(collection(db, "schools"))).sort((a, b) => a.name.localeCompare(b.name, "he"));
  view.innerHTML = `<div class="card narrow">
    <h2>👋 ברוכים הבאים</h2>
    <p>נכנסתם עם חשבון Google <b dir="ltr">${esc(user.email || "")}</b>. נשאר רק לבחור בית ספר ולכתוב את שמות חברי הצוות.</p>
    <label>בית הספר <select id="goSchool"><option value="">בחרו בית ספר</option>
      ${schools.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}</select></label>
    ${[1, 2, 3].map(i => `<label>שם מלא – תלמיד/ה ${i} <input id="goM${i}" maxlength="60" placeholder="שם פרטי ושם משפחה" ${i === 1 ? `value="${esc(user.displayName || "")}"` : ""}></label>`).join("")}
    <button class="btn full" id="goSave">יצירת הצוות</button>
    <p class="small"><a href="#" id="goOut">זה לא החשבון הנכון? יציאה</a></p></div>`;
  $("#goOut").onclick = e => { e.preventDefault(); signOut(auth); };
  $("#goSave").onclick = async () => {
    const schoolId = $("#goSchool").value;
    const members = [1, 2, 3].map(i => cleanName($("#goM" + i).value)).filter(Boolean);
    if (!schoolId) return toast("בחרו בית ספר", "err");
    if (!members.length) return toast("יש להזין לפחות שם תלמיד אחד", "err");
    if (members.some(m => !isFullName(m))) return toast("יש לכתוב שם מלא – שם פרטי ושם משפחה – לכל תלמיד/ה", "err");
    const school = schools.find(s => s.id === schoolId);
    const btn = $("#goSave"); btn.disabled = true;
    try {
      const batch = writeBatch(db);
      const displayName = addTeamDocs(batch, db, user.uid, {
        members, password: "", authEmail: user.email || "", provider: "google", schoolId, schoolName: school?.name || "",
        teacherUid: "", teacherName: "", createdBy: "self-google"
      });
      await batch.commit();
      await onDone();
      logAction(session.profile, "יצירת צוות עם Google", displayName);
      toast("הצוות נוצר בהצלחה!");
    } catch (e) { btn.disabled = false; toast(errMsg(e), "err"); }
  };
}
