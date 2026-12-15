// ===== דשבורד בוחן: כל הפרויקטים שהוגשו בבתי הספר שהמנהל שייך אליו, משוב וציון =====
import { db, collection, query, where, list, getOne, doc, setDoc, serverTimestamp, logAction } from "../../js/firebase.js?v=20261210g";
import { esc, nl2br, $, toast, errMsg, modal, fmtDate, tracked, spotifyEmbed } from "../../js/ui.js?v=20261210g";
import { examSchoolsOf } from "../../js/roles.js?v=20261210g";
import { unitsPill, byUnits, linkCell, sortByName, bindFilters } from "../common.js?v=20261210g";
import { staffTabs } from "./teacher.js?v=20261210g";

export async function renderExaminer(view, session) {
  const me = session.profile;
  const schoolIds = examSchoolsOf(me);
  view.innerHTML = `<p class="muted">טוען...</p>`;
  if (!schoolIds.length) {
    view.innerHTML = `${staffTabs(me, "exam")}<div class="card narrow"><h2>שלום ${esc(me.displayName)}</h2>
      <p>עדיין לא שויכו אליך בתי ספר. המנהל ישייך אותך לבתי הספר שבהם תבחן/י.</p></div>`;
    return;
  }
  const [schools, perSchool] = await Promise.all([
    list(collection(db, "schools")),
    Promise.all(schoolIds.map(sid => list(query(collection(db, "submissions"), where("schoolId", "==", sid)))))
  ]);
  const subs = perSchool.flat().filter(s => s.status === "submitted").sort(sortByName);
  const reviews = await Promise.all(subs.map(s => getOne("submissions", s.id, "reviews", me.id).catch(() => null)));
  const revOf = Object.fromEntries(subs.map((s, i) => [s.id, reviews[i]]));
  const done = subs.filter(s => revOf[s.id]).length;
  const sName = id => schools.find(s => s.id === id)?.name || id;

  view.innerHTML = `
    ${staffTabs(me, "exam")}
    <div class="dash-head"><div><h1>שלום ${esc(me.displayName)}</h1>
      <p class="muted">דשבורד בוחן · ${esc(schoolIds.map(sName).join(", "))}</p></div></div>
    <div class="stats">
      <div class="stat"><b>${subs.length}</b><span>פרויקטים שהוגשו</span></div>
      <div class="stat"><b>${done}</b><span>נבדקו</span></div>
      <div class="stat ${subs.length - done ? "alert" : ""}"><b>${subs.length - done}</b><span>ממתינים לבדיקה</span></div>
    </div>
    <div class="card"><div class="row wrap">
      <input id="xFilter" placeholder="חיפוש לפי תלמיד, פרויקט או נושא">
      ${schoolIds.length > 1 ? `<select id="xSchool"><option value="">כל בתי הספר</option>${schoolIds.map(id => `<option value="${esc(id)}">${esc(sName(id))}</option>`).join("")}</select>` : ""}
      <select id="xUnits"><option value="">כל הרמות</option><option value="5">5 יח"ל</option><option value="3">3 יח"ל</option></select>
      <select id="xState"><option value="">הכל</option><option value="open">ממתינים לבדיקה</option><option value="done">נבדקו</option></select>
    </div></div>
    <div id="xList">${subs.length ? byUnits(subs).map(([u, l]) => `<div class="card" data-group>
      <div class="units-head">${unitsPill(u)} <span class="muted">${l.length} פרויקטים</span></div>
      <div class="table-wrap"><table class="grid">
        <tr><th>תלמידים</th><th>בית ספר</th><th>פרויקט</th><th>נושא</th><th>קישורים</th><th>הציון שלי</th><th></th></tr>
        ${l.map(s => {
          const r = revOf[s.id];
          return `<tr data-text="${esc([s.displayName, s.projectName, s.topic].join(" ").toLowerCase())}" data-school="${esc(s.schoolId)}"
              data-units="${esc(String(s.units))}" data-state="${r ? "done" : "open"}">
            <td><b>${esc(s.displayName)}</b></td><td>${esc(s.schoolName || sName(s.schoolId))}</td>
            <td>${esc(s.projectName)}</td><td class="small">${esc(s.topic)}</td><td>${linkCell(s)}</td>
            <td>${r ? `<span class="score">${esc(r.score)}</span>` : "—"}</td>
            <td><button class="btn sm" data-rev="${esc(s.id)}">${r ? "עדכון משוב" : "משוב וציון"}</button></td></tr>`;
        }).join("")}</table></div></div>`).join("") : `<div class="card muted">עדיין לא הוגשו פרויקטים בבתי הספר שלך.</div>`}</div>`;

  bindFilters($("#xList"), { text: $("#xFilter"), school: $("#xSchool"), units: $("#xUnits"), state: $("#xState") });
  view.querySelectorAll("[data-rev]").forEach(b => b.onclick = () => {
    const s = subs.find(x => x.id === b.dataset.rev);
    reviewModal(s, revOf[s.id], me, () => renderExaminer(view, session));
  });
}

/** פרטי הפרויקט – משותף לבוחן ולמנהל */
export function submissionDetails(s) {
  const emb = spotifyEmbed(s.spotifyUrl);
  return `<p>${unitsPill(s.units)} · ${esc(s.schoolName || "")}</p>
    <p><b>תלמידים:</b> ${esc((s.members || []).join(", "))}</p>
    <p><b>שם הפרויקט:</b> ${esc(s.projectName)}</p>
    <p><b>נושא:</b> ${nl2br(s.topic)}</p>
    <p>${linkCell(s)}</p>
    ${emb ? `<iframe src="${esc(emb)}" width="100%" height="152" frameborder="0" allow="encrypted-media" loading="lazy" style="border-radius:12px"></iframe>` : ""}`;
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
