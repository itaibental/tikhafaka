import { auth, db, onAuthStateChanged, signOut, doc, getDoc, configMissing } from "./firebase.js?v=20261220a";
import { APP_NAME } from "./config.js?v=20261220a";
import { esc, $, initAutoGrow, initSaveIndicator, paintSave } from "./ui.js?v=20261220a";
import { renderLogin } from "./views/login.js?v=20261220a";
import { renderTeam } from "./views/team.js?v=20261220a";
import { renderTeacher } from "./views/teacher.js?v=20261220a";
import { renderExaminer } from "./views/examiner.js?v=20261220a";
import { renderAdmin } from "./views/admin.js?v=20261220a";
import { renderProjectView } from "./views/project-view.js?v=20261220a";
import { openAccountModal } from "./views/account.js?v=20261220a";
import { canExamine } from "./roles.js?v=20261220a";
import { isGoogleUser, renderGoogleOnboarding } from "./student-auth.js?v=20261220a";

export const session = { user: null, profile: null };
window.__session = session;

const ROLE_LABEL = { team: "צוות תלמידים", teacher: "מורה", examiner: "בוחן", admin: "מנהל" };

function shell() {
  const p = session.profile;
  document.getElementById("app").innerHTML = `
    <header class="topbar">
      <a href="#/" class="brand"><span class="logo">🎙️</span>${esc(APP_NAME)}</a>
      ${p ? `<div class="who">
        <button type="button" id="saveBtn" class="save-btn ok">✓ הכל נשמר בשרת</button>
        <span class="badge role-${esc(p.role)}">${esc(ROLE_LABEL[p.role] || "")}${p.role === "teacher" && canExamine(p) ? " · בוחן" : ""}</span>
        <span class="who-name">${esc(p.displayName || p.name || "")}</span>
        <button class="btn ghost sm" id="accountBtn">החשבון שלי</button>
        <button class="btn ghost sm" id="logoutBtn">יציאה</button>
      </div>` : ""}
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

  // נכנסו עם Google ועדיין אין צוות – השלמת הרשמה
  if (session.user && !p && isGoogleUser(session.user)) return renderGoogleOnboarding(view, session, refreshSession);
  if (!session.user || !p) return renderLogin(view);

  if ((p.role === "teacher" || p.role === "examiner") && p.status !== "approved") {
    view.innerHTML = `<div class="card center narrow">
      <h2>הבקשה שלך ממתינה לאישור</h2>
      <p>המנהל יאשר את החשבון ויפתח לך גישה. אחרי האישור – רעננו את הדף.</p>
      <button class="btn" onclick="location.reload()">רענון</button></div>`;
    return;
  }

  try {
    if (parts[0] === "view" && parts[1] && p.role !== "team") return await renderProjectView(view, session, parts[1]);
    switch (p.role) {
      case "team": return await renderTeam(view, session, parts);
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

/** טוען מחדש את הפרופיל (למשל מיד אחרי הרשמה, כשהמסמך נוצר אחרי ההתחברות) */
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
      <h2>צריך להגדיר את Firebase</h2>
      <p>פתחו את הקובץ <code>js/config.js</code> והדביקו את פרטי הפרויקט שלכם מ-Firebase Console. הוראות מלאות בקובץ <code>README.md</code>.</p>
    </div></main>`;
    return;
  }
  onAuthStateChanged(auth, async user => {
    if (session.registering) return; // תהליך ההרשמה יטען את הפרופיל בעצמו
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
