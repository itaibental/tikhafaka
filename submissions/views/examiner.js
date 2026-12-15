// ===== דשבורד בוחן: כל הפרויקטים שהוגשו בבתי הספר שהמנהל שייך אליו, משוב וציון =====
import { db, collection, query, where, list, getOne, doc, setDoc, serverTimestamp, logAction } from "../../js/firebase.js?v=20261215c";
import { esc, $, toast, errMsg, modal, fmtDate, tracked } from "../../js/ui.js?v=20261215c";
import { examSchoolsOf } from "../../js/roles.js?v=20261215c";
import { unitsPill, byUnits, linkCell, sortByName, bindFilters, statusBadge, submissionDetails } from "../common.js?v=20261215c";
import { staffTabs, loadSchoolTeams } from "./teacher.js?v=20261215c";

export async function renderExaminer(view, session) {
  const me = session.profile;
  const schoolIds = examSchoolsOf(me);
  view.innerHTML = `<p class="muted">טוען...</p>`;
  if (!schoolIds.length) {
    view.innerHTML = `${staffTabs(me, "exam")}<div class="card narrow"><h2>שלום ${esc(me.displayName)}</h2>
      <p>עדיין לא שויכו אליך בתי ספר. המנהל ישייך אותך לבתי הספר שבהם תבחן/י.</p></div>`;
    return;
  }
  const [schools, teams, teachersPer] = await Promise.all([
    list(collection(db, "schools")),
    loadSchoolTeams(schoolIds),
    Promise.all(schoolIds.map(sid => list(query(collection(db, "users"), where("role", "==", "teacher"), where("schoolIds", "array-contains", sid))).catch(() => [])))
  ]);
  const all = Object.values(teams).sort(sortByName);
  const subs = all.filter(s => s.status === "submitted");
  const reviews = await Promise.all(subs.map(s => getOne("submissions", s.id, "reviews", me.id).catch(() => null)));
  const revOf = Object.fromEntries(subs.map((s, i) => [s.id, reviews[i]]));
  const done = subs.filter(s => revOf[s.id]).length;
  const sName = id => schools.find(s => s.id === id)?.name || id;
  const rowState = s => s.status !== "submitted" ? "notsub" : revOf[s.id] ? "done" : "open";

  view.innerHTML = `
    ${staffTabs(me, "exam")}
    <div class="dash-head"><div><h1>שלום ${esc(me.displayName)}</h1>
      <p class="muted">דשבורד בוחן · ${schoolIds.length} בתי ספר בתחום השיפוט שלך</p></div></div>
    <div class="stats">
      <div class="stat"><b>${schoolIds.length}</b><span>בתי ספר</span></div>
      <div class="stat"><b>${all.length}</b><span>צוותים</span></div>
      <div class="stat"><b>${subs.length}</b><span>הגישו</span></div>
      <div class="stat"><b>${done}</b><span>נבדקו</span></div>
      <div class="stat ${subs.length - done ? "alert" : ""}"><b>${subs.length - done}</b><span>ממתינים לבדיקה</span></div>
    </div>
    <div class="card"><h2>בתי הספר והמורים בתחום השיפוט שלך</h2><div class="table-wrap"><table class="grid">
      <tr><th>בית ספר</th><th>מורים</th><th>צוותים</th><th>הגישו</th><th>נבדקו על ידך</th></tr>
      ${schoolIds.map((sid, i) => {
        const l = all.filter(s => s.schoolId === sid), ls = l.filter(s => s.status === "submitted");
        return `<tr><td><b>${esc(sName(sid))}</b></td>
          <td class="small">${teachersPer[i].filter(t => t.status === "approved").map(t => `${esc(t.displayName || t.name)} <span class="muted" dir="ltr">${esc(t.email || "")}</span>`).join("<br>") || "—"}</td>
          <td>${l.length}</td><td>${ls.length}</td><td>${ls.filter(s => revOf[s.id]).length} / ${ls.length}</td></tr>`;
      }).join("")}</table></div></div>
    <div class="card"><div class="row wrap">
      <input id="xFilter" placeholder="חיפוש לפי תלמיד, פרויקט או נושא">
      ${schoolIds.length > 1 ? `<select id="xSchool"><option value="">כל בתי הספר</option>${schoolIds.map(id => `<option value="${esc(id)}">${esc(sName(id))}</option>`).join("")}</select>` : ""}
      <select id="xUnits"><option value="">כל הרמות</option><option value="5">5 יח"ל</option><option value="3">3 יח"ל</option><option value="0">לא נקבע</option></select>
      <select id="xState"><option value="">כל הצוותים</option><option value="open">הגישו – ממתינים לבדיקה</option><option value="done">נבדקו</option><option value="notsub">טרם הגישו</option></select>
    </div><p class="muted small">יש לך גישה לכל התוכן של הצוותים בבתי הספר שלך: "צפייה" מציגה את פרטי ההגשה ו"תיק מלא" פותח את תיק ההפקה הדיגיטלי. ציון ומשוב אפשר לתת אחרי שהצוות הגיש.</p></div>
    <div id="xList">${all.length ? byUnits(all).map(([u, l]) => `<div class="card" data-group>
      <div class="units-head">${unitsPill(u)} <span class="muted">${l.length} צוותים</span></div>
      <div class="table-wrap"><table class="grid">
        <tr><th>תלמידים</th><th>בית ספר</th><th>פרויקט</th><th>נושא</th><th>קישורים</th><th>מצב</th><th>הציון שלי</th><th></th></tr>
        ${l.map(s => {
          const r = revOf[s.id];
          return `<tr data-text="${esc([s.displayName, s.projectName, s.topic].join(" ").toLowerCase())}" data-school="${esc(s.schoolId)}"
              data-units="${["3", "5"].includes(String(s.units)) ? s.units : "0"}" data-state="${rowState(s)}">
            <td><b>${esc(s.displayName)}</b></td><td>${esc(s.schoolName || sName(s.schoolId))}</td>
            <td>${esc(s.projectName || "")}</td><td class="small">${esc(s.topic || "")}</td><td>${linkCell(s)}</td>
            <td>${s._noSub ? `<span class="status st-todo">טרם התחילו</span>` : statusBadge(s)}</td>
            <td>${r ? `<span class="score">${esc(r.score)}</span>` : "—"}</td>
            <td class="actions">${s.status === "submitted" ? `<button class="btn sm" data-rev="${esc(s.id)}">${r ? "עדכון משוב" : "משוב וציון"}</button>` : ""}
              <button class="btn ghost sm" data-view="${esc(s.id)}">צפייה</button>
              <a class="btn ghost sm" href="../#/view/${esc(s.id)}" target="_blank" rel="noopener">תיק מלא</a></td></tr>`;
        }).join("")}</table></div></div>`).join("") : `<div class="card muted">אין עדיין צוותים בבתי הספר שלך.</div>`}</div>`;

  bindFilters($("#xList"), { text: $("#xFilter"), school: $("#xSchool"), units: $("#xUnits"), state: $("#xState") });
  view.querySelectorAll("[data-view]").forEach(b => b.onclick = () => {
    const s = teams[b.dataset.view];
    modal(s.projectName || s.displayName, `<p>${s._noSub ? `<span class="status st-todo">טרם התחילו</span>` : statusBadge(s)}</p>${submissionDetails(s)}`, { wide: true });
  });
  view.querySelectorAll("[data-rev]").forEach(b => b.onclick = () => {
    const s = teams[b.dataset.rev];
    reviewModal(s, revOf[s.id], me, () => renderExaminer(view, session));
  });
}

