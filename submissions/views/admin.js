// ===== מנהל: תמונת מצב, כל ההגשות והציונים, בוחנים ושיוך לבתי ספר =====
import {
  db, auth, collection, query, where, list, doc, addDoc, updateDoc, deleteDoc, serverTimestamp, sendPasswordResetEmail, logAction, createTeamAccount
} from "../../js/firebase.js?v=20261215d";
import { esc, nl2br, $, toast, errMsg, modal, confirmBox, fmtDate, randomPassword } from "../../js/ui.js?v=20261215d";
import { isFullName, cleanName } from "../../js/teams.js?v=20261215d";
import { unitsPill, byUnits, linkCell, sortByName, bindFilters, statusBadge, missingOf, SPECIALIZATION_SCHOOLS, normSchool, sameSchool, submissionDetails } from "../common.js?v=20261215d";
import { editSubmission, returnSubmission, stateOf } from "./teacher.js?v=20261215d";

const TABS = [["overview", "תמונת מצב"], ["subs", "כל ההגשות והציונים"], ["teachers", "מורים"], ["examiners", "בוחנים"], ["assign", "שיוך בוחנים לבתי ספר"], ["schools", "בתי ספר"]];

/** בוחן ותיק: schoolIds. מורה עם הרשאת בוחן: examSchoolIds */
const isExaminerUser = u => u.role === "examiner" || (u.role === "teacher" && u.examiner === true);
const examField = u => (u.role === "examiner" ? "schoolIds" : "examSchoolIds");
const examIds = u => u[examField(u)] || [];

async function loadAll() {
  const [schools, subs, staff, secrets] = await Promise.all([
    list(collection(db, "schools")),
    list(collection(db, "submissions")),
    list(query(collection(db, "users"), where("role", "in", ["teacher", "examiner"]))),
    list(collection(db, "staffSecrets")).catch(() => [])
  ]);
  const reviews = await Promise.all(subs.map(s => list(collection(db, "submissions", s.id, "reviews")).catch(() => [])));
  subs.forEach((s, i) => { s._reviews = reviews[i]; });
  schools.sort((a, b) => a.name.localeCompare(b.name, "he"));
  subs.sort(sortByName);
  return { schools, subs, staff, pw: Object.fromEntries(secrets.map(x => [x.id, x.password])) };
}
const avgOf = rs => rs.length ? Math.round(rs.reduce((a, r) => a + (Number(r.score) || 0), 0) / rs.length) : null;

export async function renderAdmin(view, session, parts) {
  const tab = parts[1] || "overview";
  view.innerHTML = `
    <div class="dash-head"><div><h1>ניהול הגשות ושיפוט</h1><p class="muted">תמונה כללית על כל ההגשות, הבוחנים והציונים</p></div></div>
    <div class="tabs">${TABS.map(([k, l]) => `<a class="tab ${k === tab ? "active" : ""}" href="#/admin/${k}">${l}</a>`).join("")}</div>
    <div id="adminBody"><p class="muted">טוען...</p></div>`;
  const body = $("#adminBody");
  const data = await loadAll();
  const again = () => renderAdmin(view, session, parts);
  ({ overview, subs: subsTab, teachers, examiners, assign, schools: schoolsTab }[tab] || overview)(body, data, session, again);
}

