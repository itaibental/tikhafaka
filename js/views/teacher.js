import {
  db, collection, query, where, list, updateDoc, setDoc, doc, serverTimestamp, logAction, createTeamAccount
} from "../firebase.js?v=20261220a";
import { TEAM_EMAIL_DOMAIN } from "../config.js?v=20261220a";
import { esc, $, $$, toast, errMsg, fmtDate, randomPassword } from "../ui.js?v=20261220a";
import { progressOf, pendingApprovals, dataOf } from "../portfolio.js?v=20261220a";
import { addTeamDocs, isFullName, cleanName, coTeacherFields, readCoTeacher, registerCoTeacher } from "../teams.js?v=20261220a";
import { canExamine } from "../roles.js?v=20261220a";

/** לשוניות מורה / בוחן – מוצגות רק למורה שקיבל הרשאת בוחן */
export function staffTabs(profile, active) {
  if (!(profile.role === "teacher" && canExamine(profile))) return "";
  return `<div class="tabs no-print"><a class="tab ${active === "teacher" ? "active" : ""}" href="#/">👩‍🏫 דשבורד מורה</a>
    <a class="tab ${active === "exam" ? "active" : ""}" href="#/exam">📝 דשבורד בוחן</a></div>`;
}

export async function renderTeacher(view, session) {
  const me = session.profile;
  const myName = me.displayName || me.name || "";
  const schoolIds = me.schoolIds || [];
  view.innerHTML = `<p class="muted">טוען...</p>`;

  const loadErrors = [];
  const safe = (label, q) => list(q).catch(e => { console.error(label, e); loadErrors.push(`${label}: ${errMsg(e)}`); return []; });
  // כל מורי בית הספר רואים את כל הצוותים של בית הספר
  const [perSchool, secretsPer, schools] = await Promise.all([
    Promise.all(schoolIds.map(sid => safe("צוותים", query(collection(db, "projects"), where("schoolId", "==", sid))))),
    Promise.all(schoolIds.map(sid => safe("סיסמאות", query(collection(db, "secrets"), where("schoolId", "==", sid))))),
    safe("בתי ספר", collection(db, "schools"))
  ]);
  const projects = perSchool.flat(), secrets = secretsPer.flat();
  const pw = Object.fromEntries(secrets.map(s => [s.id, s.password]));
  const sec = Object.fromEntries(secrets.map(s => [s.id, s]));
  const loginInfo = id => sec[id]?.provider === "google" ? `<div class="small muted">נכנסים עם Google</div>`
    : sec[id]?.username ? `<div class="small muted">שם משתמש: <span dir="ltr">${esc(sec[id].username)}</span></div>` : "";
  const mySchools = schools.filter(s => (me.schoolIds || []).includes(s.id));
  projects.sort((a, b) => (a.displayName || "").localeCompare(b.displayName || "", "he"));
  const allPending = projects.flatMap(p => pendingApprovals(p).map(s => ({ p, s })));

  view.innerHTML = `
    ${staffTabs(me, "teacher")}
    <div class="dash-head"><div><h1>שלום ${esc(me.displayName || me.name)}</h1>
      <p class="muted">${esc(mySchools.map(s => s.name).join(", "))} · ${projects.length} צוותים</p></div></div>

    ${loadErrors.length ? `<div class="notice warn"><b>חלק מהנתונים לא נטענו:</b><br>${loadErrors.map(esc).join("<br>")}</div>` : ""}

    <div class="stats">
      <div class="stat"><b>${projects.length}</b><span>צוותים</span></div>
      <div class="stat"><b>${projects.reduce((a, p) => a + (p.members || []).length, 0)}</b><span>תלמידים</span></div>
      <div class="stat"><b>${allPending.length}</b><span>ממתינים לאישור</span></div>
      <div class="stat"><b>${projects.length ? Math.round(projects.reduce((a, p) => a + progressOf(p).pct, 0) / projects.length) : 0}%</b><span>התקדמות ממוצעת</span></div>
    </div>

    ${allPending.length ? `<div class="card"><h2>ממתינים לאישור שלך</h2><ul class="plain">
      ${allPending.map(({ p, s }) => `<li><a href="#/view/${p.teamUid}/sec/${s.id}"><b>${esc(p.displayName)}</b> – ${esc(s.title)}</a></li>`).join("")}</ul></div>` : ""}

    <div class="card">
      <h2>הצוותים של בית הספר</h2>
      <p class="muted small">כל הצוותים של בית הספר – שנוספו על ידי מורי בית הספר או שנרשמו בעצמם (בוחרים את בית הספר בכניסה). כל מורי בית הספר רואים אותם. כאן קובעים לכל צוות אם יוגש ל-3 או ל-5 יח"ל.</p>
      ${projects.length ? `<div class="table-wrap"><table class="grid">
        <tr><th>צוות</th>${mySchools.length > 1 ? "<th>בית ספר</th>" : ""}<th>נושא / שם הפרויקט</th><th>יח"ל</th><th>סיסמה</th><th>התקדמות</th><th>ממתין</th><th>עדכון</th><th></th></tr>
        ${projects.map(p => {
          const prog = progressOf(p), pend = pendingApprovals(p).length, m = dataOf(p, "main");
          return `<tr><td><b>${esc(p.displayName)}</b>${loginInfo(p.teamUid)}${p.teacherName ? `<div class="small muted">נוסף ע״י ${esc(p.teacherName)}</div>` : ""}</td>${mySchools.length > 1 ? `<td class="small">${esc(p.schoolName || "")}</td>` : ""}
            <td>${m.projectName ? `<b>${esc(m.projectName)}</b><br>` : ""}<span class="small muted">${esc((m.projectDescription || "").slice(0, 90))}</span></td>
            <td><select class="inline-select" data-units="${esc(p.teamUid)}">
              <option value="" ${!p.units ? "selected" : ""}>לא נקבע</option>
              <option value="3" ${Number(p.units) === 3 ? "selected" : ""}>3</option>
              <option value="5" ${Number(p.units) === 5 ? "selected" : ""}>5</option></select></td>
            <td>${sec[p.teamUid]?.provider === "google" ? `<span class="muted small">Google</span>` : `<code class="pw" title="לחצו להצגה" data-pw="${esc(pw[p.teamUid] || "")}">••••••</code>`}</td>
            <td><div class="bar"><div style="width:${prog.pct}%"></div></div><span class="small">${prog.pct}%</span></td>
            <td>${pend ? `<span class="status st-submitted">${pend}</span>` : "—"}</td>
            <td class="small">${fmtDate(p.updatedAt)}</td>
            <td><a class="btn sm" href="#/view/${p.teamUid}">צפייה בתוכן</a></td></tr>`;
        }).join("")}</table></div>` : `<p class="muted">עדיין אין צוותים. הוסיפו צוות למטה, או בקשו מהתלמידים להירשם.</p>`}
    </div>

    <div class="card" id="addTeamCard">
      <h2>➕ הוספת צוות</h2>
      ${!mySchools.length ? `<div class="notice warn">החשבון שלך עדיין לא משויך לבית ספר. המנהל צריך לשייך אותך לבית ספר.</div>` : `
      <p class="muted small">כתבו את השמות המלאים (שם פרטי ושם משפחה) של 1–3 תלמידים ואת נושא הפרויקט. התלמידים ייכנסו עם הסיסמה שמופיעה כאן.</p>
      <div class="grid3">
        <label>תלמיד/ה 1 <input id="tm1" maxlength="60" placeholder="שם פרטי ושם משפחה"></label>
        <label>תלמיד/ה 2 <input id="tm2" maxlength="60" placeholder="לא חובה"></label>
        <label>תלמיד/ה 3 <input id="tm3" maxlength="60" placeholder="לא חובה"></label>
      </div>
      <label>נושא הפרויקט <textarea id="tTopic" rows="2" placeholder="על מה יעסוק הפודקאסט?"></textarea></label>
      <div class="row wrap">
        <label>שם הפרויקט (לא חובה) <input id="tName" maxlength="80"></label>
        ${mySchools.length > 1 ? `<label>בית ספר <select id="tSchool">${mySchools.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}</select></label>` : ""}
        <label>סיסמה לצוות <input id="tPass" value="${esc(randomPassword())}" maxlength="40"></label>
      </div>
      <button class="btn" id="tAdd">יצירת הצוות</button>`}
    </div>

    ${!mySchools.length ? "" : `<div class="card">
      <h2>👥 הוספת מורה שותף לבית הספר</h2>
      <p class="muted small">מורה נוסף באותו בית ספר מקבל חשבון משלו, ואחרי אישור המנהל רואה ומנהל את כל הצוותים של בית הספר. מסרו לו את הדוא"ל והסיסמה – הוא יוכל לשנות אותה ב"החשבון שלי".</p>
      <div id="coForm">${coTeacherFields()}</div>
      <button class="btn ghost" id="coAdd">רישום המורה השותף</button>
    </div>`}`;

  $$("[data-units]", view).forEach(sel => sel.onchange = async () => {
    const p = projects.find(x => x.teamUid === sel.dataset.units);
    try {
      await updateDoc(doc(db, "projects", sel.dataset.units), { units: sel.value ? Number(sel.value) : null, updatedAt: serverTimestamp() });
      logAction(me, "קביעת היקף יח\"ל", `${p?.displayName || ""} – ${sel.value || "לא נקבע"}`);
      toast("היקף הבחינה עודכן");
    } catch (e) { toast(errMsg(e), "err"); }
  });
  $$("[data-pw]", view).forEach(el => el.onclick = () => { el.textContent = el.textContent.startsWith("•") ? (el.dataset.pw || "—") : "••••••"; });

  const addBtn = $("#tAdd");
  if (addBtn) addBtn.onclick = async () => {
    const members = ["tm1", "tm2", "tm3"].map(id => cleanName($("#" + id).value)).filter(Boolean);
    const topic = $("#tTopic").value.trim(), projectName = $("#tName").value.trim(), password = $("#tPass").value.trim();
    const schoolId = $("#tSchool")?.value || mySchools[0].id;
    if (!members.length) return toast("יש להזין לפחות שם תלמיד אחד", "err");
    if (members.some(m => !isFullName(m))) return toast("יש לכתוב שם מלא – שם פרטי ושם משפחה – לכל תלמיד/ה", "err");
    if (!topic) return toast("כתבו את נושא הפרויקט", "err");
    if (password.length < 6) return toast("הסיסמה חייבת להכיל לפחות 6 תווים", "err");
    addBtn.disabled = true; addBtn.textContent = "יוצר צוות...";
    const authEmail = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}@${TEAM_EMAIL_DOMAIN}`;
    try {
      let displayName = "";
      await createTeamAccount(authEmail, password, (batch, db2, uid) => {
        displayName = addTeamDocs(batch, db2, uid, {
          members, password, authEmail, schoolId, schoolName: mySchools.find(s => s.id === schoolId)?.name || "",
          teacherUid: me.id, teacherName: myName, topic, projectName, createdBy: "teacher"
        });
      });
      logAction(me, "הוספת צוות על ידי המורה", displayName);
      toast(`הצוות נוצר. סיסמה: ${password}`);
      renderTeacher(view, session);
    } catch (e) {
      console.error(e); toast(errMsg(e), "err");
      addBtn.disabled = false; addBtn.textContent = "יצירת הצוות";
    }
  };

  const coBtn = $("#coAdd");
  if (coBtn) coBtn.onclick = async () => {
    const co = readCoTeacher($("#coForm"));
    if (!co.email) return toast(co.error || "מלאו את פרטי המורה השותף", "err");
    if (co.email.toLowerCase() === (me.email || "").toLowerCase()) return toast("זה הדוא״ל שלך", "err");
    coBtn.disabled = true;
    try {
      await registerCoTeacher(co, me.id, myName, schoolIds);
      logAction(me, "רישום מורה שותף", co.name);
      toast("המורה השותף נרשם וממתין לאישור המנהל");
      $$("#coForm input").forEach(i => { i.value = ""; });
    } catch (e) { toast(errMsg(e), "err"); }
    coBtn.disabled = false;
  };
}
