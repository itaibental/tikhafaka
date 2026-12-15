// ===== מנהל: תמונת מצב, כל ההגשות והציונים, בוחנים ושיוך לבתי ספר =====
import {
  db, auth, collection, query, where, list, doc, updateDoc, deleteDoc, sendPasswordResetEmail, logAction
} from "../../js/firebase.js?v=20261210g";
import { esc, nl2br, $, toast, errMsg, modal, confirmBox, fmtDate } from "../../js/ui.js?v=20261210g";
import { unitsPill, byUnits, linkCell, sortByName, bindFilters, statusBadge, missingOf } from "../common.js?v=20261210g";
import { editSubmission, returnSubmission, stateOf } from "./teacher.js?v=20261210g";
import { submissionDetails } from "./examiner.js?v=20261210g";

const TABS = [["overview", "תמונת מצב"], ["subs", "כל ההגשות והציונים"], ["examiners", "בוחנים"], ["assign", "שיוך בוחנים לבתי ספר"]];
const STATUS_U = { pending: ["ממתין לאישור", "st-submitted"], approved: ["פעיל", "st-approved"], blocked: ["חסום", "st-returned"] };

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
  ({ overview, subs: subsTab, examiners, assign }[tab] || overview)(body, data, session, again);
}

// ---------------- תמונת מצב ----------------
function overview(body, { schools, subs, staff }) {
  const sub = subs.filter(s => s.status === "submitted");
  const reviewed = sub.filter(s => s._reviews.length);
  const exs = staff.filter(isExaminerUser);
  const pending = staff.filter(u => u.role === "examiner" && u.status === "pending");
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

// ---------------- בוחנים ----------------
function examiners(body, { schools, staff, pw }, session, again) {
  const sName = id => schools.find(s => s.id === id)?.name || "?";
  const rows = staff.filter(isExaminerUser)
    .sort((a, b) => (a.status === "pending" ? -1 : 0) - (b.status === "pending" ? -1 : 0) || String(a.displayName).localeCompare(String(b.displayName), "he"));
  body.innerHTML = `<div class="card">
    <p class="muted small">בוחנים נרשמים במסך הכניסה ("בוחן חדש? הרשמה"). כאן מאשרים אותם, רואים את פרטי הכניסה שלהם ומשייכים אותם לבתי ספר. מורה שקיבל "הרשאת בוחן" בתיק ההפקה מופיע גם הוא.</p>
    <div class="table-wrap"><table class="grid">
      <tr><th>שם</th><th>דוא"ל (שם משתמש)</th><th>סיסמה</th><th>טלפון</th><th>סוג</th><th>מצב</th><th>בתי ספר לבחינה</th><th>נרשם</th><th></th></tr>
      ${rows.map(u => {
        const [sl, sc] = STATUS_U[u.status] || [u.status, ""];
        return `<tr class="${u.status === "pending" ? "row-pending" : ""}">
          <td><b>${esc(u.displayName || u.name)}</b></td><td dir="ltr">${esc(u.email || "")}</td>
          <td>${u.role === "examiner" ? (pw[u.id] ? `<button class="btn ghost sm pw" data-pw="${esc(pw[u.id])}">●●●●●●</button>` : `<span class="muted small">לא שמורה</span>`) : `<span class="muted small">מורה – לא נשמרת</span>`}</td>
          <td dir="ltr" class="small">${esc(u.phone || "")}</td>
          <td class="small">${u.role === "examiner" ? "בוחן" : "מורה + בוחן"}</td>
          <td><span class="status ${sc}">${sl}</span></td>
          <td class="small">${examIds(u).map(sName).map(esc).join(", ") || "—"}</td>
          <td class="small">${esc(fmtDate(u.createdAt))}</td>
          <td class="actions">
            ${u.status !== "approved" ? `<button class="btn sm" data-approve="${esc(u.id)}">אישור ושיוך</button>` : `<button class="btn sm" data-schools="${esc(u.id)}">שיוך בתי ספר</button>`}
            ${u.role === "examiner" && u.status === "approved" ? `<button class="btn ghost sm" data-block="${esc(u.id)}">חסימה</button>` : ""}
            <button class="btn ghost sm" data-reset="${esc(u.email || "")}">שליחת קישור לאיפוס</button></td></tr>`;
      }).join("") || `<tr><td colspan="9" class="muted">אין עדיין בוחנים.</td></tr>`}
    </table></div></div>`;
  const byId = id => staff.find(u => u.id === id);
  body.querySelectorAll("[data-pw]").forEach(b => b.onclick = () => { b.textContent = b.textContent.startsWith("●") ? b.dataset.pw : "●●●●●●"; });
  body.querySelectorAll("[data-approve],[data-schools]").forEach(b => b.onclick = () =>
    schoolsModal(byId(b.dataset.approve || b.dataset.schools), schools, session, again, !!b.dataset.approve));
  body.querySelectorAll("[data-block]").forEach(b => b.onclick = async () => {
    const u = byId(b.dataset.block);
    if (!(await confirmBox(`לחסום את ${u.displayName}?`))) return;
    try { await updateDoc(doc(db, "users", u.id), { status: "blocked" }); logAction(session.profile, "חסימת בוחן", u.displayName); again(); }
    catch (e) { toast(errMsg(e), "err"); }
  });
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