// ---------------- תמונת מצב ----------------
function overview(body, { schools, subs, staff }) {
  const sub = subs.filter(s => s.status === "submitted");
  const reviewed = sub.filter(s => s._reviews.length);
  const exs = staff.filter(isExaminerUser);
  const pending = staff.filter(u => isExaminerUser(u) && u.status === "pending");
  const allScores = sub.flatMap(s => s._reviews);
  body.innerHTML = `
    <div class="stats">
      <div class="stat"><b>${schools.length}</b><span>בתי ספר</span></div>
      <div class="stat"><b>${subs.length}</b><span>צוותים בהגשה</span></div>
      <div class="stat"><b>${sub.length}</b><span>הוגשו</span></div>
      <div class="stat"><b>${sub.filter(s => String(s.units) === "5").length} / ${sub.filter(s => String(s.units) === "3").length}</b><span>הוגשו 5 / 3 יח"ל</span></div>
      <div class="stat"><b>${reviewed.length}</b><span>נבדקו</span></div>
      <div class="stat"><b>${avgOf(allScores) ?? "—"}</b><span>ציון ממוצע</span></div>
      <div class="stat"><b>${exs.filter(u => u.status === "approved").length}</b><span>בוחנים פעילים</span></div>
      <div class="stat ${pending.length ? "alert" : ""}"><b>${pending.length}</b><span>בוחנים ממתינים</span></div>
    </div>
    ${missingSchools(schools).length ? `<div class="notice warn">${missingSchools(schools).length} מבתי הספר של ההתמחות עדיין לא ברשימה שהתלמידים בוחרים ממנה. <a href="#/admin/schools">להוספה</a></div>` : ""}
    ${staff.some(u => u.role === "teacher" && u.status === "pending") ? `<div class="notice">יש ${staff.filter(u => u.role === "teacher" && u.status === "pending").length} מורים שממתינים לאישור. <a href="#/admin/teachers">למעבר לאישור</a></div>` : ""}
    ${pending.length ? `<div class="notice">יש ${pending.length} בוחנים שממתינים לאישור. <a href="#/admin/examiners">למעבר לאישור</a></div>` : ""}
    <div class="card"><h2>לפי בית ספר</h2><div class="table-wrap"><table class="grid">
      <tr><th>בית ספר</th><th>צוותים</th><th>הוגשו 5 יח"ל</th><th>הוגשו 3 יח"ל</th><th>טרם הוגשו</th><th>נבדקו</th><th>ציון ממוצע</th><th>בוחנים</th></tr>
      ${schools.map(sc => {
        const l = subs.filter(s => s.schoolId === sc.id), ls = l.filter(s => s.status === "submitted");
        const ex = exs.filter(u => examIds(u).includes(sc.id));
        return `<tr><td><b>${esc(sc.name)}</b></td><td>${l.length}</td>
          <td>${ls.filter(s => String(s.units) === "5").length}</td><td>${ls.filter(s => String(s.units) === "3").length}</td>
          <td>${l.length - ls.length}</td><td>${ls.filter(s => s._reviews.length).length} / ${ls.length}</td>
          <td>${avgOf(ls.flatMap(s => s._reviews)) ?? "—"}</td>
          <td class="small">${ex.length ? ex.map(u => esc(u.displayName || u.name)).join(", ") : `<a href="#/admin/assign" class="error">לא שויך בוחן</a>`}</td></tr>`;
      }).join("")}</table></div>
      <p class="muted small">"צוותים" כולל רק צוותים שפתחו הגשה באפליקציה הזו.</p></div>`;
}

