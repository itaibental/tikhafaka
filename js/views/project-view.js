import {
  db, doc, setDoc, addDoc, collection, query, orderBy, list, getOne, serverTimestamp, updateDoc, logAction
} from "../firebase.js?v=20261210g";
import { sectionById, RUBRIC, COMPONENTS, MIN_HIGHLIGHTS } from "../data.js?v=20261210g";
import { esc, $, $$, toast, errMsg, nl2br, modal, fmtDate } from "../ui.js?v=20261210g";
import {
  PARTS, sectionsFor, isUnits5, unitsLabel, statusOf, statusBadge, progressOf, stageOf, dataOf,
  renderSectionHtml, progressScaleHtml, oldPortfolioHtml, renderEpisodeHtml, renderResearchHtml, summaryHtml, commentsHtml, makeSaver, fillPanelHtml
} from "../portfolio.js?v=20261210g";
import { openTeamPasswordModal } from "./admin.js?v=20261210g";
import { canExamine, examSchoolsOf } from "../roles.js?v=20261210g";

export async function renderProjectView(view, session, tid) {
  const parts = location.hash.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean); // view/tid/...
  const [, , mode, a, b] = parts;
  const me = session.profile;
  let role = me.role;
  view.innerHTML = `<p class="muted">טוען את תיק ההפקה...</p>`;

  const project = await getOne("projects", tid);
  if (!project) { view.innerHTML = `<div class="card">הפרויקט לא נמצא או שאין הרשאה לצפות בו.</div>`; return; }
  const [eps, cards, comments, grades] = await Promise.all([
    list(collection(db, "projects", tid, "episodes")),
    list(collection(db, "projects", tid, "cards")),
    list(query(collection(db, "projects", tid, "comments"), orderBy("createdAt", "desc"))),
    list(collection(db, "projects", tid, "grades"))
  ]);
  // מורה של בית הספר של הצוות, לעומת מורה שצופה בפרויקט של בית ספר אחר כבוחן
  const isOwnTeacher = role === "teacher" && (me.schoolIds || []).includes(project.schoolId);
  if (role === "teacher" && !isOwnTeacher) role = "examiner"; // מורה-בוחן שצופה בפרויקט של מורה אחר
  const showGrade = role === "admin" || (canExamine(me) && examSchoolsOf(me).includes(project.schoolId));
  const episodes = {}; eps.forEach(e => { episodes[e.id] = e; });
  let secret = null;
  if (role === "teacher" || role === "admin") secret = await getOne("secrets", tid).catch(() => null);

  const ctx = {
    project, episodes, cards, comments, grades, readOnly: true, profile: session.profile, viewRole: role,
    base: `#/view/${tid}/sec/research`, summaryBase: `#/view/${tid}/summary`
  };
  const u5 = isUnits5(project);
  const secs = sectionsFor(u5);
  const prog = progressOf(project);
  const backHref = role === "admin" ? "#/admin/projects" : (me.role === "teacher" && role === "examiner") ? "#/exam" : "#/";

  const nav = fillPanelHtml(ctx, mode === "sec" ? a : "", id => `#/view/${tid}/sec/${id}`);

  let main;
  if (mode === "sec" && a) main = sectionView(ctx, a, b);
  else if (mode === "summary" && a) main = `<div class="row no-print"><button class="btn" onclick="window.print()">🖨 הדפסה</button></div>${summaryHtml(ctx, +a)}`;
  else main = overview(ctx, role, showGrade);

  view.innerHTML = `
    <nav class="crumbs no-print"><a href="${backHref}">חזרה לדשבורד</a> › <a href="#/view/${tid}">${esc(project.displayName)}</a></nav>
    <div class="dash-head no-print">
      <div><h1>${esc(dataOf(project, "main").projectName || "תיק הפקה")}</h1>
        <p class="muted">${esc(project.displayName)} · ${esc(project.schoolName || "")} · ${(role === "teacher" || role === "admin")
          ? `<select id="unitsSel" class="inline-select" title="היקף הבחינה"><option value="">היקף טרם נקבע</option><option value="3" ${Number(project.units) === 3 ? "selected" : ""}>3 יח"ל</option><option value="5" ${Number(project.units) === 5 ? "selected" : ""}>5 יח"ל</option></select>`
          : esc(unitsLabel(project))}</p>
        ${secret ? `<p class="pw-line">🔑 סיסמת הצוות: <code>${esc(secret.password)}</code>
          ${role === "admin" ? `<button class="btn ghost sm" id="resetPw">איפוס סיסמה</button>` : ""}</p>` : ""}
      </div>
      <div class="progress-ring" style="--p:${prog.pct}"><span>${prog.pct}%</span></div>
    </div>
    ${progressScaleHtml(ctx)}
    <div class="viewer">
      <aside class="viewer-nav fill-panel no-print"><a class="fp-item ${!mode ? "active" : ""}" href="#/view/${tid}">🏠 סקירה כללית${showGrade ? " וציון" : ""}</a>${nav}</aside>
      <div class="viewer-main">${main}</div>
    </div>`;

  const us = $("#unitsSel");
  if (us) us.onchange = async () => {
    try {
      await updateDoc(doc(db, "projects", tid), { units: us.value ? Number(us.value) : null, updatedAt: serverTimestamp() });
      logAction(session.profile, "קביעת היקף יח\"ל", `${project.displayName} – ${us.value || "לא נקבע"}`);
      toast("היקף הבחינה עודכן");
      renderProjectView(view, session, tid);
    } catch (e) { toast(errMsg(e), "err"); }
  };
  const rp = $("#resetPw");
  if (rp) rp.onclick = () => openTeamPasswordModal({ id: tid, displayName: project.displayName }, () => renderProjectView(view, session, tid));

  bindStaffActions(view, ctx, session, () => renderProjectView(view, session, tid));
}

