import {
  db, collection, query, where, list, addDoc, updateDoc, deleteDoc, doc, serverTimestamp, logAction
} from "../firebase.js?v=20261210b";
import { esc, $, $$, toast, errMsg, confirmBox, fmtDate } from "../ui.js?v=20261210b";
import { progressOf, pendingApprovals, dataOf, isUnits5 } from "../portfolio.js?v=20261210b";

export async function renderTeacher(view, session) {
  const me = session.profile;
  view.innerHTML = `<p class="muted">טוען...</p>`;
  // כל שאילתה נטענת בנפרד – תקלה באחת לא מסתירה את שאר הדשבורד
  const loadErrors = [];
  const safe = (label, q) => list(q).catch(e => { console.error(label, e); loadErrors.push(`${label}: ${errMsg(e)}`); return []; });
  const [classes, projects, secrets, schools] = await Promise.all([
    safe("כיתות", query(collection(db, "classes"), where("teacherUid", "==", me.id))),
    safe("צוותים", query(collection(db, "projects"), where("teacherUid", "==", me.id))),
    safe("סיסמאות", query(collection(db, "secrets"), where("teacherUid", "==", me.id))),
    safe("בתי ספר", collection(db, "schools"))
  ]);
  const pw = Object.fromEntries(secrets.map(s => [s.id, s.password]));
  const mySchools = schools.filter(s => (me.schoolIds || []).includes(s.id));
  classes.sort((a, b) => a.name.localeCompare(b.name, "he"));
  const allPending = projects.flatMap(p => pendingApprovals(p).map(s => ({ p, s })));

  view.innerHTML = `
    <div class="dash-head"><div><h1>שלום ${esc(me.displayName || me.name)}</h1>
      <p class="muted">${esc(mySchools.map(s => s.name).join(", "))} · ${classes.length} כיתות · ${projects.length} צוותים</p></div></div>

    ${loadErrors.length ? `<div class="notice warn"><b>חלק מהנתונים לא נטענו:</b><br>${loadErrors.map(esc).join("<br>")}<br><span class="small">צלמו מסך ושלחו לתמיכה.</span></div>` : ""}

    <div class="card classes-card">
      <div class="row between"><h2>הכיתות שלי</h2></div>
      <p class="muted small">התלמידים בוחרים את בית הספר ואת הכיתה שלך בעת יצירת הצוות. בטבלת הצוותים קובעים לכל צוות אם הפרוייקט יוגש ל-3 או ל-5 יח"ל.</p>
      ${!mySchools.length ? `<div class="notice warn">החשבון שלך עדיין לא משויך לבית ספר, ולכן אי אפשר ליצור כיתה. המנהל צריך לשייך אותך לבית ספר (ניהול ← משתמשים והרשאות ← הרשאות).</div>` : ""}
      <div class="row wrap">
        <input id="clsName" placeholder="שם הכיתה, למשל: י״א 2 תקשורת" maxlength="50">
        ${mySchools.length > 1 ? `<select id="clsSchool">${mySchools.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}</select>` : ""}
        <button class="btn" id="addCls">+ יצירת כיתה</button>
      </div>
      ${!classes.length ? `<p class="muted">עדיין אין כיתות. צרו כיתה כדי שהתלמידים יוכלו להצטרף.</p>` : ""}
    </div>

    <div class="stats">
      <div class="stat"><b>${projects.length}</b><span>צוותים</span></div>
      <div class="stat"><b>${projects.reduce((a, p) => a + (p.members || []).length, 0)}</b><span>תלמידים</span></div>
      <div class="stat"><b>${allPending.length}</b><span>ממתינים לאישור</span></div>
      <div class="stat"><b>${projects.length ? Math.round(projects.reduce((a, p) => a + progressOf(p).pct, 0) / projects.length) : 0}%</b><span>התקדמות ממוצעת</span></div>
    </div>

    ${allPending.length ? `<div class="card"><h2>ממתינים לאישור שלך</h2><ul class="plain">
      ${allPending.map(({ p, s }) => `<li><a href="#/view/${p.teamUid}/sec/${s.id}"><b>${esc(p.displayName)}</b> – ${esc(s.title)}</a></li>`).join("")}</ul></div>` : ""}


    ${classes.map(c => {
      const teams = projects.filter(p => p.classId === c.id).sort((a, b) => a.displayName.localeCompare(b.displayName, "he"));
      return `<div class="card">
        <div class="row between"><h2>${esc(c.name)}</h2>
          <span class="row"><button class="btn ghost sm" data-rename="${esc(c.id)}">שינוי שם</button>
          ${teams.length ? "" : `<button class="btn ghost sm" data-delcls="${esc(c.id)}">מחיקה</button>`}</span></div>
        ${teams.length ? `<div class="table-wrap"><table class="grid">
          <tr><th>צוות</th><th>שם הפרויקט</th><th>יח"ל</th><th>סיסמה</th><th>התקדמות</th><th>ממתין לאישור</th><th>עדכון אחרון</th><th></th></tr>
          ${teams.map(p => {
            const prog = progressOf(p), pend = pendingApprovals(p).length;
            return `<tr><td><b>${esc(p.displayName)}</b></td><td>${esc(dataOf(p, "main").projectName || "")}</td>
              <td><select class="inline-select" data-units="${esc(p.teamUid)}">
                <option value="" ${!p.units ? "selected" : ""}>לא נקבע</option>
                <option value="3" ${Number(p.units) === 3 ? "selected" : ""}>3</option>
                <option value="5" ${Number(p.units) === 5 ? "selected" : ""}>5</option></select></td>
              <td><code class="pw" title="לחצו להצגה" data-pw="${esc(pw[p.teamUid] || "")}">••••••</code></td>
              <td><div class="bar"><div style="width:${prog.pct}%"></div></div><span class="small">${prog.pct}%</span></td>
              <td>${pend ? `<span class="status st-submitted">${pend}</span>` : "—"}</td>
              <td class="small">${fmtDate(p.updatedAt)}</td>
              <td><a class="btn sm" href="#/view/${p.teamUid}">צפייה בתוכן</a></td></tr>`;
          }).join("")}</table></div>` : `<p class="muted">אין עדיין צוותים בכיתה.</p>`}
      </div>`;
    }).join("")}`;

  $$("[data-units]", view).forEach(sel => sel.onchange = async () => {
    const p = projects.find(x => x.teamUid === sel.dataset.units);
    try {
      await updateDoc(doc(db, "projects", sel.dataset.units), { units: sel.value ? Number(sel.value) : null, updatedAt: serverTimestamp() });
      logAction(me, "קביעת היקף יח\"ל", `${p?.displayName || ""} – ${sel.value || "לא נקבע"}`);
      toast("היקף הבחינה עודכן");
    } catch (e) { toast(errMsg(e), "err"); }
  });
  $$("[data-pw]", view).forEach(el => el.onclick = () => { el.textContent = el.textContent.startsWith("•") ? (el.dataset.pw || "—") : "••••••"; });

  $("#addCls").onclick = async () => {
    const name = $("#clsName").value.trim();
    const schoolId = $("#clsSchool")?.value || mySchools[0]?.id || (me.schoolIds || [])[0];
    if (!name) return toast("הזינו שם כיתה", "err");
    if (!schoolId) return toast("לא משויך בית ספר לחשבון. פנו למנהל", "err");
    try {
      await addDoc(collection(db, "classes"), { name, schoolId, teacherUid: me.id, teacherName: me.displayName || me.name || "", createdAt: serverTimestamp() });
      logAction(me, "יצירת כיתה", name);
      toast("הכיתה נוצרה");
      renderTeacher(view, session);
    } catch (e) { toast(errMsg(e), "err"); }
  };
  $$("[data-rename]", view).forEach(b => b.onclick = async () => {
    const name = prompt("שם חדש לכיתה:");
    if (!name) return;
    try { await updateDoc(doc(db, "classes", b.dataset.rename), { name: name.trim() }); renderTeacher(view, session); }
    catch (e) { toast(errMsg(e), "err"); }
  });
  $$("[data-delcls]", view).forEach(b => b.onclick = async () => {
    if (!(await confirmBox("למחוק את הכיתה?"))) return;
    try { await deleteDoc(doc(db, "classes", b.dataset.delcls)); renderTeacher(view, session); }
    catch (e) { toast(errMsg(e), "err"); }
  });
}