// ---------------- כל ההגשות והציונים ----------------
function subsTab(body, { schools, subs }, session, again) {
  body.innerHTML = `
    <div class="card"><div class="row wrap">
      <input id="aFilter" placeholder="חיפוש לפי תלמיד, פרויקט, נושא או בוחן">
      <select id="aSchool"><option value="">כל בתי הספר</option>${schools.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}</select>
      <select id="aUnits"><option value="">כל הרמות</option><option value="5">5 יח"ל</option><option value="3">3 יח"ל</option><option value="0">לא נקבע</option></select>
      <select id="aState"><option value="">כל המצבים</option><option value="submitted">הוגש</option><option value="draft">טיוטה</option><option value="returned">הוחזר לתיקון</option></select>
    </div></div>
    <div id="aList">${subs.length ? byUnits(subs).map(([u, l]) => `<div class="card" data-group>
      <div class="units-head">${unitsPill(u)} <span class="muted">${l.length}</span></div>
      <div class="table-wrap"><table class="grid">
        <tr><th>תלמידים</th><th>בית ספר</th><th>פרויקט</th><th>קישורים</th><th>מצב</th><th>בוחנים</th><th>ציון</th><th></th></tr>
        ${l.map(s => {
          const avg = avgOf(s._reviews);
          return `<tr data-text="${esc([s.displayName, s.projectName, s.topic, ...s._reviews.map(r => r.examinerName)].join(" ").toLowerCase())}"
              data-school="${esc(s.schoolId)}" data-units="${["3", "5"].includes(String(s.units)) ? s.units : "0"}" data-state="${stateOf(s)}">
            <td><b>${esc(s.displayName)}</b></td><td>${esc(s.schoolName)}</td><td>${esc(s.projectName)}</td><td>${linkCell(s)}</td>
            <td>${statusBadge(s)}</td><td class="small">${s._reviews.map(r => esc(r.examinerName)).join(", ") || "—"}</td>
            <td>${avg !== null ? `<span class="score">${avg}</span>` : "—"}</td>
            <td class="actions"><button class="btn sm" data-open="${esc(s.id)}">פרטים ומשוב</button>
              <button class="btn ghost sm" data-edit="${esc(s.id)}">עריכה</button></td></tr>`;
        }).join("")}</table></div></div>`).join("") : `<div class="card muted">עדיין אין הגשות.</div>`}</div>`;
  bindFilters($("#aList"), { text: $("#aFilter"), school: $("#aSchool"), units: $("#aUnits"), state: $("#aState") });
  const byId = id => subs.find(s => s.id === id);
  body.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => editSubmission(byId(b.dataset.edit), session.profile, again));
  body.querySelectorAll("[data-open]").forEach(b => b.onclick = () => {
    const s = byId(b.dataset.open);
    const miss = missingOf(s);
    const m = modal(s.projectName || s.displayName, `
      <p>${statusBadge(s)} ${s.submittedAt ? `<span class="small muted">הוגש ב-${esc(fmtDate(s.submittedAt))}</span>` : ""}</p>
      ${miss.length ? `<p class="notice warn small">חסר: ${esc(miss.join(", "))}</p>` : ""}
      ${submissionDetails(s)}
      <h3>משובים וציונים</h3>
      ${s._reviews.length ? s._reviews.map(r => `<div class="review-item"><div class="row between"><b>${esc(r.examinerName)}</b>
          <span><span class="score">${esc(r.score)}</span> <span class="small muted">${esc(fmtDate(r.updatedAt))}</span>
          <button class="btn ghost sm" data-delrev="${esc(r.id)}">מחיקה</button></span></div>
          <div>${nl2br(r.feedback)}</div></div>`).join("") : `<p class="muted">עדיין אין משוב.</p>`}
      ${s.status === "submitted" ? `<button class="btn ghost" id="mdRet">החזרה לתיקון</button>` : ""}`, { wide: true });
    m.querySelector("#mdRet")?.addEventListener("click", () => { m.close(); returnSubmission(s, session.profile, again); });
    m.querySelectorAll("[data-delrev]").forEach(x => x.onclick = async () => {
      if (!(await confirmBox("למחוק את המשוב והציון של הבוחן?"))) return;
      try { await deleteDoc(doc(db, "submissions", s.id, "reviews", x.dataset.delrev)); logAction(session.profile, "מחיקת משוב", s.projectName); m.close(); again(); }
      catch (e) { toast(errMsg(e), "err"); }
    });
  });
}

// ---------------- סיסמאות ויצירת משתמשים ----------------
const pwCell = (pw, u) => pw[u.id]
  ? `<button class="btn ghost sm pw" data-pw="${esc(pw[u.id])}">●●●●●●</button>`
  : `<span class="muted small" title="נרשם/ה לפני שנשמרו סיסמאות. אפשר לשלוח קישור לאיפוס">לא שמורה</span>`;
const bindPw = root => root.querySelectorAll("[data-pw]").forEach(b => b.onclick = () => { b.textContent = b.textContent.startsWith("●") ? b.dataset.pw : "●●●●●●"; });