function sectionView(ctx, sid, sub) {
  const sec = sectionById(sid);
  if (!sec) return `<div class="card">הסעיף לא נמצא</div>`;
  const p = ctx.project, st = statusOf(p, sid);
  const note = stageOf(p, sid).teacherNote;
  let body;
  if (sec.episode) body = renderEpisodeHtml(sec, ctx);
  else if (sec.custom === "research") body = renderResearchHtml(ctx, sub !== undefined ? +sub : 0);
  else body = renderSectionHtml(sec, ctx);
  const role = ctx.viewRole || ctx.profile.role;
  const canApprove = sec.approval && (role === "teacher" || role === "admin");

  return `${sid === "main" ? oldPortfolioHtml() : ""}
    <div class="sec-head"><h2>${esc(sec.title)}</h2>${sec.noStatus ? "" : statusBadge(st)}</div>
    ${note ? `<div class="notice"><b>הערת אישור אחרונה:</b> ${nl2br(note)}</div>` : ""}
    ${canApprove ? `<div class="staff-panel no-print">
      <b>אישור הסעיף</b>
      <textarea id="apNote" rows="2" placeholder="הערה לצוות (לא חובה בעת אישור, מומלץ בעת החזרה)"></textarea>
      <div class="row"><button class="btn" data-ap="approved" data-sid="${sid}">✓ אישור</button>
      <button class="btn warn" data-ap="returned" data-sid="${sid}">↩ החזרה לתיקון</button></div>
    </div>` : ""}
    <div class="sec-body">${body}</div>
    <div class="card no-print"><h3>הערות לסעיף</h3>
      ${commentsHtml(ctx.comments, sid) || `<p class="muted">אין הערות.</p>`}
      <textarea id="cmText" rows="3" placeholder="כתבו הערה לצוות על הסעיף הזה"></textarea>
      <button class="btn" data-comment="${sid}" data-title="${esc(sec.title)}">הוספת הערה</button>
    </div>`;
}

function overview(ctx, role, showGrade) {
  const p = ctx.project, u5 = isUnits5(p);
  const secs = sectionsFor(u5).filter(s => !s.noStatus);
  const pending = secs.filter(s => statusOf(p, s.id) === "submitted");
  const max = u5 ? 7 : 6;
  const epRows = [];
  for (let n = 1; n <= max; n++) {
    const sid = (n <= 2 && !ctx.episodes[`y12ep${n}`]) ? `y11ep${n}` : `y12ep${n}`;
    const ep = ctx.episodes[sid] || {};
    const hi = ctx.cards.filter(c => +c.episode === n && c.highlight).length;
    epRows.push(`<tr><td><a href="#/view/${p.teamUid}/sec/${sid}">פרק ${n}</a></td><td>${esc(ep.spotifyName || ep.topic || "")}</td>
      <td>${hi}/${MIN_HIGHLIGHTS}</td><td>${statusBadge(statusOf(p, sid))}</td>
      <td>${ep.link ? `<a href="${esc(ep.link)}" target="_blank" rel="noopener">🎧 האזנה</a>` : "—"}</td></tr>`);
  }
  const myGrade = ctx.grades.find(g => g.id === ctx.profile.id);

  return `
    ${pending.length ? `<div class="notice">ממתינים לאישור: ${pending.map(s => `<a href="#/view/${p.teamUid}/sec/${s.id}">${esc(s.title)}</a>`).join(", ")}</div>` : ""}
    <div class="card"><h3>פרקים</h3><div class="table-wrap"><table class="grid">
      <tr><th>פרק</th><th>שם</th><th>⭐ פרטי מידע</th><th>סטטוס</th><th>ספוטיפיי</th></tr>${epRows.join("")}</table></div>
      ${dataOf(p, "main").spotifyShow ? `<p>🎙 עמוד הפודקאסט: <a href="${esc(dataOf(p, "main").spotifyShow)}" target="_blank" rel="noopener">${esc(dataOf(p, "main").spotifyShow)}</a></p>` : ""}
    </div>

    <div class="card"><h3>ציונים ומשוב בוחנים</h3>
      ${ctx.grades.length ? ctx.grades.map(g => `<div class="grade-box">
        <div class="row between"><b>${esc(g.examinerName || "")}</b><span class="score">${esc(g.total ?? "")}</span></div>
        <div class="muted small">${fmtDate(g.updatedAt)}</div>
        ${g.feedback ? `<p>${nl2br(g.feedback)}</p>` : ""}</div>`).join("") : `<p class="muted">טרם ניתן ציון.</p>`}
    </div>

    ${showGrade ? gradeForm(myGrade) : ""}

    <div class="card"><h3>כל ההערות</h3>${commentsHtml(ctx.comments) || `<p class="muted">אין הערות.</p>`}
      <textarea id="cmText" rows="3" placeholder="הערה כללית לצוות"></textarea>
      <button class="btn" data-comment="" data-title="כללי">הוספת הערה</button></div>`;
}

