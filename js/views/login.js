import {
  auth, db, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail,
  doc, collection, query, where, orderBy, writeBatch, setDoc, serverTimestamp, list, getOne, logAction
} from "../firebase.js?v=20261210b";
import { TEAM_EMAIL_DOMAIN, APP_NAME, ADMIN_EMAIL } from "../config.js?v=20261210b";
import { esc, $, toast, errMsg } from "../ui.js?v=20261210b";
import { session, refreshSession } from "../app.js?v=20261210b";

let schoolsCache = null;
async function loadSchools() {
  if (!schoolsCache) schoolsCache = (await list(collection(db, "schools"))).sort((a, b) => a.name.localeCompare(b.name, "he"));
  return schoolsCache;
}

export async function renderLogin(view) {
  view.innerHTML = `
    <section class="hero">
      <h1>🎙️ ${esc(APP_NAME)}</h1>
      <p>תיק ההפקה הדיגיטלי – מהרעיון ועד ההפצה. פרוייקטון י"א ופרוייקט גמר י"ב בפודקאסט.</p>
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
  try { schools = await loadSchools(); } catch (e) { body.innerHTML = `<p class="error">${esc(errMsg(e))}</p>`; return; }
  if (!schools.length) { body.innerHTML = `<p class="muted">עדיין לא הוגדרו בתי ספר. המנהל צריך להוסיף בתי ספר.</p>`; return; }

  body.innerHTML = `
    <label>בית הספר
      <select id="sSchool"><option value="">בחרו בית ספר</option>
        ${schools.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}
      </select></label>
    <label>הכיתה / הקבוצה של המורה
      <select id="sClass" disabled><option value="">בחרו קודם בית ספר</option></select></label>
    <div id="sStep"></div>`;

  $("#sSchool").onchange = async e => {
    const sid = e.target.value;
    const sel = $("#sClass");
    $("#sStep").innerHTML = "";
    if (!sid) { sel.disabled = true; return; }
    const classes = await list(query(collection(db, "classes"), where("schoolId", "==", sid)));
    classes.sort((a, b) => a.name.localeCompare(b.name, "he"));
    sel.innerHTML = `<option value="">בחרו כיתה</option>` +
      classes.map(c => `<option value="${esc(c.id)}">${esc(c.name)} – ${esc(c.teacherName || "")}</option>`).join("");
    sel.disabled = false;
    if (!classes.length) sel.innerHTML = `<option value="">אין עדיין כיתות בבית הספר – פנו למורה</option>`;
  };
  $("#sClass").onchange = e => { if (e.target.value) teamStep($("#sSchool").value, e.target.value); };
}

async function teamStep(schoolId, classId) {
  const step = $("#sStep");
  const teams = await list(query(collection(db, "teamDirectory"), where("classId", "==", classId)));
  teams.sort((a, b) => a.displayName.localeCompare(b.displayName, "he"));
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
        <p class="muted small">שכחתם את הסיסמה? המורה רואה אותה בדשבורד.</p>`;
      $("#sLogin").onclick = async () => {
        const t = teams.find(x => x.id === $("#sTeam").value);
        if (!t) return toast("בחרו צוות", "err");
        try { await signInWithEmailAndPassword(auth, t.authEmail, $("#sPass").value); }
        catch (e) { toast(errMsg(e), "err"); }
      };
    },
    new: () => {
      $("#sMode").innerHTML = `
        <p class="muted small">צוות של 1–3 תלמידים. כתבו את השם המלא (שם פרטי ושם משפחה) של כל תלמיד/ה.</p>
        <label>שם מלא – תלמיד/ה 1 <input id="m1" maxlength="60" required placeholder="שם פרטי ושם משפחה"></label>
        <label>שם מלא – תלמיד/ה 2 (לא חובה) <input id="m2" maxlength="60" placeholder="שם פרטי ושם משפחה"></label>
        <label>שם מלא – תלמיד/ה 3 (לא חובה) <input id="m3" maxlength="60" placeholder="שם פרטי ושם משפחה"></label>
        <label>בחרו סיסמה (לפחות 6 תווים) <input type="password" id="np1" autocomplete="new-password"></label>
        <label>הקלידו שוב את הסיסמה <input type="password" id="np2" autocomplete="new-password"></label>
        <p class="notice small">הסיסמה גלויה למורה ולמנהל. אל תשתמשו בסיסמה שיש לכם באתרים אחרים.</p>
        <button class="btn full" id="sCreate">יצירת הצוות וכניסה</button>`;
      $("#sCreate").onclick = () => createTeam(schoolId, classId);
    }
  };
  step.querySelectorAll("[data-m]").forEach(b => b.onclick = () => {
    step.querySelectorAll("[data-m]").forEach(x => x.classList.toggle("active", x === b));
    modes[b.dataset.m]();
  });
  modes[teams.length ? "login" : "new"]();
}