/** המנהל יוצר בוחן או מורה: חשבון חדש (בלי לנתק את המנהל), עותק סיסמה למנהל, אישור ושיוך לבתי ספר */
function addStaffModal(role, schools, session, after) {
  const label = role === "examiner" ? "בוחן" : "מורה";
  const m = modal(`הוספת ${label}`, `
    <label>שם מלא <input id="asName" maxlength="60"></label>
    <label>דוא"ל (שם המשתמש) <input type="email" id="asMail" dir="ltr"></label>
    <label>טלפון (לא חובה) <input id="asPhone" maxlength="20" dir="ltr"></label>
    <label>סיסמה (לפחות 6 תווים) <input id="asPass" value="${esc(randomPassword())}"></label>
    <div class="lbl">${role === "examiner" ? "בתי ספר שבהם יבחן/תבחן (הרשאות)" : "בית הספר של המורה"}</div>
    <div class="checks col">${schools.map(s => `<label class="check"><input type="checkbox" class="asSch" value="${esc(s.id)}"> ${esc(s.name)}</label>`).join("")}</div>
    <button class="btn" id="asSave">יצירת ${label}</button>`);
  m.querySelector("#asSave").onclick = async () => {
    const name = cleanName(m.querySelector("#asName").value), email = m.querySelector("#asMail").value.trim();
    const phone = m.querySelector("#asPhone").value.trim(), password = m.querySelector("#asPass").value.trim();
    const schoolIds = [...m.querySelectorAll(".asSch:checked")].map(i => i.value);
    if (!isFullName(name)) return toast("כתבו שם מלא – שם פרטי ושם משפחה", "err");
    if (!email) return toast("הזינו כתובת דוא״ל", "err");
    if (password.length < 6) return toast("הסיסמה חייבת להכיל לפחות 6 תווים", "err");
    if (!schoolIds.length) return toast("בחרו לפחות בית ספר אחד", "err");
    const btn = m.querySelector("#asSave"); btn.disabled = true;
    try {
      // שלב 1: החשבון החדש יוצר את הפרופיל שלו (ממתין) ואת עותק הסיסמה
      const uid = await createTeamAccount(email, password, (batch, db2, uid) => {
        batch.set(doc(db2, "users", uid), {
          role, status: "pending", name, displayName: name, email, phone,
          schoolIds: role === "examiner" ? [] : schoolIds, createdBy: "admin", createdVia: "submissions", createdAt: serverTimestamp()
        });
        batch.set(doc(db2, "staffSecrets", uid), { email, password, name, updatedAt: serverTimestamp() });
      });
      // שלב 2: המנהל מאשר ומשייך
      await updateDoc(doc(db, "users", uid), { status: "approved", schoolIds });
      logAction(session.profile, `הוספת ${label}`, name);
      toast(`ה${label} נוצר/ה. שם משתמש: ${email} · סיסמה: ${password}`);
      m.close(); after();
      if (role === "teacher") approvalMailModal({ displayName: name, email });
    } catch (e) { toast(errMsg(e), "err"); btn.disabled = false; }
  };
}

// ---------------- מייל אישור למורה ----------------
const APPROVAL_SUBJECT = "אישור הצטרפות – אפליקציית צירוף תיקי ההפקה, הפקות פודקסטים";
const approvalBody = u => `שלום ${u.displayName || u.name || ""},

בקשתך לצרוף לאפליקציית צרוף תיקי ההפקה בהתמחות הפקות פודקסטים התקבלה בהצלחה.
התחבר/י למערכת להמשך העלאת התיקים
שימ/י לב שנרשמת גם בשילובית וגם במערכת הבגרויות של משרד החינוך

כניסה למערכת: ${location.origin}${location.pathname}
שם המשתמש: ${u.email || ""}`;

/** אחרי אישור מורה: פותח מייל מוכן לשליחה מהחשבון של המנהל (Gmail או תוכנת הדואר) */
function approvalMailModal(u) {
  if (!u?.email) return toast("אין למורה כתובת דוא״ל", "err");
  const body = approvalBody(u);
  const enc = encodeURIComponent;
  const gmail = `https://mail.google.com/mail/?view=cm&fs=1&to=${enc(u.email)}&su=${enc(APPROVAL_SUBJECT)}&body=${enc(body)}`;
  const mailto = `mailto:${u.email}?subject=${enc(APPROVAL_SUBJECT)}&body=${enc(body)}`;
  const m = modal(`מייל אישור ל${u.displayName || ""}`, `
    <p class="muted small">המייל יישלח מחשבון הדואר שלך. בודקים את הנוסח ולוחצים "שליחה" בחלון הדואר שנפתח.</p>
    <p><b>אל:</b> <span dir="ltr">${esc(u.email)}</span><br><b>נושא:</b> ${esc(APPROVAL_SUBJECT)}</p>
    <div class="review-item">${nl2br(body)}</div>
    <div class="row wrap end">
      <button class="btn ghost" id="amCopy">העתקת הנוסח</button>
      <a class="btn ghost" href="${esc(mailto)}" id="amMailto">פתיחה בתוכנת הדואר</a>
      <a class="btn" href="${esc(gmail)}" target="_blank" rel="noopener" id="amGmail">פתיחה ב-Gmail</a>
    </div>`);
  m.querySelector("#amCopy").onclick = () => navigator.clipboard.writeText(body).then(() => toast("הנוסח הועתק"), () => toast("ההעתקה נכשלה", "err"));
}

