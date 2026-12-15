// ===== דשבורד מורה: ההגשות של הצוותים בבתי הספר שלו, לפי 5 / 3 יח"ל =====
import { db, collection, query, where, list, doc, setDoc, serverTimestamp, logAction } from "../../js/firebase.js?v=20261210g";
import { esc, $, toast, errMsg, modal, fmtDate, tracked } from "../../js/ui.js?v=20261210g";
import { canExamine } from "../../js/roles.js?v=20261210g";
import { FIELDS, STATUS, statusBadge, missingOf, isUrl, unitsPill, byUnits, linkCell, sortByName, bindFilters } from "../common.js?v=20261210g";

/** לשוניות מורה / בוחן – רק למורה שקיבל הרשאת בוחן */
export function staffTabs(profile, active) {
  if (!(profile.role === "teacher" && canExamine(profile))) return "";
  return `<div class="tabs no-print"><a class="tab ${active === "teacher" ? "active" : ""}" href="#/">👩‍🏫 דשבורד מורה</a>
    <a class="tab ${active === "exam" ? "active" : ""}" href="#/exam">📝 דשבורד בוחן</a></div>`;
}

/** מצב שורה לסינון: none (לא התחילו) / draft / returned / submitted */
export const stateOf = s => (s._noSub ? "none" : s.status || "draft");

export async function renderTeacher(view, session) {
  const me = session.profile;
  const schoolIds = me.schoolIds || [];
  view.innerHTML = `<p class="muted">טוען...</p>`;
  const [projPer, subPer, schools] = await Promise.all([
    Promise.all(schoolIds.map(sid => list(query(collection(db, "projects"), where("schoolId", "==", sid))).catch(() => []))),
    Promise.all(schoolIds.map(sid => list(query(collection(db, "submissions"), where("schoolId", "==", sid))))),
    list(collection(db, "schools"))
  ]);
  const subs = Object.fromEntries(subPer.flat().map(s => [s.id, s]));
  // צוותים שעדיין לא פתחו הגשה מופיעים לפי תיק ההפקה
  for (const p of projPer.flat()) {
    if (subs[p.teamUid]) continue;
    subs[p.teamUid] = {
      id: p.teamUid, teamUid: p.teamUid, _noSub: true, displayName: p.displayName, members: p.members || [],
      schoolId: p.schoolId, schoolName: p.schoolName, teacherUid: p.teacherUid || "", units: p.units || "",
      projectName: p.stages?.main?.data?.projectName || "", topic: p.stages?.main?.data?.projectDescription || ""
    };
  }
  const all = Object.values(subs).sort(sortByName);
  const submitted = all.filter(s => s.status === "submitted").length;
  const sName = id => schools.find(s => s.id === id)?.name || "";

  view.innerHTML = `
    ${staffTabs(me, "teacher")}
    <div class="dash-head"><div><h1>שלום ${esc(me.displayName || me.name)}</h1>
      <p class="muted">${esc(schoolIds.map(sName).join(", "))} · הגשות תיקי ההפקה</p></div></div>
    <div class="stats">
      <div class="stat"><b>${all.length}</b><span>צוותים</span></div>
      <div class="stat"><b>${all.filter(s => String(s.units) === "5").length}</b><span>5 יח"ל</span></div>
      <div class="stat"><b>${all.filter(s => String(s.units) === "3").length}</b><span>3 יח"ל</span></div>
      <div class="stat"><b>${submitted}</b><span>הגישו</span></div>
      <div class="stat ${all.length - submitted ? "alert" : ""}"><b>${all.length - submitted}</b><span>טרם הגישו</span></div>
    </div>
    <div class="card"><div class="row wrap">
      <input id="tFilter" placeholder="חיפוש לפי תלמיד, פרויקט או נושא">
      <select id="tUnits"><option value="">כל הרמות</option><option value="5">5 יח"ל</option><option value="3">3 יח"ל</option><option value="0">יח"ל לא נקבע</option></select>
      <select id="tState"><option value="">כל המצבים</option><option value="submitted">הוגש</option><option value="draft">טיוטה</option><option value="returned">הוחזר לתיקון</option><option value="none">טרם התחילו</option></select>
    </div></div>
    <div id="tList">${all.length ? byUnits(all).map(([u, l]) => `<div class="card" data-group>
      <div class="units-head">${unitsPill(u)} <span class="muted">${l.length} צוותים</span></div>
      <div class="table-wrap"><table class="grid">
        <tr><th>תלמידים</th>${schoolIds.length > 1 ? "<th>בית ספר</th>" : ""}<th>פרויקט</th><th>נושא</th><th>קישורים</th><th>מצב</th><th>חסר</th><th></th></tr>
        ${l.map(s => {
          const miss = missingOf(s);
          return `<tr data-text="${esc([s.displayName, s.projectName, s.topic].join(" ").toLowerCase())}" data-units="${["3", "5"].includes(String(s.units)) ? s.units : "0"}" data-state="${stateOf(s)}">
            <td><b>${esc(s.displayName)}</b></td>${schoolIds.length > 1 ? `<td>${esc(s.schoolName || sName(s.schoolId))}</td>` : ""}
            <td>${esc(s.projectName || "")}</td><td class="small">${esc(s.topic || "")}</td><td>${linkCell(s)}</td>
            <td>${s._noSub ? `<span class="status st-todo">טרם התחילו</span>` : statusBadge(s)}</td>
            <td class="small">${miss.length ? esc(miss.join(", ")) : "✓"}</td>
            <td class="actions"><button class="btn sm" data-edit="${esc(s.id)}">עריכה</button>
              ${s.status === "submitted" ? `<button class="btn ghost sm" data-ret="${esc(s.id)}">החזרה לתיקון</button>` : ""}</td></tr>`;
        }).join("")}</table></div></div>`).join("") : `<div class="card muted">אין עדיין צוותים בבתי הספר שלך.</div>`}</div>`;

  bindFilters($("#tList"), { text: $("#tFilter"), units: $("#tUnits"), state: $("#tState") });
  const again = () => renderTeacher(view, session);
  view.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => editSubmission(subs[b.dataset.edit], me, again));
  view.querySelectorAll("[data-ret]").forEach(b => b.onclick = () => returnSubmission(subs[b.dataset.ret], me, again));
}

