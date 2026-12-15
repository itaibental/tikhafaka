// ===== מסך כניסה: תלמידים, מורים, בוחנים (כולל רישום בוחן חדש) ומנהל =====
import {
  auth, db, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail,
  doc, collection, query, where, writeBatch, list, serverTimestamp, logAction
} from "../../js/firebase.js?v=20261215a";
import { TEAM_EMAIL_DOMAIN, ADMIN_EMAIL } from "../../js/config.js?v=20261215a";
import { esc, $, toast, errMsg } from "../../js/ui.js?v=20261215a";
import { addTeamDocs, isFullName, cleanName } from "../../js/teams.js?v=20261215a";
import { session, refreshSession, APP_TITLE } from "../app.js?v=20261215a";

let schoolsCache = null;
let paneToken = 0;
async function loadSchools() {
  if (!schoolsCache) schoolsCache = (await list(collection(db, "schools"))).sort((a, b) => a.name.localeCompare(b.name, "he"));
  return schoolsCache;
}

export async function renderLogin(view) {
  schoolsCache = null; // רשימה עדכנית בכל כניסה למסך (למשל אחרי שהמנהל הוסיף בתי ספר)
  view.innerHTML = `
    <section class="hero">
      <h1>📁 ${esc(APP_TITLE)}</h1>
      <p>איסוף הקישורים לתיקי ההפקה ולפרקים בספוטיפיי, ניהול ההגשות ושיפוט הפרויקטים.</p>
    </section>
    <div class="card narrow">
      <div class="tabs" role="tablist">
        <button class="tab active" data-tab="students">תלמידים</button>
        <button class="tab" data-tab="staff">מורים, בוחנים ומנהל</button>
      </div>
      <div id="loginBody"></div>
    </div>`;
  view.querySelectorAll(".tab").forEach(t => t.onclick = () => {
    view.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x === t));
    t.dataset.tab === "students" ? studentsPane() : staffPane();
  });
  studentsPane();
}

// ---------------- תלמידים ----------------
async function studentsPane() {
  const body = $("#loginBody");
  body.innerHTML = `<p class="muted">טוען בתי ספר...</p>`;
  let schools;
  const token = ++paneToken;
  try { schools = await loadSchools(); } catch (e) { body.innerHTML = `<p class="error">${esc(errMsg(e))}</p>`; return; }
  if (token !== paneToken) return; // בינתיים עברו ללשונית אחרת
  if (!schools.length) { body.innerHTML = `<p class="muted">עדיין לא הוגדרו בתי ספר.</p>`; return; }
  body.innerHTML = `
    <p class="muted small">נכנסים עם אותו צוות ואותה סיסמה של תיק ההפקה הדיגיטלי.</p>
    <label>בית הספר
      <select id="sSchool"><option value="">בחרו בית ספר</option>
        ${schools.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}
      </select></label>
    <div id="sStep"></div>`;
  $("#sSchool").onchange = e => { $("#sStep").innerHTML = ""; if (e.target.value) teamStep(e.target.value); };
}