// ---------------- מורים ----------------
function teachers(body, { schools, staff, pw }, session, again) {
  const sName = id => schools.find(s => s.id === id)?.name || "?";
  const all = staff.filter(u => u.role === "teacher").sort((a, b) => String(a.displayName).localeCompare(String(b.displayName), "he"));
  const groups = [
    ["⏳ ממתינים לאישור", all.filter(u => u.status === "pending")],
    ["✅ מורים מאושרים", all.filter(u => u.status === "approved")],
    ["⛔ נדחו או בוטלו", all.filter(u => u.status === "rejected" || u.status === "blocked")]
  ];
  body.innerHTML = groups.map(([title, l], gi) => (gi === 2 && !l.length) ? "" : `<div class="card"><h2>${title} (${l.length})</h2>
    ${gi === 0 ? `<p class="muted small">מורים נרשמים במסך הכניסה ("מורה חדש? הרשמה") ובוחרים את בית הספר שלהם. אפשר גם להוסיף מורה ידנית בכפתור למטה.</p>` : ""}
    ${l.length ? `<div class="table-wrap"><table class="grid"><tr><th>שם</th><th>דוא"ל (שם משתמש)</th><th>סיסמה</th><th>בית ספר</th><th>נרשם</th><th></th></tr>
      ${l.map(u => `<tr class="${gi === 0 ? "row-pending" : ""}"><td><b>${esc(u.displayName || u.name)}</b>${u.examiner ? ` <span class="status st-approved">+ בוחן</span>` : ""}</td>
        <td dir="ltr">${esc(u.email || "")}</td><td>${pwCell(pw, u)}</td><td>${(u.schoolIds || []).map(sName).map(esc).join(", ") || "—"}</td>
        <td class="small">${esc(fmtDate(u.createdAt))}</td>
        <td class="actions">${gi === 1
          ? `<a class="btn sm" href="#/as/${esc(u.id)}">כניסה לדשבורד</a> <button class="btn ghost sm" data-tmail="${esc(u.id)}">✉ מייל אישור</button> <button class="btn ghost sm" data-tblock="${esc(u.id)}">ביטול אישור</button>`
          : `<button class="btn sm" data-tok="${esc(u.id)}">✓ אישור</button>${gi === 0 ? `<button class="btn warn sm" data-trej="${esc(u.id)}">✕ דחייה</button>` : ""}`}
          <button class="btn ghost sm" data-reset="${esc(u.email || "")}">קישור לאיפוס סיסמה</button></td></tr>`).join("")}
    </table></div>` : `<p class="muted">אין.</p>`}</div>`).join("") + `<div class="card"><button class="btn" id="addStaff">+ הוספת מורה ידנית</button></div>`;
  $("#addStaff").onclick = () => addStaffModal("teacher", schools, session, again);
  bindPw(body);
  const byId = id => staff.find(u => u.id === id);
  const setStatus = async (u, status, q, action) => {
    if (q && !(await confirmBox(q))) return;
    if (status === "approved" && !(u.schoolIds || []).length) return toast("למורה לא נבחר בית ספר. אפשר לשייך בתיק ההפקה (משתמשים והרשאות)", "err");
    try {
      await updateDoc(doc(db, "users", u.id), { status }); logAction(session.profile, action, u.displayName); toast("עודכן"); again();
      if (status === "approved") approvalMailModal(u);
    } catch (e) { toast(errMsg(e), "err"); }
  };
  body.querySelectorAll("[data-tmail]").forEach(b => { b.onclick = () => approvalMailModal(byId(b.dataset.tmail)); });
  body.querySelectorAll("[data-tok]").forEach(b => { const u = byId(b.dataset.tok); b.onclick = () => setStatus(u, "approved", null, "אישור מורה"); });
  body.querySelectorAll("[data-trej]").forEach(b => { const u = byId(b.dataset.trej); b.onclick = () => setStatus(u, "rejected", `לדחות את בקשת ההרשמה של ${u.displayName}?`, "דחיית מורה"); });
  body.querySelectorAll("[data-tblock]").forEach(b => { const u = byId(b.dataset.tblock); b.onclick = () => setStatus(u, "blocked", `לבטל את האישור של ${u.displayName}? הגישה שלו/ה תיחסם.`, "ביטול אישור מורה"); });
  body.querySelectorAll("[data-reset]").forEach(b => b.onclick = async () => {
    if (!b.dataset.reset) return toast("אין כתובת דוא״ל", "err");
    try { await sendPasswordResetEmail(auth, b.dataset.reset); toast("נשלח קישור לאיפוס סיסמה ל-" + b.dataset.reset); }
    catch (e) { toast(errMsg(e), "err"); }
  });
}