/** עריכת פרטי ההגשה על ידי מורה (או מנהל) */
export function editSubmission(s, me, after) {
  const m = modal(`עריכת הגשה – ${s.displayName || ""}`, `
    ${[0, 1, 2].map(i => `<label>תלמיד/ה ${i + 1} <input data-member="${i}" maxlength="60" value="${esc((s.members || [])[i] || "")}"></label>`).join("")}
    <label>יח"ל <select id="esUnits"><option value="">לא נקבע</option>${["5", "3"].map(u => `<option value="${u}" ${String(s.units) === u ? "selected" : ""}>${u} יח"ל</option>`).join("")}</select></label>
    ${FIELDS.map(f => `<label>${esc(f.label)} ${f.key === "topic" ? `<textarea data-f="${f.key}">${esc(s[f.key] || "")}</textarea>`
      : `<input data-f="${f.key}" ${f.url ? `dir="ltr"` : ""} value="${esc(s[f.key] || "")}">`}</label>`).join("")}
    <label>מצב <select id="esStatus">${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}" ${(s.status || "draft") === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    ${s.updatedAt ? `<p class="muted small">עודכן לאחרונה: ${esc(fmtDate(s.updatedAt))}</p>` : ""}
    <button class="btn" id="esSave">שמירה</button>`, { wide: true });
  m.querySelector("#esSave").onclick = async () => {
    const d = {
      members: [...m.querySelectorAll("[data-member]")].map(i => i.value.trim().replace(/\s+/g, " ")).filter(Boolean),
      units: m.querySelector("#esUnits").value, status: m.querySelector("#esStatus").value
    };
    FIELDS.forEach(f => { d[f.key] = m.querySelector(`[data-f="${f.key}"]`).value.trim(); });
    const bad = FIELDS.filter(f => f.url && d[f.key] && !isUrl(d[f.key]));
    if (bad.length) return toast("קישור לא תקין: " + bad.map(f => f.label).join(", "), "err");
    if (d.status === "submitted" && missingOf(d).length) return toast("לא ניתן לסמן כהוגש. חסר: " + missingOf(d).join(", "), "err");
    const data = {
      ...d, displayName: d.members.join(", ") || s.displayName || "", teamUid: s.teamUid || s.id,
      schoolId: s.schoolId, schoolName: s.schoolName || "", teacherUid: s.teacherUid || "",
      updatedAt: serverTimestamp(), editedBy: me.displayName || me.name || ""
    };
    if (s._noSub) data.createdAt = serverTimestamp();
    if (d.status === "submitted" && s.status !== "submitted") data.submittedAt = serverTimestamp();
    try {
      await tracked(setDoc(doc(db, "submissions", s.id), data, { merge: true }));
      logAction(me, "עריכת הגשה", data.displayName);
      toast("נשמר"); m.close(); after();
    } catch (e) { toast(errMsg(e), "err"); }
  };
}

export function returnSubmission(s, me, after) {
  const m = modal(`החזרה לתיקון – ${s.displayName}`, `
    <label>הערה לצוות (מה לתקן) <textarea id="rtNote">${esc(s.teacherNote || "")}</textarea></label>
    <button class="btn warn" id="rtSave">החזרה לתיקון</button>`);
  m.querySelector("#rtSave").onclick = async () => {
    try {
      await tracked(setDoc(doc(db, "submissions", s.id), {
        status: "returned", teacherNote: m.querySelector("#rtNote").value.trim(), returnedAt: serverTimestamp(), updatedAt: serverTimestamp()
      }, { merge: true }));
      logAction(me, "החזרת הגשה לתיקון", s.displayName);
      toast("ההגשה הוחזרה לצוות"); m.close(); after();
    } catch (e) { toast(errMsg(e), "err"); }
  };
}