async function teamStep(schoolId) {
  const step = $("#sStep");
  step.innerHTML = `<p class="muted">טוען את הצוותים...</p>`;
  let teams = [];
  try { teams = await list(query(collection(db, "teamDirectory"), where("schoolId", "==", schoolId))); }
  catch (e) { toast("לא ניתן לטעון את רשימת הצוותים: " + errMsg(e), "err"); }
  teams = teams.filter(t => t.authEmail).sort((a, b) => String(a.displayName || "").localeCompare(String(b.displayName || ""), "he"));
  step.innerHTML = `
    <div class="tabs small">
      <button class="tab ${teams.length ? "active" : ""}" data-m="login" ${teams.length ? "" : "disabled"}>כניסה לצוות קיים</button>
      <button class="tab ${teams.length ? "" : "active"}" data-m="new">צוות חדש</button>
    </div>
    <div id="sMode"></div>`;
  const modes = {
    login: () => {
      $("#sMode").innerHTML = `
        <label>שמות חברי הצוות
          <select id="sTeam"><option value="">בחרו את הצוות שלכם</option>
            ${teams.map(t => `<option value="${esc(t.id)}">${esc(t.displayName)}</option>`).join("")}
          </select></label>
        <label>סיסמה <input type="password" id="sPass" autocomplete="current-password"></label>
        <button class="btn full" id="sLogin">כניסה</button>
        <p class="muted small">שכחתם את הסיסמה? המורה רואה אותה בדשבורד של תיק ההפקה.</p>`;
      $("#sPass").onkeydown = e => { if (e.key === "Enter") $("#sLogin").click(); };
      $("#sLogin").onclick = async () => {
        const t = teams.find(x => x.id === $("#sTeam").value);
        if (!t) return toast("בחרו צוות", "err");
        try { await signInWithEmailAndPassword(auth, t.authEmail, $("#sPass").value); }
        catch (e) { toast(errMsg(e), "err"); }
      };
    },
    new: () => {
      $("#sMode").innerHTML = `
        <p class="muted small">צוות של 1–3 תלמידים. כתבו שם מלא (שם פרטי ושם משפחה) לכל תלמיד/ה.</p>
        ${[1, 2, 3].map(i => `<label>שם מלא – תלמיד/ה ${i}${i > 1 ? " (לא חובה)" : ""} <input id="m${i}" maxlength="60" placeholder="שם פרטי ושם משפחה"></label>`).join("")}
        <label>בחרו סיסמה (לפחות 6 תווים) <input type="password" id="np1" autocomplete="new-password"></label>
        <label>הקלידו שוב את הסיסמה <input type="password" id="np2" autocomplete="new-password"></label>
        <p class="notice small">הסיסמה גלויה למורה ולמנהל. אל תשתמשו בסיסמה שיש לכם באתרים אחרים.</p>
        <button class="btn full" id="sCreate">יצירת הצוות וכניסה</button>`;
      $("#sCreate").onclick = () => createTeam(schoolId);
    }
  };
  step.querySelectorAll("[data-m]").forEach(b => b.onclick = () => {
    step.querySelectorAll("[data-m]").forEach(x => x.classList.toggle("active", x === b));
    modes[b.dataset.m]();
  });
  modes[teams.length ? "login" : "new"]();
}