// ---------------- בוחנים ----------------
function examiners(body, { schools, staff, pw }, session, again) {
  const sName = id => schools.find(s => s.id === id)?.name || "?";
  const all = staff.filter(isExaminerUser).sort((a, b) => String(a.displayName).localeCompare(String(b.displayName), "he"));
  const pending = all.filter(u => u.status === "pending");
  const approved = all.filter(u => u.status === "approved");
  const other = all.filter(u => u.status === "rejected" || u.status === "blocked");
  const head = `<tr><th>שם</th><th>דוא"ל (שם משתמש)</th><th>סיסמה</th><th>טלפון</th><th>סוג</th>`;
  const base = u => `<td><b>${esc(u.displayName || u.name)}</b></td><td dir="ltr">${esc(u.email || "")}</td><td>${pwCell(pw, u)}</td>
    <td dir="ltr" class="small">${esc(u.phone || "")}</td><td class="small">${u.role === "examiner" ? "בוחן" : "מורה + בוחן"}</td>`;
  const resetBtn = u => `<button class="btn ghost sm" data-reset="${esc(u.email || "")}">קישור לאיפוס סיסמה</button>`;
  body.innerHTML = `
    <div class="card"><div class="row between"><div><h2>➕ הוספת בוחן</h2>
      <p class="muted small">המנהל רושם את הבוחנים: שם, דוא"ל (שם המשתמש), סיסמה ובתי הספר שבהם יבחנו. מסרו לבוחן את הדוא"ל והסיסמה.</p></div>
      <button class="btn" id="addExaminer">+ הוספת בוחן</button></div></div>
    ${pending.length ? `<div class="card"><h2>⏳ ממתינים לאישור (${pending.length})</h2>
      <p class="muted small">בוחנים שנרשמו בעבר בעצמם. מאשרים ומשייכים לבתי ספר, או דוחים את הבקשה.</p>
      <div class="table-wrap"><table class="grid">${head}<th>נרשם</th><th></th></tr>
        ${pending.map(u => `<tr class="row-pending">${base(u)}<td class="small">${esc(fmtDate(u.createdAt))}</td>
          <td class="actions"><button class="btn sm" data-approve="${esc(u.id)}">✓ אישור ושיוך</button>
            <button class="btn warn sm" data-reject="${esc(u.id)}">✕ דחייה</button></td></tr>`).join("")}
      </table></div></div>` : ""}
    <div class="card"><h2>✅ בוחנים מאושרים ושיוכם לבתי ספר (${approved.length})</h2>
      ${approved.length ? `<div class="table-wrap"><table class="grid">${head}<th>בתי ספר לבחינה</th><th></th></tr>
        ${approved.map(u => `<tr>${base(u)}
          <td>${examIds(u).length ? examIds(u).map(id => `<span class="badge role-examiner">${esc(sName(id))}</span>`).join(" ") : `<span class="error small">לא שויך לבית ספר</span>`}</td>
          <td class="actions"><a class="btn sm" href="#/as/${esc(u.id)}">כניסה לדשבורד</a> <button class="btn ghost sm" data-schools="${esc(u.id)}">שינוי שיוך</button>
            ${u.role === "examiner" ? `<button class="btn ghost sm" data-block="${esc(u.id)}">ביטול אישור</button>` : ""}${resetBtn(u)}</td></tr>`).join("")}
      </table></div>` : `<p class="muted">אין עדיין בוחנים מאושרים.</p>`}
      <p class="muted small">מורה שקיבל "הרשאת בוחן" בתיק ההפקה מופיע כאן כ"מורה + בוחן".</p></div>
    ${other.length ? `<div class="card"><h2>⛔ נדחו או בוטלו (${other.length})</h2><div class="table-wrap"><table class="grid">${head}<th>מצב</th><th></th></tr>
      ${other.map(u => `<tr>${base(u)}<td><span class="status st-returned">${u.status === "rejected" ? "נדחה" : "חסום"}</span></td>
        <td class="actions"><button class="btn sm" data-approve="${esc(u.id)}">אישור ושיוך</button></td></tr>`).join("")}
    </table></div></div>` : ""}`;
  const byId = id => staff.find(u => u.id === id);
  bindPw(body);
  $("#addExaminer").onclick = () => addStaffModal("examiner", schools, session, again);
  body.querySelectorAll("[data-approve],[data-schools]").forEach(b => b.onclick = () =>
    schoolsModal(byId(b.dataset.approve || b.dataset.schools), schools, session, again, !!b.dataset.approve));
  const setStatus = async (u, status, q, action) => {
    if (!(await confirmBox(q))) return;
    try { await updateDoc(doc(db, "users", u.id), { status }); logAction(session.profile, action, u.displayName); toast("עודכן"); again(); }
    catch (e) { toast(errMsg(e), "err"); }
  };
  body.querySelectorAll("[data-reject]").forEach(b => { const u = byId(b.dataset.reject); b.onclick = () => setStatus(u, "rejected", `לדחות את בקשת ההרשמה של ${u.displayName}?`, "דחיית בוחן"); });
  body.querySelectorAll("[data-block]").forEach(b => { const u = byId(b.dataset.block); b.onclick = () => setStatus(u, "blocked", `לבטל את האישור של ${u.displayName}? הגישה שלו/ה תיחסם.`, "ביטול אישור בוחן"); });
  body.querySelectorAll("[data-reset]").forEach(b => b.onclick = async () => {
    if (!b.dataset.reset) return toast("אין כתובת דוא״ל", "err");
    try { await sendPasswordResetEmail(auth, b.dataset.reset); toast("נשלח קישור לאיפוס סיסמה ל-" + b.dataset.reset); }
    catch (e) { toast(errMsg(e), "err"); }
  });
}