export const isFullName = s => s.trim().split(/\s+/).filter(w => w.length > 1).length >= 2;

async function createTeam(schoolId, classId) {
  const members = ["m1", "m2", "m3"].map(id => $("#" + id).value.trim().replace(/\s+/g, " ")).filter(Boolean);
  const p1 = $("#np1").value, p2 = $("#np2").value;
  if (!members.length) return toast("יש להזין לפחות שם תלמיד אחד", "err");
  if (members.some(m => !isFullName(m))) return toast("יש לכתוב שם מלא – שם פרטי ושם משפחה – לכל תלמיד/ה", "err");
  if (p1.length < 6) return toast("הסיסמה חייבת להכיל לפחות 6 תווים", "err");
  if (p1 !== p2) return toast("הסיסמאות אינן זהות", "err");

  const btn = $("#sCreate"); btn.disabled = true; btn.textContent = "יוצר צוות...";
  const cls = await getOne("classes", classId);
  const school = (await loadSchools()).find(s => s.id === schoolId);
  const displayName = members.join(", ");
  const authEmail = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}@${TEAM_EMAIL_DOMAIN}`;

  session.registering = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, authEmail, p1);
    const uid = cred.user.uid;
    const base = { schoolId, classId, teacherUid: cls.teacherUid };
    const batch = writeBatch(db);
    batch.set(doc(db, "users", uid), {
      role: "team", status: "approved", displayName, members, authEmail, ...base,
      schoolName: school?.name || "", className: cls.name, createdAt: serverTimestamp()
    });
    batch.set(doc(db, "teamDirectory", uid), { displayName, members, authEmail, schoolId, classId });
    batch.set(doc(db, "secrets", uid), { password: p1, ...base });
    batch.set(doc(db, "projects", uid), {
      teamUid: uid, displayName, members, ...base,
      schoolName: school?.name || "", className: cls.name, teacherName: cls.teacherName || "",
      stages: {}, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    await batch.commit();
    session.registering = false;
    await refreshSession();
    logAction(session.profile, "יצירת צוות", displayName);
    toast("הצוות נוצר בהצלחה!");
  } catch (e) {
    session.registering = false;
    console.error(e);
    toast(errMsg(e), "err");
    btn.disabled = false; btn.textContent = "יצירת הצוות וכניסה";
    if (auth.currentUser) refreshSession();
  }
}

// ---------------- צוות חינוכי ----------------
function staffPane() {
  const body = $("#loginBody");
  body.innerHTML = `
    <label>דוא"ל <input type="email" id="eMail" autocomplete="username"></label>
    <label>סיסמה <input type="password" id="ePass" autocomplete="current-password"></label>
    <button class="btn full" id="eLogin">כניסה</button>
    <div class="row between small">
      <a href="#" id="eForgot">שכחתי סיסמה</a>
      <a href="#" id="eRequest">מורה או בוחן חדש? בקשת פתיחת חשבון</a>
    </div>
    <hr><button class="btn ghost full" id="eAdmin">🔐 כניסת מנהל</button>`;
  $("#eAdmin").onclick = adminPane;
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
  $("#eRequest").onclick = e => { e.preventDefault(); requestPane(); };
}

function adminPane() {
  const body = $("#loginBody");
  body.innerHTML = `
    <h3>🔐 כניסה לאזור המנהל</h3>
    <label>סיסמת מנהל <input type="password" id="aPass" autocomplete="current-password"></label>
    <button class="btn full" id="aLogin">כניסה</button>
    <details class="small"><summary>הפעלה ראשונה – הגדרת חשבון המנהל</summary>
      <p class="muted">פעם אחת בלבד, מיד אחרי ההתקנה: הקלידו את הסיסמה שתשמש לכניסת המנהל ולחצו "הגדרה". אחרי שהחשבון נוצר, כפתור זה לא יפעל שוב.</p>
      <button class="btn ghost" id="aSetup">הגדרת חשבון המנהל עם הסיסמה שהוקלדה</button>
    </details>
    <a href="#" id="aBack" class="small">חזרה</a>`;
  $("#aBack").onclick = e => { e.preventDefault(); staffPane(); };
  $("#aPass").onkeydown = e => { if (e.key === "Enter") $("#aLogin").click(); };
  $("#aLogin").onclick = async () => {
    try { await signInWithEmailAndPassword(auth, ADMIN_EMAIL, $("#aPass").value); }
    catch (e) { toast(e.code === "auth/invalid-credential" ? "סיסמת מנהל שגויה (או שחשבון המנהל עדיין לא הוגדר)" : errMsg(e), "err"); }
  };
  $("#aSetup").onclick = async () => {
    const pass = $("#aPass").value;
    if (pass.length < 6) return toast("הסיסמה חייבת להכיל לפחות 6 תווים", "err");
    session.registering = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, ADMIN_EMAIL, pass);
      await setDoc(doc(db, "users", cred.user.uid), {
        role: "admin", status: "approved", name: "מנהל", displayName: "מנהל המערכת", email: ADMIN_EMAIL, schoolIds: [], createdAt: serverTimestamp()
      });
      session.registering = false;
      await refreshSession();
      logAction(session.profile, "הגדרת חשבון מנהל");
      toast("חשבון המנהל הוגדר");
    } catch (e) {
      session.registering = false;
      toast(e.code === "auth/email-already-in-use" ? "חשבון המנהל כבר הוגדר – היכנסו עם הסיסמה" : errMsg(e), "err");
      if (auth.currentUser) refreshSession();
    }
  };
}

async function requestPane() {
  const body = $("#loginBody");
  const schools = await loadSchools();
  body.innerHTML = `
    <h3>בקשה לפתיחת סביבת עבודה</h3>
    <p class="muted small">המנהל יאשר את הבקשה ויפתח לך גישה.</p>
    <label>שם מלא <input id="rName" maxlength="60"></label>
    <label>דוא"ל <input type="email" id="rMail"></label>
    <label>תפקיד
      <select id="rRole"><option value="teacher">מורה</option><option value="examiner">בוחן</option></select></label>
    <label id="rSchoolWrap">בית ספר
      <select id="rSchool"><option value="">בחרו בית ספר</option>
        ${schools.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}
      </select></label>
    <label>סיסמה (לפחות 6 תווים) <input type="password" id="rPass" autocomplete="new-password"></label>
    <button class="btn full" id="rSend">שליחת בקשה</button>
    <a href="#" id="rBack" class="small">חזרה לכניסה</a>`;
  $("#rRole").onchange = e => { $("#rSchoolWrap").style.display = e.target.value === "teacher" ? "" : "none"; };
  $("#rBack").onclick = e => { e.preventDefault(); staffPane(); };
  $("#rSend").onclick = async () => {
    const name = $("#rName").value.trim(), email = $("#rMail").value.trim(), role = $("#rRole").value;
    const schoolId = $("#rSchool").value, pass = $("#rPass").value;
    if (!name || !email) return toast("מלאו שם ודוא״ל", "err");
    if (role === "teacher" && !schoolId) return toast("בחרו בית ספר", "err");
    session.registering = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      await setDoc(doc(db, "users", cred.user.uid), {
        role, status: "pending", name, displayName: name, email,
        schoolIds: role === "teacher" ? [schoolId] : [], createdAt: serverTimestamp()
      });
      session.registering = false;
      await refreshSession();
      logAction(session.profile, "בקשת פתיחת חשבון", role);
    } catch (e) {
      session.registering = false;
      toast(errMsg(e), "err");
      if (auth.currentUser) refreshSession();
    }
  };
}
