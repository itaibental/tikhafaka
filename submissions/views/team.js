// ===== צוות תלמידים: טופס ההגשה =====
import { db, doc, setDoc, serverTimestamp, getOne, logAction } from "../../js/firebase.js?v=20261215a";
import { esc, $, toast, errMsg, tracked, spotifyEmbed, fmtDate, confirmBox } from "../../js/ui.js?v=20261215a";
import { isFullName, cleanName } from "../../js/teams.js?v=20261215a";
import { FIELDS, statusBadge, missingOf, isUrl } from "../common.js?v=20261215a";

export async function renderTeam(view, session) {
  const me = session.profile;
  view.innerHTML = `<p class="muted">טוען...</p>`;
  const [sub, proj] = await Promise.all([
    getOne("submissions", me.id).catch(() => null),
    getOne("projects", me.id).catch(() => null)
  ]);
  const main = proj?.stages?.main?.data || {};
  // ברירת מחדל: פרטים שכבר הוזנו בתיק ההפקה הדיגיטלי
  const s = sub || {
    members: me.members || proj?.members || [], units: proj?.units || "",
    projectName: main.projectName || "", topic: main.projectDescription || "", portfolioUrl: "", spotifyUrl: "", status: "draft"
  };
  const locked = s.status === "submitted";

  view.innerHTML = `
    <div class="dash-head"><div><h1>הגשת הפרויקט</h1>
      <p class="muted">${esc(me.schoolName || "")} · ${statusBadge(s)} ${s.submittedAt ? `<span class="small">הוגש ב-${esc(fmtDate(s.submittedAt))}</span>` : ""}</p></div></div>
    ${s.status === "returned" ? `<div class="notice warn"><b>המורה החזיר/ה את ההגשה לתיקון.</b>${s.teacherNote ? `<br>${esc(s.teacherNote)}` : ""}</div>` : ""}
    ${locked ? `<div class="notice ok">ההגשה נקלטה. אם צריך לתקן משהו, פנו למורה כדי שיחזיר/תחזיר אותה לתיקון.</div>` : ""}
    <div class="card sub-form">
      <h2>חברי הצוות</h2>
      <div class="two">${[0, 1, 2].map(i => `<label>שם מלא – תלמיד/ה ${i + 1}${i ? " (לא חובה)" : ""}
        <input data-member="${i}" maxlength="60" value="${esc((s.members || [])[i] || "")}" ${locked ? "disabled" : ""} placeholder="שם פרטי ושם משפחה"></label>`).join("")}</div>
      <h2>רמת הפרויקט</h2>
      <div class="units-choice">
        ${["5", "3"].map(u => `<label><input type="radio" name="units" value="${u}" ${String(s.units) === u ? "checked" : ""} ${locked ? "disabled" : ""}> ${u} יח"ל</label>`).join("")}
      </div>
      <h2>פרטי הפרויקט</h2>
      ${FIELDS.map(f => `<label>${esc(f.label)}
        ${f.key === "topic"
          ? `<textarea data-f="${f.key}" maxlength="600" ${locked ? "disabled" : ""}>${esc(s[f.key] || "")}</textarea>`
          : `<input data-f="${f.key}" ${f.url ? `type="url" dir="ltr" placeholder="https://..."` : `maxlength="120"`} value="${esc(s[f.key] || "")}" ${locked ? "disabled" : ""}>`}
        ${f.key === "portfolioUrl" ? `<span class="help">ודאו שההרשאה בקישור מאפשרת צפייה לכל מי שיש לו את הקישור.</span>` : ""}
        ${f.key === "spotifyUrl" ? `<span class="help">קישור לפודקאסט או לפרק בספוטיפיי.</span>` : ""}</label>`).join("")}
      <div id="spPrev"></div>
      ${locked ? "" : `<div class="row wrap end">
        <button class="btn ghost" id="saveDraft">שמירה</button>
        <button class="btn" id="submitBtn">✔ הגשה</button></div>`}
    </div>`;

  const preview = () => {
    const url = view.querySelector('[data-f="spotifyUrl"]').value;
    const emb = spotifyEmbed(url);
    $("#spPrev").innerHTML = emb ? `<iframe src="${esc(emb)}" width="100%" height="152" frameborder="0" allow="encrypted-media" loading="lazy" style="border-radius:12px"></iframe>` : "";
  };
  view.querySelector('[data-f="spotifyUrl"]').addEventListener("input", preview);
  preview();
  if (locked) return;

  const read = () => {
    const d = {
      members: [...view.querySelectorAll("[data-member]")].map(i => cleanName(i.value)).filter(Boolean),
      units: view.querySelector('input[name="units"]:checked')?.value || ""
    };
    FIELDS.forEach(f => { d[f.key] = view.querySelector(`[data-f="${f.key}"]`).value.trim(); });
    return d;
  };

  const save = async status => {
    const d = read();
    if (d.members.some(m => !isFullName(m))) return toast("כתבו שם מלא – שם פרטי ושם משפחה – לכל תלמיד/ה", "err");
    if (status === "submitted") {
      const miss = missingOf(d);
      if (miss.length) return toast("חסר: " + miss.join(", "), "err");
      if (!(await confirmBox("להגיש את הפרויקט? אחרי ההגשה אפשר לתקן רק אם המורה יחזיר/תחזיר את ההגשה."))) return;
    } else {
      const bad = FIELDS.filter(f => f.url && d[f.key] && !isUrl(d[f.key]));
      if (bad.length) return toast("קישור לא תקין: " + bad.map(f => f.label).join(", "), "err");
    }
    const data = {
      ...d, teamUid: me.id, displayName: d.members.join(", "),
      schoolId: me.schoolId, schoolName: me.schoolName || "", teacherUid: me.teacherUid || "",
      status: status || (s.status === "returned" ? "returned" : "draft"), updatedAt: serverTimestamp()
    };
    if (!sub) data.createdAt = serverTimestamp();
    if (status === "submitted") data.submittedAt = serverTimestamp();
    const write = () => setDoc(doc(db, "submissions", me.id), data, { merge: true });
    try {
      await tracked(write, write);
      if (status === "submitted") { logAction(me, "הגשת פרויקט", d.projectName); toast("הפרויקט הוגש!"); renderTeam(view, session); }
      else toast("נשמר");
    } catch (e) { toast(errMsg(e), "err"); }
  };
  $("#saveDraft").onclick = () => save(null);
  $("#submitBtn").onclick = () => save("submitted");
}