function schoolsModal(u, schools, session, after, approving) {
  const ids = examIds(u);
  const m = modal(`${approving ? "אישור ו" : ""}שיוך בתי ספר – ${u.displayName}`, `
    <p class="muted small">הבוחן יראה בדשבורד את כל הפרויקטים שהוגשו בבתי הספר המסומנים.</p>
    <div class="checks col">${schools.map(s => `<label class="check"><input type="checkbox" value="${esc(s.id)}" ${ids.includes(s.id) ? "checked" : ""}> ${esc(s.name)}</label>`).join("")}</div>
    <button class="btn" id="smSave">${approving ? "אישור הבוחן" : "שמירה"}</button>`);
  m.querySelector("#smSave").onclick = async () => {
    const sel = [...m.querySelectorAll("input:checked")].map(i => i.value);
    if (!sel.length) return toast("בחרו לפחות בית ספר אחד", "err");
    const data = { [examField(u)]: sel };
    if (approving) data.status = "approved";
    try {
      await updateDoc(doc(db, "users", u.id), data);
      logAction(session.profile, approving ? "אישור בוחן" : "שיוך בוחן לבתי ספר", u.displayName);
      toast("עודכן"); m.close(); after();
    } catch (e) { toast(errMsg(e), "err"); }
  };
}

// ---------------- שיוך בוחנים לבתי ספר (לפי בית ספר) ----------------
function assign(body, { schools, staff, subs }, session, again) {
  const exs = staff.filter(u => isExaminerUser(u) && u.status === "approved").sort((a, b) => String(a.displayName).localeCompare(String(b.displayName), "he"));
  body.innerHTML = `<div class="card">
    <p class="muted small">לכל בית ספר בוחרים את הבוחנים שלו. בוחנים חדשים צריך קודם לאשר בלשונית "בוחנים".</p>
    <div class="table-wrap"><table class="grid">
      <tr><th>בית ספר</th><th>הוגשו</th><th>בוחנים משויכים</th><th>הוספת בוחן</th></tr>
      ${schools.map(sc => {
        const mine = exs.filter(u => examIds(u).includes(sc.id)), others = exs.filter(u => !examIds(u).includes(sc.id));
        return `<tr><td><b>${esc(sc.name)}</b></td><td>${subs.filter(s => s.schoolId === sc.id && s.status === "submitted").length}</td>
          <td>${mine.map(u => `<span class="badge role-examiner">${esc(u.displayName)} <button class="icon-btn" title="הסרה" data-rm="${esc(u.id)}" data-sc="${esc(sc.id)}">✕</button></span>`).join(" ") || `<span class="error small">אין</span>`}</td>
          <td>${others.length ? `<select class="inline-select" data-add="${esc(sc.id)}"><option value="">+ בחירת בוחן</option>
            ${others.map(u => `<option value="${esc(u.id)}">${esc(u.displayName)}</option>`).join("")}</select>` : ""}</td></tr>`;
      }).join("")}</table></div></div>`;
  const setIds = async (u, ids, action, sc) => {
    try { await updateDoc(doc(db, "users", u.id), { [examField(u)]: ids }); logAction(session.profile, action, `${u.displayName} – ${sc}`); again(); }
    catch (e) { toast(errMsg(e), "err"); }
  };
  const scName = id => schools.find(s => s.id === id)?.name || "";
  body.querySelectorAll("[data-add]").forEach(sel => sel.onchange = () => {
    const u = exs.find(x => x.id === sel.value);
    if (u) setIds(u, [...new Set([...examIds(u), sel.dataset.add])], "שיוך בוחן לבית ספר", scName(sel.dataset.add));
  });
  body.querySelectorAll("[data-rm]").forEach(b => b.onclick = async () => {
    const u = exs.find(x => x.id === b.dataset.rm);
    if (!(await confirmBox(`להסיר את ${u.displayName} מ${scName(b.dataset.sc)}?`))) return;
    setIds(u, examIds(u).filter(id => id !== b.dataset.sc), "הסרת בוחן מבית ספר", scName(b.dataset.sc));
  });
}

