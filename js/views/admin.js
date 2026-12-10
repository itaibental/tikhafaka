import {
  db, auth, collection, query, where, orderBy, limit, list, getOne, addDoc, updateDoc, deleteDoc, setDoc, doc,
  serverTimestamp, sendPasswordResetEmail, resetTeamPassword, logAction
} from "../firebase.js?v=20261210c";
import { esc, $, $$, toast, errMsg, confirmBox, fmtDate, modal, randomPassword } from "../ui.js?v=20261210c";
import { progressOf, pendingApprovals, dataOf, isUnits5 } from "../portfolio.js?v=20261210c";

const TABS = [
  ["overview", "סקירה"], ["users", "משתמשים והרשאות"], ["schools", "בתי ספר"],
  ["projects", "כל הפרויקטים"], ["logs", "יומן פעילות"]
];
const ROLE = { teacher: "מורה", examiner: "בוחן", admin: "מנהל" };
const STATUS = { pending: "ממתין", approved: "פעיל", blocked: "חסום" };

export async function renderAdmin(view, session, parts) {
  const tab = parts[1] || "overview";
  view.innerHTML = `
    <div class="dash-head"><div><h1>ניהול המערכת</h1><p class="muted">שקיפות מלאה על כל בתי הספר, המשתמשים והתוכן</p></div></div>
    <div class="tabs">${TABS.map(([k, l]) => `<a class="tab ${k === tab ? "active" : ""}" href="#/admin/${k}">${l}</a>`).join("")}</div>
    <div id="adminBody"><p class="muted">טוען...</p></div>`;
  const body = $("#adminBody");
  const fn = { overview, users, schools, projects, logs }[tab] || overview;
  await fn(body, session);
}

// ---------------- סקירה ----------------
async function overview(body) {
  const [schools, staff, projects] = await Promise.all([
    list(collection(db, "schools")),
    list(query(collection(db, "users"), where("role", "in", ["teacher", "examiner", "admin"]))),
    list(collection(db, "projects"))
  ]);
  const pendingUsers = staff.filter(u => u.status === "pending");
  body.innerHTML = `
    <div class="stats">
      <div class="stat"><b>${schools.length}</b><span>בתי ספר</span></div>
      <div class="stat"><b>${staff.filter(u => u.role === "teacher" && u.status === "approved").length}</b><span>מורים פעילים</span></div>
      <div class="stat"><b>${staff.filter(u => (u.role === "examiner" || (u.role === "teacher" && u.examiner)) && u.status === "approved").length}</b><span>בוחנים</span></div>
      <div class="stat"><b>${projects.length}</b><span>צוותים</span></div>
      <div class="stat"><b>${projects.reduce((a, p) => a + (p.members || []).length, 0)}</b><span>תלמידים</span></div>
      <div class="stat ${pendingUsers.length ? "alert" : ""}"><b>${pendingUsers.length}</b><span>בקשות ממתינות</span></div>
    </div>
    ${pendingUsers.length ? `<div class="notice">יש ${pendingUsers.length} בקשות לפתיחת חשבון. <a href="#/admin/users">למעבר לאישור</a></div>` : ""}
    <div class="card"><h2>לפי בית ספר</h2><div class="table-wrap"><table class="grid">
      <tr><th>בית ספר</th><th>מורים</th><th>צוותים</th><th>תלמידים</th><th>התקדמות ממוצעת</th><th>ממתינים לאישור מורה</th></tr>
      ${schools.map(s => {
        const ps = projects.filter(p => p.schoolId === s.id);
        const t = staff.filter(u => u.role === "teacher" && (u.schoolIds || []).includes(s.id));
        return `<tr><td><a href="#/admin/projects?school=${esc(s.id)}">${esc(s.name)}</a></td><td>${t.length}</td><td>${ps.length}</td>
          <td>${ps.reduce((a, p) => a + (p.members || []).length, 0)}</td>
          <td>${ps.length ? Math.round(ps.reduce((a, p) => a + progressOf(p).pct, 0) / ps.length) : 0}%</td>
          <td>${ps.reduce((a, p) => a + pendingApprovals(p).length, 0)}</td></tr>`;
      }).join("")}</table></div></div>`;
}

