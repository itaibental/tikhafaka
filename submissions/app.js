// ===== אפליקציית הגשת פרויקטים ושיפוט – ניתוב והתחברות =====
// משתמשת באותו פרויקט Firebase, באותם משתמשים ובאותם בתי ספר של תיק ההפקה (התיקייה הראשית).
import { auth, db, onAuthStateChanged, signOut, doc, getDoc, configMissing } from "../js/firebase.js?v=20261210g";
import { esc, $, initAutoGrow, initSaveIndicator, paintSave } from "../js/ui.js?v=20261210g";
import { canExamine } from "../js/roles.js?v=20261210g";
import { renderLogin } from "./views/login.js?v=20261210g";
import { renderTeam } from "./views/team.js?v=20261210g";
import { renderTeacher } from "./views/teacher.js?v=20261210g";
import { renderExaminer } from "./views/examiner.js?v=20261210g";
import { renderAdmin } from "./views/admin.js?v=20261210g";
import { openAccountModal } from "./views/account.js?v=20261210g";

export const APP_TITLE = "הגשת פרויקטים ושיפוט";
export const session = { user: null, profile: null };
window.__session = session;

const ROLE_LABEL = { team: "צוות תלמידים", teacher: "מורה", examiner: "בוחן", admin: "מנהל" };

function shell() {
  const p = session.profile;
  document.getElementById("app").innerHTML = `
    <header class="topbar">
      <a href="#/" class="brand"><span class="logo">📁</span>${esc(APP_TITLE)}</a>
      <div class="who">
        <a class="app-switch" href="../">🎙️ לתיק ההפקה הדיגיטלי</a>
        ${p ? `<button type="button" id="saveBtn" class="save-btn ok">✓ הכל נשמר בשרת</button>
        <span class="badge role-${esc(p.role)}">${esc(ROLE_LABEL[p.role] || "")}${p.role === "teacher" && canExamine(p) ? " · בוחן" : ""}</span>
        <span class="who-name">${esc(p.displayName || p.name || "")}</span>
        <button class="btn ghost sm" id="accountBtn">החשבון שלי</button>
        <button class="btn ghost sm" id="logoutBtn">יציאה</button>` : ""}
      </div>
    </header>
    <main id="view" class="container"></main>`;
  if (p) {
    $("#logoutBtn").onclick = () => signOut(auth).then(() => { location.hash = "#/"; });
    $("#accountBtn").onclick = () => openAccountModal(session);
    paintSave();
  }
}

export async function route() {
  const view = $("#view");
  if (!view) return;
  const parts = (location.hash.replace(/^#\/?/, "").split("?")[0] || "").split("/").filter(Boolean);
  const p = session.profile;
  window.scrollTo(0, 0);
  document.querySelectorAll(".modal-backdrop").forEach(m => m.remove());

  if (!session.user || !p) return renderLogin(view);

  if ((p.role === "teacher" || p.role === "examiner") && p.status !== "approved") {
    view.innerHTML = `<div class="card center narrow">
      <h2>${p.status === "blocked" ? "החשבון חסום" : p.status === "rejected" ? "בקשת ההרשמה לא אושרה" : "הבקשה שלך ממתינה לאישור"}</h2>
      ${p.status === "rejected" ? `<p>לפרטים פנו למנהל המערכת.</p>` : `<p>${p.role === "examiner" ? "המנהל יאשר את החשבון וישייך אותך לבתי הספר שבהם תבחן/י." : "המנהל יאשר את החשבון ויפתח לך גישה."} אחרי האישור – רעננו את הדף.</p>`}
      <button class="btn" onclick="location.reload()">רענון</button></div>`;
    return;
  }

  try {
    switch (p.role) {
      case "team": return await renderTeam(view, session);
      case "teacher":
        if (parts[0] === "exam" && canExamine(p)) return await renderExaminer(view, session, parts);
        return await renderTeacher(view, session, parts);
      case "examiner": return await renderExaminer(view, session, parts);
      case "admin": return await renderAdmin(view, session, parts);
      default: view.innerHTML = `<div class="card">תפקיד לא מוכר.</div>`;
    }
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="card error">אירעה שגיאה בטעינת הדף: ${esc(e.message || e)}</div>`;
  }
}

/** טוען מחדש את הפרופיל (למשל מיד אחרי הרשמה) */
export async function refreshSession() {
  const user = auth.currentUser;
  session.user = user;
  session.profile = null;
  if (user) {
    const snap = await getDoc(doc(db, "users", user.uid));
    session.profile = snap.exists() ? { id: snap.id, ...snap.data() } : null;
  }
  shell();
  route();
}

function boot() {
  initAutoGrow();
  initSaveIndicator();
  if (configMissing) {
    document.getElementById("app").innerHTML = `<main class="container"><div class="card narrow">
      <h2>צריך להגדיר את Firebase</h2><p>ההגדרות נמצאות בקובץ <code>js/config.js</code> שבתיקייה הראשית.</p></div></main>`;
    return;
  }
  onAuthStateChanged(auth, async user => {
    if (session.registering) return;
    session.user = user;
    session.profile = null;
    if (user) {
      try {
        const snap = await getDoc(doc(db, "users", user.uid));
        session.profile = snap.exists() ? { id: snap.id, ...snap.data() } : null;
      } catch (e) { console.error(e); }
    }
    shell();
    route();
  });
  window.addEventListener("hashchange", route);
}

boot();
