import { db, collection, query, where, list, getOne } from "../firebase.js?v=20261210c";
import { esc, $, $$ } from "../ui.js?v=20261210c";
import { progressOf, dataOf, isUnits5 } from "../portfolio.js?v=20261210c";
import { examSchoolsOf } from "../roles.js?v=20261210c";
import { staffTabs } from "./teacher.js?v=20261210c";

export async function renderExaminer(view, session) {
  const me = session.profile;
  const schoolIds = examSchoolsOf(me);
  view.innerHTML = `<p class="muted">טוען...</p>`;
  if (!schoolIds.length) {
    view.innerHTML = `${staffTabs(me, "exam")}<div class="card narrow"><h2>שלום ${esc(me.displayName)}</h2><p>עדיין לא שויכו אליך בתי ספר. המנהל ישייך אותך לבתי הספר שבהם תבחן/י.</p></div>`;
    return;
  }
  const schools = await list(collection(db, "schools"));
  const perSchool = await Promise.all(schoolIds.map(sid => list(query(collection(db, "projects"), where("schoolId", "==", sid)))));
  const projects = perSchool.flat();
  const myGrades = await Promise.all(projects.map(p => getOne("projects", p.teamUid, "grades", me.id).catch(() => null)));
  const gradeOf = Object.fromEntries(projects.map((p, i) => [p.teamUid, myGrades[i]]));
  const graded = projects.filter(p => gradeOf[p.teamUid]).length;

  view.innerHTML = `
    ${staffTabs(me, "exam")}
    <div class="dash-head"><div><h1>שלום ${esc(me.displayName)}</h1><p class="muted">דשבורד בוחן</p></div></div>
    <div class="stats">
      <div class="stat"><b>${projects.length}</b><span>פרויקטים</span></div>
      <div class="stat"><b>${graded}</b><span>הוערכו</span></div>
      <div class="stat"><b>${projects.length - graded}</b><span>ממתינים להערכה</span></div>
    </div>
    <div class="card"><div class="row wrap"><input id="exFilter" placeholder="חיפוש לפי צוות או פרויקט">
      <label class="check"><input type="checkbox" id="exOnlyOpen"> רק פרויקטים שלא הוערכו</label></div></div>
    ${schoolIds.map((sid, i) => {
      const s = schools.find(x => x.id === sid);
      const ps = perSchool[i].sort((a, b) => (a.teacherName || "").localeCompare(b.teacherName || "", "he") || (a.displayName || "").localeCompare(b.displayName || "", "he"));
      return `<div class="card"><h2>${esc(s?.name || sid)}</h2>
        ${ps.length ? `<div class="table-wrap"><table class="grid ex-table">
          <tr><th>צוות</th><th>מורה</th><th>פרויקט</th><th>יח"ל</th><th>התקדמות</th><th>הציון שלי</th><th></th></tr>
          ${ps.map(p => {
            const g = gradeOf[p.teamUid];
            return `<tr data-row="${esc((p.displayName + " " + (dataOf(p, "main").projectName || "")).toLowerCase())}" data-open="${g ? 0 : 1}">
              <td><b>${esc(p.displayName)}</b></td><td>${esc(p.teacherName || "")}</td><td>${esc(dataOf(p, "main").projectName || "")}</td>
              <td>${esc(p.units || "—")}</td><td>${progressOf(p).pct}%</td>
              <td>${g ? `<span class="score">${esc(g.total)}</span>` : "—"}</td>
              <td><a class="btn sm" href="#/view/${p.teamUid}">${g ? "צפייה ועדכון" : "צפייה והערכה"}</a></td></tr>`;
          }).join("")}</table></div>` : `<p class="muted">אין פרויקטים.</p>`}</div>`;
    }).join("")}`;

  const apply = () => {
    const q = $("#exFilter").value.trim().toLowerCase(), only = $("#exOnlyOpen").checked;
    $$("[data-row]", view).forEach(tr => {
      tr.style.display = (!q || tr.dataset.row.includes(q)) && (!only || tr.dataset.open === "1") ? "" : "none";
    });
  };
  $("#exFilter").oninput = apply;
  $("#exOnlyOpen").onchange = apply;
}