function reviewModal(s, r, me, after) {
  const m = modal(`משוב וציון – ${s.projectName || s.displayName}`, `
    ${submissionDetails(s)}
    <div class="review-box">
      <label>משוב כתוב <textarea id="rvText" rows="6">${esc(r?.feedback || "")}</textarea></label>
      <label>ציון הפרויקט (0–100) <input id="rvScore" class="score-in" type="number" min="0" max="100" step="1" value="${esc(r?.score ?? "")}"></label>
      <p class="muted small">הציון והמשוב גלויים רק לך ולמנהל.${r?.updatedAt ? ` עודכן לאחרונה: ${esc(fmtDate(r.updatedAt))}` : ""}</p>
      <button class="btn" id="rvSave">שמירה</button>
    </div>`, { wide: true });
  m.querySelector("#rvSave").onclick = async () => {
    const feedback = m.querySelector("#rvText").value.trim();
    const raw = m.querySelector("#rvScore").value;
    const score = Number(raw);
    if (raw === "" || !Number.isInteger(score) || score < 0 || score > 100) return toast("הזינו ציון שלם בין 0 ל-100", "err");
    if (!feedback) return toast("כתבו משוב", "err");
    try {
      await tracked(setDoc(doc(db, "submissions", s.id, "reviews", me.id), {
        score, feedback, examinerUid: me.id, examinerName: me.displayName || me.name || "",
        schoolId: s.schoolId, updatedAt: serverTimestamp(), ...(r ? {} : { createdAt: serverTimestamp() })
      }, { merge: true }));
      logAction(me, "משוב וציון לפרויקט", s.projectName || s.displayName);
      toast("המשוב והציון נשמרו"); m.close(); after();
    } catch (e) { toast(errMsg(e), "err"); }
  };
}