// ---------------- משתמשים ----------------
async function users(body, session) {
  const [staff, schools] = await Promise.all([
    list(query(collection(db, "users"), where("role", "in", ["teacher", "examiner", "admin"]))),
    list(collection(db, "schools"))
  ]);
  const sName = id => schools.find(s => s.id === id)?.name || "?";
  staff.sort((a, b) => (a.status === "pending" ? -1 : 0) - (b.status === "pending" ? -1 : 0) || (a.displayName || "").localeCompare(b.displayName || "", "he"));

  body.innerHTML = `<div class="card">
    <p class="muted small">מורים שולחים בקשה ממסך הכניסה (ויכולים לרשום מורה שותף). כאן מאשרים, משייכים לבתי ספר, מעניקים הרשאת בוחן ומאפסים סיסמה (נשלח קישור איפוס לדוא"ל).</p>
    <div class="table-wrap"><table class="grid">
    <tr><th>שם</th><th>דוא"ל</th><th>תפקיד</th><th>סטטוס</th><th>בתי ספר</th><th>נרשם</th><th>פעולות</th></tr>
    ${staff.map(u => `<tr class="${u.status === "pending" ? "row-pending" : ""}">
      <td><b>${esc(u.displayName || u.name)}</b></td><td dir="ltr">${esc(u.email || "")}</td>
      <td>${esc(ROLE[u.role] || u.role)}${u.role === "teacher" && u.examiner ? ` <span class="status st-approved">+ בוחן</span>` : ""}
        ${u.leadTeacherUid ? `<div class="small muted">שותף/ה של ${esc(u.leadTeacherName || "")}</div>` : u.requestedLeadUid ? `<div class="small muted">מבקש/ת להיות שותף/ה של ${esc(u.requestedLeadName || "")}</div>` : ""}</td>
      <td><span class="status ${u.status === "approved" ? "st-approved" : u.status === "pending" ? "st-submitted" : "st-returned"}">${STATUS[u.status] || u.status}</span></td>
      <td class="small">${(u.schoolIds || []).map(sName).map(esc).join(", ") || "—"}</td>
      <td class="small">${fmtDate(u.createdAt)}</td>
      <td class="actions">
        ${u.id === session.profile.id ? `<span class="muted small">זה את/ה</span>` : `
        ${u.status !== "approved" ? `<button class="btn sm" data-approve="${esc(u.id)}">אישור</button>` : `<button class="btn ghost sm" data-block="${esc(u.id)}">חסימה</button>`}
        <button class="btn ghost sm" data-edit="${esc(u.id)}">הרשאות</button>
        <button class="btn ghost sm" data-reset="${esc(u.email || "")}">איפוס סיסמה</button>`}
      </td></tr>`).join("")}
    </table></div></div>`;

  const byId = id => staff.find(u => u.id === id);
  $$("[data-approve]", body).forEach(b => b.onclick = async () => {
    const u = byId(b.dataset.approve);
    if (!(u.schoolIds || []).length && u.role !== "admin") return editUser(u, schools, staff, session, () => users(body, session), true);
    const data = { status: "approved" };
    if (u.requestedLeadUid && !u.leadTeacherUid) { data.leadTeacherUid = u.requestedLeadUid; data.leadTeacherName = u.requestedLeadName || ""; }
    await setUser(u.id, data, session, `אישור ${ROLE[u.role]}`, u.displayName);
    await syncTeacherDirectory({ ...u, ...data });
    users(body, session);
  });
  $$("[data-block]", body).forEach(b => b.onclick = async () => {
    const u = byId(b.dataset.block);
    if (!(await confirmBox(`לחסום את ${u.displayName}? הגישה שלו/ה תיחסם עד לאישור מחדש.`))) return;
    await setUser(u.id, { status: "blocked" }, session, "חסימת משתמש", u.displayName);
    await syncTeacherDirectory({ ...u, status: "blocked" });
    users(body, session);
  });
  $$("[data-edit]", body).forEach(b => b.onclick = () => editUser(byId(b.dataset.edit), schools, staff, session, () => users(body, session)));
  $$("[data-reset]", body).forEach(b => b.onclick = async () => {
    if (!b.dataset.reset) return toast("אין כתובת דוא״ל", "err");
    try { await sendPasswordResetEmail(auth, b.dataset.reset); toast("נשלח קישור לאיפוס סיסמה ל-" + b.dataset.reset); logAction(session.profile, "שליחת איפוס סיסמה", b.dataset.reset); }
    catch (e) { toast(errMsg(e), "err"); }
  });
}