async function createTeam(schoolId) {
  const members = ["m1", "m2", "m3"].map(id => cleanName($("#" + id).value)).filter(Boolean);
  const p1 = $("#np1").value, p2 = $("#np2").value;
  if (!members.length) return toast("יש להזין לפחות שם תלמיד אחד", "err");
  if (members.some(m => !isFullName(m))) return toast("יש לכתוב שם מלא – שם פרטי ושם משפחה – לכל תלמיד/ה", "err");
  if (p1.length < 6) return toast("הסיסמה חייבת להכיל לפחות 6 תווים", "err");
  if (p1 !== p2) return toast("הסיסמאות אינן זהות", "err");
  const btn = $("#sCreate"); btn.disabled = true; btn.textContent = "יוצר צוות...";
  const school = (await loadSchools()).find(s => s.id === schoolId);
  const authEmail = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}@${TEAM_EMAIL_DOMAIN}`;
  session.registering = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, authEmail, p1);
    const batch = writeBatch(db);
    const displayName = addTeamDocs(batch, db, cred.user.uid, {
      members, password: p1, authEmail, schoolId, schoolName: school?.name || "",
      teacherUid: "", teacherName: "", createdBy: "self"
    });
    await batch.commit();
    session.registering = false;
    await refreshSession();
    logAction(session.profile, "יצירת צוות (אפליקציית הגשות)", displayName);
    toast("הצוות נוצר בהצלחה!");
  } catch (e) {
    session.registering = false;
    toast(errMsg(e), "err");
    btn.disabled = false; btn.textContent = "יצירת הצוות וכניסה";
    if (auth.currentUser) refreshSession();
  }
}

// ---------------- מורים, בוחנים ומנהל ----------------
function staffPane() {
  paneToken++;
  const body = $("#loginBody");
  body.innerHTML = `
    <label>דוא"ל <input type="email" id="eMail" autocomplete="username"></label>
    <label>סיסמה <input type="password" id="ePass" autocomplete="current-password"></label>
    <button class="btn full" id="eLogin">כניסה</button>
    <div class="row between small">
      <a href="#" id="eForgot">שכחתי סיסמה</a>
    </div>
    <p class="small"><a href="#" id="eTeacher">מורה חדש? הרשמה</a></p>
    <hr><button class="btn ghost full" id="eAdmin">🔐 כניסת מנהל</button>`;
  $("#eAdmin").onclick = adminPane;
  $("#ePass").onkeydown = e => { if (e.key === "Enter") $("#eLogin").click(); };
  $("#eLogin").onclick = async () => {
    try { await signInWithEmailAndPassword(auth, $("#eMail").value.trim(), $("#ePass").value); }
    catch (e) { toast(errMsg(e), "err"); }
  };
  $("#eForgot").onclick = async e => {
    e.preventDefault();
    const email = $("#eMail").value.trim();
    if (!email) return toast("הזינו קודם את כתובת הדוא״ל", "err");
    try { await sendPasswordResetEmail(auth, email); toast("נשלח דוא״ל לאיפוס סיסמה"); }
    catch (err) { toast(errMsg(err), "err"); }
  };
  $("#eTeacher").onclick = e => { e.preventDefault(); teacherPane(); };
}

async function teacherPane() {
  const body = $("#loginBody");
  const token = ++paneToken;
  const schools = await loadSchools().catch(() => []);
  if (token !== paneToken) return;
  body.innerHTML = `
    <h3>👩‍🏫 הרשמת מורה</h3>
    <p class="muted small">אחרי ההרשמה המנהל יאשר את החשבון. אותו חשבון עובד גם בתיק ההפקה הדיגיטלי.</p>
    <p class="notice small">הסיסמה גלויה למנהל המערכת. אל תשתמשו בסיסמה שיש לכם באתרים אחרים.</p>
    <label>שם מלא <input id="tName" maxlength="60"></label>
    <label>בית הספר
      <select id="tSchool"><option value="">בחרו בית ספר</option>
        ${schools.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}
      </select></label>
    <label>דוא"ל (שם המשתמש) <input type="email" id="tMail" autocomplete="username"></label>
    <label>סיסמה (לפחות 6 תווים) <input type="password" id="tPass" autocomplete="new-password"></label>
    <label>הקלידו שוב את הסיסמה <input type="password" id="tPass2" autocomplete="new-password"></label>
    <button class="btn full" id="tSend">הרשמה</button>
    <a href="#" id="tBack" class="small">חזרה לכניסה</a>`;
  $("#tBack").onclick = e => { e.preventDefault(); staffPane(); };
  $("#tSend").onclick = async () => {
    const name = cleanName($("#tName").value), email = $("#tMail").value.trim(), schoolId = $("#tSchool").value, pass = $("#tPass").value;
    if (!isFullName(name)) return toast("כתבו שם מלא – שם פרטי ושם משפחה", "err");
    if (!schoolId) return toast("בחרו בית ספר", "err");
    if (!email) return toast("הזינו כתובת דוא״ל", "err");
    if (pass.length < 6) return toast("הסיסמה חייבת להכיל לפחות 6 תווים", "err");
    if (pass !== $("#tPass2").value) return toast("הסיסמאות אינן זהות", "err");
    const btn = $("#tSend"); btn.disabled = true;
    session.registering = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      const batch = writeBatch(db);
      batch.set(doc(db, "users", cred.user.uid), {
        role: "teacher", status: "pending", name, displayName: name, email,
        schoolIds: [schoolId], createdVia: "submissions", createdAt: serverTimestamp()
      });
      batch.set(doc(db, "staffSecrets", cred.user.uid), { email, password: pass, name, updatedAt: serverTimestamp() });
      await batch.commit();
      session.registering = false;
      await refreshSession();
      logAction(session.profile, "הרשמת מורה", name);
      toast("ההרשמה נשלחה – ממתינה לאישור המנהל");
    } catch (e) {
      session.registering = false;
      btn.disabled = false;
      toast(errMsg(e), "err");
      if (auth.currentUser) refreshSession();
    }
  };
}

function adminPane() {
  const body = $("#loginBody");
  body.innerHTML = `
    <h3>🔐 כניסה לאזור המנהל</h3>
    <label>סיסמת מנהל <input type="password" id="aPass" autocomplete="current-password"></label>
    <button class="btn full" id="aLogin">כניסה</button>
    <p class="muted small">אותה סיסמת מנהל של תיק ההפקה הדיגיטלי.</p>
    <a href="#" id="aBack" class="small">חזרה</a>`;
  $("#aBack").onclick = e => { e.preventDefault(); staffPane(); };
  $("#aPass").onkeydown = e => { if (e.key === "Enter") $("#aLogin").click(); };
  $("#aLogin").onclick = async () => {
    try { await signInWithEmailAndPassword(auth, ADMIN_EMAIL, $("#aPass").value); }
    catch (e) { toast(e.code === "auth/invalid-credential" ? "סיסמת מנהל שגויה" : errMsg(e), "err"); }
  };
}