// ---------------- בתי ספר (משותפים לשתי האפליקציות) ----------------
const missingSchools = schools => SPECIALIZATION_SCHOOLS.filter(n => !schools.some(s => sameSchool(s.name, n)));

async function schoolsTab(body, { schools }, session, again) {
  const projects = await list(collection(db, "projects")).catch(() => []);
  const miss = missingSchools(schools);
  body.innerHTML = `
    ${miss.length ? `<div class="card"><h2>בתי הספר של ההתמחות</h2>
      <p>${miss.length} מתוך ${SPECIALIZATION_SCHOOLS.length} בתי הספר עדיין לא ברשימה: <span class="small">${miss.map(esc).join(" · ")}</span></p>
      <button class="btn" id="scSpec">+ הוספת ${miss.length} בתי הספר החסרים</button></div>` : `<div class="notice ok">כל ${SPECIALIZATION_SCHOOLS.length} בתי הספר של ההתמחות נמצאים ברשימה.</div>`}
    <div class="card"><h2>הרשימה שהתלמידים בוחרים ממנה (${schools.length})</h2>
      <p class="muted small">זו אותה רשימה בשתי האפליקציות (תיק ההפקה והגשות). אפשר למחוק רק בית ספר שאין בו צוותים.</p>
      <div class="row wrap"><input id="scName" placeholder="שם בית ספר נוסף" maxlength="80"><button class="btn ghost" id="scAdd">+ הוספה</button></div>
      <ul class="plain list">${schools.map(s => {
        const n = projects.filter(p => p.schoolId === s.id).length;
        return `<li class="row between"><span><b>${esc(s.name)}</b> <span class="muted small">${n} צוותים${SPECIALIZATION_SCHOOLS.some(n => sameSchool(s.name, n)) ? "" : " · לא ברשימת ההתמחות"}</span></span>
          ${n ? "" : `<button class="btn ghost sm" data-del="${esc(s.id)}" data-name="${esc(s.name)}">מחיקה</button>`}</li>`;
      }).join("")}</ul></div>`;
  const add = async names => {
    try {
      for (const name of names) await addDoc(collection(db, "schools"), { name, createdAt: serverTimestamp() });
      logAction(session.profile, "הוספת בתי ספר", names.join(", "));
      toast(`נוספו ${names.length} בתי ספר`); again();
    } catch (e) { toast(errMsg(e), "err"); }
  };
  $("#scSpec")?.addEventListener("click", e => { e.target.disabled = true; add(miss); });
  $("#scAdd").onclick = () => {
    const name = normSchool($("#scName").value);
    if (!name) return;
    if (schools.some(s => sameSchool(s.name, name))) return toast("בית הספר כבר ברשימה", "err");
    add([name]);
  };
  body.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    if (!(await confirmBox(`למחוק את ${b.dataset.name} מהרשימה?`))) return;
    try { await deleteDoc(doc(db, "schools", b.dataset.del)); logAction(session.profile, "מחיקת בית ספר", b.dataset.name); again(); }
    catch (e) { toast(errMsg(e), "err"); }
  });
}