function gradeForm(g) {
  g = g || { scores: {} };
  return `<div class="card no-print" id="gradeCard"><h3>הערכה לפי מרכיבי הפרויקט</h3>
    <p class="muted small">כל מרכיב מוערך בין 0 ל-10. הציון הסופי מחושב ל-100.</p>
    <table class="grid rubric">
      ${RUBRIC.map((r, i) => `<tr><td><b>${esc(r.label)}</b><div class="help">${esc(COMPONENTS[i].desc)}</div></td>
        <td><input type="number" min="0" max="${r.max}" step="0.5" data-score="${r.key}" value="${esc(g.scores?.[r.key] ?? "")}"></td></tr>`).join("")}
      <tr><td><b>ציון סופי</b></td><td><b id="gTotal">${esc(g.total ?? 0)}</b></td></tr>
    </table>
    <label>משוב כתוב לצוות<textarea id="gFeedback" rows="5">${esc(g.feedback || "")}</textarea></label>
    <button class="btn" id="gSave">שמירת ציון ומשוב</button></div>`;
}

function calcTotal(root) {
  let sum = 0, max = 0;
  RUBRIC.forEach(r => { const v = parseFloat($(`[data-score="${r.key}"]`, root)?.value); if (!isNaN(v)) sum += Math.min(Math.max(v, 0), r.max); max += r.max; });
  return Math.round(sum * 100 / max);
}

function bindStaffActions(view, ctx, session, reload) {
  const p = ctx.project, prof = session.profile;
  // אישור / החזרה
  $$("[data-ap]", view).forEach(btn => btn.onclick = async () => {
    const st = btn.dataset.ap, sid = btn.dataset.sid;
    const note = $("#apNote", view).value.trim();
    try {
      const saver = makeSaver(ctx);
      await saver.status(sid, st, { teacherNote: note, reviewedBy: prof.displayName || prof.name || "" });
      logAction(prof, st === "approved" ? "אישור סעיף" : "החזרת סעיף לתיקון", `${p.displayName} – ${sectionById(sid)?.title}`);
      toast(st === "approved" ? "הסעיף אושר" : "הסעיף הוחזר לתיקון");
      reload();
    } catch (e) { toast(errMsg(e), "err"); }
  });
  // הערות
  $$("[data-comment]", view).forEach(btn => btn.onclick = async () => {
    const text = $("#cmText", view).value.trim();
    if (!text) return;
    try {
      await addDoc(collection(db, "projects", p.teamUid, "comments"), {
        text, sectionId: btn.dataset.comment || "", sectionTitle: btn.dataset.title || "",
        authorUid: prof.id, authorName: prof.displayName || prof.name || "", role: prof.role, createdAt: serverTimestamp()
      });
      logAction(prof, "הערה", p.displayName);
      toast("ההערה נוספה");
      reload();
    } catch (e) { toast(errMsg(e), "err"); }
  });
  // ציון
  const gc = $("#gradeCard", view);
  if (gc) {
    $$("[data-score]", gc).forEach(i => i.addEventListener("input", () => { $("#gTotal", gc).textContent = calcTotal(gc); }));
    $("#gSave", gc).onclick = async () => {
      const scores = {};
      RUBRIC.forEach(r => { const v = parseFloat($(`[data-score="${r.key}"]`, gc).value); if (!isNaN(v)) scores[r.key] = Math.min(Math.max(v, 0), r.max); });
      try {
        await setDoc(doc(db, "projects", p.teamUid, "grades", prof.id), {
          scores, total: calcTotal(gc), feedback: $("#gFeedback", gc).value.trim(),
          examinerUid: prof.id, examinerName: prof.displayName || prof.name || "", updatedAt: serverTimestamp()
        });
        logAction(prof, "מתן ציון", p.displayName);
        toast("הציון נשמר");
        reload();
      } catch (e) { toast(errMsg(e), "err"); }
    };
  }
}