async function setUser(uid, data, session, action, target) {
  try { await updateDoc(doc(db, "users", uid), data); logAction(session.profile, action, target); toast("עודכן"); }
  catch (e) { toast(errMsg(e), "err"); }
}

/** רשימת המורים שהתלמידים בוחרים בכניסה: רק מורה ראשי מאושר */
async function syncTeacherDirectory(u) {
  try {
    const listed = u.role === "teacher" && u.status === "approved" && !u.leadTeacherUid && (u.schoolIds || []).length;
    if (listed) await setDoc(doc(db, "teacherDirectory", u.id), { name: u.displayName || u.name || "", schoolIds: u.schoolIds, active: true });
    else await deleteDoc(doc(db, "teacherDirectory", u.id)).catch(() => {});
  } catch (e) { console.warn("teacherDirectory", e); }
}

function editUser(u, schools, staff, session, after, approving = false) {
  const roles = Object.entries(ROLE).filter(([k]) => k !== "examiner" || u.role === "examiner");
  const leads = staff.filter(t => t.role === "teacher" && t.id !== u.id && !t.leadTeacherUid);
  const leadSel = u.leadTeacherUid || (approving ? u.requestedLeadUid : "") || "";
  const checks = (cls, ids) => schools.map(s => `<label class="check"><input type="checkbox" class="${cls}" value="${esc(s.id)}" ${(ids || []).includes(s.id) ? "checked" : ""}> ${esc(s.name)}</label>`).join("");
  const m = modal(`הרשאות – ${u.displayName}`, `
    <label>תפקיד <select id="euRole">${roles.map(([k, l]) => `<option value="${k}" ${k === u.role ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    <div class="lbl">בתי ספר ${u.role === "examiner" ? "(הבוחן יראה את כל הפרויקטים בבתי הספר המסומנים)" : "(בית הספר שבו המורה מלמד/ת)"}</div>
    <div class="checks col">${checks("sch", u.schoolIds)}</div>
    <div id="euTeacherOnly">
      <label class="check"><input type="checkbox" id="euExam" ${u.examiner ? "checked" : ""}> 📝 הרשאת בוחן – למורה ייפתח גם דשבורד בוחן</label>
      <div id="euExamWrap"><div class="lbl">בתי ספר שבהם יבחן/תבחן (יראה את כל הפרויקטים בהם ויוכל לתת ציון)</div>
        <div class="checks col">${checks("exs", u.examSchoolIds)}</div></div>
      <label>מורה שותף/ה של
        <select id="euLead"><option value="">— מורה ראשי/ת (לא שותף/ה) —</option>
          ${leads.map(t => `<option value="${esc(t.id)}" ${t.id === leadSel ? "selected" : ""}>${esc(t.displayName || t.name)}</option>`).join("")}</select></label>
      <p class="muted small">מורה שותף/ה רואה ומנהל/ת את הצוותים של המורה הראשי/ת, ואינו/ה מופיע/ה ברשימת המורים במסך הכניסה של התלמידים.</p>
    </div>
    <label class="check"><input type="checkbox" id="euApproved" ${u.status === "approved" || approving ? "checked" : ""}> חשבון פעיל (מאושר)</label>
    <button class="btn" id="euSave">שמירה</button>`);
  const sync = () => {
    const isT = m.querySelector("#euRole").value === "teacher";
    m.querySelector("#euTeacherOnly").style.display = isT ? "" : "none";
    m.querySelector("#euExamWrap").style.display = isT && m.querySelector("#euExam").checked ? "" : "none";
  };
  m.querySelector("#euRole").onchange = sync;
  m.querySelector("#euExam").onchange = sync;
  sync();
  m.querySelector("#euSave").onclick = async () => {
    const schoolIds = [...m.querySelectorAll("input.sch:checked")].map(i => i.value);
    const role = m.querySelector("#euRole").value;
    if (role !== "admin" && !schoolIds.length) return toast("יש לבחור לפחות בית ספר אחד", "err");
    const data = { role, schoolIds, status: m.querySelector("#euApproved").checked ? "approved" : "pending" };
    if (role === "teacher") {
      const examiner = m.querySelector("#euExam").checked;
      const examSchoolIds = [...m.querySelectorAll("input.exs:checked")].map(i => i.value);
      if (examiner && !examSchoolIds.length) return toast("בחרו לפחות בית ספר אחד לבחינה", "err");
      const leadId = m.querySelector("#euLead").value;
      const lead = leads.find(t => t.id === leadId);
      Object.assign(data, { examiner, examSchoolIds: examiner ? examSchoolIds : [], leadTeacherUid: leadId || null, leadTeacherName: lead ? (lead.displayName || lead.name || "") : null });
    }
    await setUser(u.id, data, session, "עדכון הרשאות", u.displayName);
    await syncTeacherDirectory({ ...u, ...data });
    m.close(); after();
  };
}

// ---------------- בתי ספר ----------------
async function schools(body, session) {
  const [all, projects] = await Promise.all([list(collection(db, "schools")), list(collection(db, "projects"))]);
  all.sort((a, b) => a.name.localeCompare(b.name, "he"));
  body.innerHTML = `<div class="card">
    <div class="row wrap"><input id="scName" placeholder="שם בית הספר" maxlength="80"><button class="btn" id="scAdd">+ הוספת בית ספר</button></div>
    <ul class="plain list">${all.map(s => {
      const n = projects.filter(p => p.schoolId === s.id).length;
      return `<li class="row between"><span><b>${esc(s.name)}</b> <span class="muted small">${n} צוותים</span></span>
        <span><button class="btn ghost sm" data-ren="${esc(s.id)}">שינוי שם</button>
        ${n ? "" : `<button class="btn ghost sm" data-del="${esc(s.id)}">מחיקה</button>`}</span></li>`;
    }).join("") || `<li class="muted">אין עדיין בתי ספר.</li>`}</ul></div>`;
  $("#scAdd").onclick = async () => {
    const name = $("#scName").value.trim();
    if (!name) return;
    try { await addDoc(collection(db, "schools"), { name, createdAt: serverTimestamp() }); logAction(session.profile, "הוספת בית ספר", name); schools(body, session); }
    catch (e) { toast(errMsg(e), "err"); }
  };
  $$("[data-ren]", body).forEach(b => b.onclick = async () => {
    const name = prompt("שם חדש:"); if (!name) return;
    try { await updateDoc(doc(db, "schools", b.dataset.ren), { name: name.trim() }); schools(body, session); } catch (e) { toast(errMsg(e), "err"); }
  });
  $$("[data-del]", body).forEach(b => b.onclick = async () => {
    if (!(await confirmBox("למחוק את בית הספר?"))) return;
    try { await deleteDoc(doc(db, "schools", b.dataset.del)); schools(body, session); } catch (e) { toast(errMsg(e), "err"); }
  });
}

// ---------------- כל הפרויקטים ----------------
async function projects(body, session) {
  const params = new URLSearchParams(location.hash.split("?")[1] || "");
  const [all, schoolsList, secrets] = await Promise.all([
    list(collection(db, "projects")), list(collection(db, "schools")), list(collection(db, "secrets"))
  ]);
  const pw = Object.fromEntries(secrets.map(s => [s.id, s.password]));
  const grades = await Promise.all(all.map(p => list(collection(db, "projects", p.teamUid, "grades")).catch(() => [])));
  const gradeOf = Object.fromEntries(all.map((p, i) => [p.teamUid, grades[i]]));

  body.innerHTML = `<div class="card">
    <div class="row wrap">
      <select id="pjSchool"><option value="">כל בתי הספר</option>${schoolsList.map(s => `<option value="${esc(s.id)}" ${params.get("school") === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select>
      <input id="pjSearch" placeholder="חיפוש צוות / פרויקט / מורה">
    </div>
    <div class="table-wrap"><table class="grid" id="pjTable">
      <tr><th>צוות</th><th>בית ספר</th><th>מורה</th><th>פרויקט</th><th>יח"ל</th><th>התקדמות</th><th>ציון</th><th>סיסמה</th><th></th></tr>
      ${all.map(p => {
        const g = gradeOf[p.teamUid] || [];
        const avg = g.length ? Math.round(g.reduce((a, x) => a + (x.total || 0), 0) / g.length) : "";
        return `<tr data-school="${esc(p.schoolId)}" data-text="${esc([p.displayName, dataOf(p, "main").projectName, p.teacherName].join(" ").toLowerCase())}">
          <td><b>${esc(p.displayName)}</b></td><td>${esc(p.schoolName || "")}</td><td>${esc(p.teacherName || "")}</td>
          <td>${esc(dataOf(p, "main").projectName || "")}</td><td>${esc(p.units || "—")}</td><td>${progressOf(p).pct}%</td>
          <td>${avg !== "" ? `<span class="score">${avg}</span>` : "—"}</td>
          <td><code>${esc(pw[p.teamUid] || "")}</code></td>
          <td class="actions"><a class="btn sm" href="#/view/${p.teamUid}">צפייה</a>
            <button class="btn ghost sm" data-tpw="${esc(p.teamUid)}" data-name="${esc(p.displayName)}">איפוס סיסמה</button></td></tr>`;
      }).join("")}
    </table></div></div>`;

  const apply = () => {
    const s = $("#pjSchool").value, q = $("#pjSearch").value.trim().toLowerCase();
    $$("#pjTable tr[data-school]").forEach(tr => {
      tr.style.display = (!s || tr.dataset.school === s) && (!q || tr.dataset.text.includes(q)) ? "" : "none";
    });
  };
  $("#pjSchool").onchange = apply; $("#pjSearch").oninput = apply; apply();
  $$("[data-tpw]", body).forEach(b => b.onclick = () => openTeamPasswordModal({ id: b.dataset.tpw, displayName: b.dataset.name }, () => projects(body, session)));
}

/** איפוס סיסמת צוות (מנהל בלבד) */
export async function openTeamPasswordModal(team, after) {
  const [dir, secret] = await Promise.all([getOne("teamDirectory", team.id), getOne("secrets", team.id)]);
  const m = modal(`איפוס סיסמה – ${team.displayName}`, `
    <p>סיסמה נוכחית: <code>${esc(secret?.password || "לא ידועה")}</code></p>
    <label>סיסמה חדשה (לפחות 6 תווים) <input id="tpNew" value="${esc(randomPassword())}"></label>
    <button class="btn" id="tpSave">איפוס</button>`);
  m.querySelector("#tpSave").onclick = async () => {
    const np = m.querySelector("#tpNew").value.trim();
    if (np.length < 6) return toast("לפחות 6 תווים", "err");
    if (!dir?.authEmail || !secret?.password) return toast("חסרים פרטי הצוות – לא ניתן לאפס", "err");
    try {
      await resetTeamPassword(dir.authEmail, secret.password, np);
      await updateDoc(doc(db, "secrets", team.id), { password: np });
      logAction(window.__session?.profile || null, "איפוס סיסמת צוות", team.displayName);
      toast("הסיסמה אופסה");
      m.close(); after && after();
    } catch (e) { toast(errMsg(e), "err"); }
  };
}

// ---------------- יומן פעילות ----------------
async function logs(body) {
  const rows = await list(query(collection(db, "logs"), orderBy("at", "desc"), limit(300)));
  body.innerHTML = `<div class="card"><p class="muted small">300 הפעולות האחרונות במערכת.</p>
    <input id="lgSearch" placeholder="סינון">
    <div class="table-wrap"><table class="grid" id="lgTable"><tr><th>זמן</th><th>משתמש</th><th>תפקיד</th><th>פעולה</th><th>יעד</th></tr>
    ${rows.map(r => `<tr data-text="${esc([r.name, r.action, r.target].join(" ").toLowerCase())}"><td class="small">${fmtDate(r.at)}</td><td>${esc(r.name)}</td>
      <td>${esc({ team: "צוות", ...ROLE }[r.role] || r.role)}</td><td>${esc(r.action)}</td><td>${esc(r.target)}</td></tr>`).join("")}
    </table></div></div>`;
  $("#lgSearch").oninput = e => {
    const q = e.target.value.trim().toLowerCase();
    $$("#lgTable tr[data-text]").forEach(tr => { tr.style.display = !q || tr.dataset.text.includes(q) ? "" : "none"; });
  };
}
