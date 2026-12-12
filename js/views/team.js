import { db, collection, query, orderBy, list, getOne, logAction } from "../firebase.js?v=20261210g";
import { sectionById, MIN_HIGHLIGHTS } from "../data.js?v=20261210g";
import { esc, $, toast, errMsg, confirmBox, nl2br, debounce } from "../ui.js?v=20261210g";
import {
  PARTS, sectionsFor, isUnits5, unitsLabel, statusOf, statusBadge, progressOf, partProgress, stageOf,
  makeSaver, renderSectionHtml, oldPortfolioHtml, bindSection, renderEpisodeHtml, bindEpisode,
  renderResearchHtml, bindResearch, summaryHtml, commentsHtml, researchTabs, fillOf, fillIcon, fillPanelHtml
} from "../portfolio.js?v=20261210g";

let ctx = null;

async function loadCtx(uid) {
  const project = await getOne("projects", uid);
  if (!project) throw new Error("לא נמצא פרויקט לצוות");
  const [eps, cards, comments, grades] = await Promise.all([
    list(collection(db, "projects", uid, "episodes")),
    list(collection(db, "projects", uid, "cards")),
    list(query(collection(db, "projects", uid, "comments"), orderBy("createdAt", "desc"))),
    list(collection(db, "projects", uid, "grades"))
  ]);
  const episodes = {};
  eps.forEach(e => { episodes[e.id] = e; });
  return { project, episodes, cards, comments, grades, readOnly: false, base: "#/s/research", summaryBase: "#/summary" };
}

export async function renderTeam(view, session, parts) {
  view.innerHTML = `<p class="muted">טוען את תיק ההפקה...</p>`;
  ctx = await loadCtx(session.user.uid);
  ctx.profile = session.profile;
  const [page, a] = parts;
  if (page === "s" && a) return sectionPage(view, a, parts[2]);
  if (page === "summary" && a) return summaryPage(view, +a);
  return dashboard(view);
}

// ---------------- דשבורד ----------------
function dashboard(view) {
  const p = ctx.project, u5 = isUnits5(p);
  const prog = progressOf(p);
  const secs = sectionsFor(u5);
  const returned = secs.filter(s => statusOf(p, s.id) === "returned");
  const name = stageOf(p, "main").data?.projectName;

  view.innerHTML = `
    <div class="dash-head">
      <div>
        <h1>${esc(name || "תיק ההפקה שלנו")}</h1>
        <p class="muted">${esc(p.displayName)} · ${esc(p.schoolName || "")} · ${esc(unitsLabel(p))}</p>
      </div>
      <div class="progress-ring" style="--p:${prog.pct}"><span>${prog.pct}%</span></div>
    </div>

    ${!stageOf(p, "main").data?.projectName ? `<div class="notice">התחילו במילוי <a href="#/s/main">העמוד הראשי</a>.</div>` : ""}
    ${!p.units ? `<div class="notice">המורה עדיין לא קבע אם הפרוייקט יוגש ל-3 או ל-5 יח"ל. עד אז מוצגים סעיפי 3 יח"ל.</div>` : ""}
    ${returned.length ? `<div class="notice warn">הוחזרו לתיקון: ${returned.map(s => `<a href="#/s/${s.id}">${esc(s.title)}</a>`).join(", ")}</div>` : ""}

    ${PARTS.map(part => {
      const ps = secs.filter(s => s.part === part.id);
      const pp = partProgress(p, part.id);
      return `<section class="part" style="--c:${part.color}">
        <div class="part-head"><h2>${esc(part.title)}</h2>${pp.total ? `<span class="muted">${pp.done}/${pp.total} הושלמו</span>` : ""}</div>
        <div class="sec-grid">${ps.map(s => secCard(s)).join("")}</div>
      </section>`;
    }).join("")}

    ${episodesTracker()}

    ${ctx.grades.length ? `<section class="card"><h2>ציונים ומשוב בוחנים</h2>${ctx.grades.map(g => `
      <div class="grade-box"><div class="row between"><b>${esc(g.examinerName || "בוחן")}</b><span class="score">${esc(g.total ?? "")}</span></div>
      ${g.feedback ? `<p>${nl2br(g.feedback)}</p>` : ""}</div>`).join("")}</section>` : ""}

    ${ctx.comments.length ? `<section class="card"><h2>הערות אחרונות</h2>${commentsHtml(ctx.comments.slice(0, 8))}</section>` : ""}`;
}

function secCard(s) {
  const p = ctx.project;
  let extra = "";
  if (s.episode) {
    const ep = ctx.episodes[s.id] || {};
    extra = `<div class="mini">${ep.spotifyName ? esc(ep.spotifyName) : ""}</div>`;
  }
  if (s.id === "research") extra = `<div class="mini">${ctx.cards.length} כרטיסי מידע</div>`;
  return `<a class="sec-card" href="#/s/${s.id}">
    <div class="sec-title">${esc(s.title)}${s.approval ? ` <span title="דורש אישור מורה">🔒</span>` : ""}</div>
    ${extra}
    ${(() => { const f = fillOf(s, ctx); return f ? `<span class="fill-line">${fillIcon(f)} מולאו ${f.done} מתוך ${f.total}</span>` : ""; })()}
    ${s.noStatus ? "" : statusBadge(statusOf(p, s.id))}
    ${s.optional ? `<span class="muted small">לא חובה</span>` : ""}
  </a>`;
}

function episodesTracker() {
  const p = ctx.project, max = isUnits5(p) ? 7 : 6;
  const rows = [];
  for (let n = 1; n <= max; n++) {
    const sid = (n <= 2 && !ctx.episodes[`y12ep${n}`]) ? `y11ep${n}` : `y12ep${n}`;
    const ep = ctx.episodes[sid] || {};
    const hi = ctx.cards.filter(c => +c.episode === n && c.highlight).length;
    const st = statusOf(p, sid);
    const cells = [
      ["נושא", !!ep.topic], ["תחקיר", hi >= MIN_HIGHLIGHTS], ["ליין-אפ", (ep.segments || []).some(s => s.text)],
      ["אושר", st === "approved"], ["הוקלט", !!ep.recorded], ["נערך", !!ep.edited], ["פורסם", !!ep.published || !!ep.link]
    ];
    rows.push(`<tr><td><a href="#/s/${sid}">פרק ${n}</a></td><td class="ep-name">${esc(ep.spotifyName || ep.topic || "")}</td>
      ${cells.map(([l, ok]) => `<td class="${ok ? "ok" : ""}" title="${l}">${ok ? "✓" : "·"}</td>`).join("")}</tr>`);
  }
  return `<section class="card"><h2>מעקב ההפקה של ${max} הפרקים</h2>
    <div class="table-wrap"><table class="tracker"><tr><th>פרק</th><th>שם</th><th>נושא</th><th>תחקיר ⭐</th><th>ליין-אפ</th><th>אושר</th><th>הוקלט</th><th>נערך</th><th>פורסם</th></tr>${rows.join("")}</table></div>
    <p class="muted small">פרקים 1–2 מוצגים מהפרוייקטון של י"א, אלא אם מילאתם את "פרק ראשון/שני – חדש" בי"ב.</p></section>`;
}

// ---------------- דף סעיף ----------------
function sectionPage(view, sid, sub) {
  const sec = sectionById(sid);
  if (!sec) { view.innerHTML = `<div class="card">הסעיף לא נמצא</div>`; return; }
  const saver = makeSaver(ctx);
  const p = ctx.project;

  const render = () => {
    const st = statusOf(p, sid);
    const note = stageOf(p, sid).teacherNote;
    let body;
    if (sec.episode) body = renderEpisodeHtml(sec, ctx);
    else if (sec.custom === "research") body = renderResearchHtml(ctx, sub !== undefined ? +sub : 0);
    else body = renderSectionHtml(sec, ctx);

    const secs = sectionsFor(isUnits5(p));
    const idx = secs.findIndex(s => s.id === sid);
    const prev = secs[idx - 1], next = secs[idx + 1];

    view.innerHTML = `
     <div class="with-panel">
      <button type="button" class="fp-toggle no-print" onclick="this.classList.toggle('open');document.getElementById('fillPanel').classList.toggle('open')">📋 מצב מילוי הסעיפים</button>
      <aside class="fill-panel" id="fillPanel">${fillPanelHtml(ctx, sid, id => "#/s/" + id)}</aside>
      <div class="panel-main">
        ${sid === "main" ? oldPortfolioHtml() : ""}
      <nav class="crumbs"><a href="#/">תיק ההפקה</a> › <span>${esc(PARTS.find(x => x.id === sec.part)?.title || "")}</span></nav>
      <div class="sec-head">
        <h1>${esc(sec.title)}</h1>
        <div class="row">${sec.noStatus ? "" : statusBadge(st)}</div>
      </div>
      ${st === "returned" && note ? `<div class="notice warn"><b>הערת המורה:</b> ${nl2br(note)}</div>` : ""}
      ${st === "approved" && note ? `<div class="notice ok"><b>הערת המורה:</b> ${nl2br(note)}</div>` : ""}
      <div class="sec-body">${body}</div>
      ${commentsHtml(ctx.comments, sid) ? `<div class="card"><h3>הערות</h3>${commentsHtml(ctx.comments, sid)}</div>` : ""}
      <div class="sec-actions">
        ${sec.noStatus ? "" : actionButtons(sec, st)}
      </div>
      <div class="row between pager">
        ${prev ? `<a class="btn ghost" href="#/s/${prev.id}">→ ${esc(prev.title)}</a>` : "<span></span>"}
        ${next ? `<a class="btn ghost" href="#/s/${next.id}">${esc(next.title)} ←</a>` : "<span></span>"}
      </div>
      </div></div>`;

    const root = $(".sec-body", view);
    ctx.onChange = debounce(() => { const fp = $("#fillPanel"); if (fp) fp.innerHTML = fillPanelHtml(ctx, sid, id => "#/s/" + id); }, 400);
    if (sec.episode) bindEpisode(root, sec, ctx, saver, render);
    else if (sec.custom === "research") bindResearch(root, ctx, sub !== undefined ? +sub : 0, saver, render);
    else bindSection(root, sec, ctx, saver, render);

    const act = $("[data-act]", view);
    $$act(view).forEach(b => b.onclick = async () => {
      const a = b.dataset.act;
      try {
        if (a === "submit") {
          if (!(await confirmBox("להגיש את הסעיף לאישור המורה?"))) return;
          await saver.status(sid, "submitted");
          logAction(ctx.profile, "הגשה לאישור", sec.title);
          toast("הוגש לאישור המורה");
        } else if (a === "done") {
          await saver.status(sid, "done");
          toast("הסעיף סומן כהושלם");
        } else if (a === "reopen") {
          await saver.status(sid, "progress");
        }
        render();
      } catch (e) { toast(errMsg(e), "err"); }
    });
  };
  render();
}

const $$act = v => Array.from(v.querySelectorAll("[data-act]"));

function actionButtons(sec, st) {
  if (sec.approval) {
    if (st === "submitted") return `<span class="muted">ממתין לאישור המורה</span>`;
    if (st === "approved") return `<span class="muted">אושר ✓ (אפשר להמשיך לעדכן)</span>`;
    return `<button class="btn" data-act="submit">📤 הגשה לאישור המורה</button>`;
  }
  if (st === "done") return `<button class="btn ghost" data-act="reopen">פתיחה מחדש</button>`;
  return `<button class="btn" data-act="done">✓ סימון הסעיף כהושלם</button>`;
}

// ---------------- דף סיכום תחקיר ----------------
function summaryPage(view, n) {
  view.innerHTML = `
    <nav class="crumbs no-print"><a href="#/">תיק ההפקה</a> › <a href="#/s/research/${n}">תחקיר פרק ${n}</a> › סיכום</nav>
    <div class="row no-print">
      <button class="btn" onclick="window.print()">🖨 הדפסה / שמירה כ-PDF</button>
      <button class="btn ghost" id="copySum">📋 העתקת הסיכום</button>
      ${researchTabs(ctx).filter(x => x > 0).map(x => `<a class="btn ghost sm ${x === n ? "on" : ""}" href="#/summary/${x}">פרק ${x}</a>`).join("")}
    </div>
    ${summaryHtml(ctx, n)}`;
  $("#copySum").onclick = async () => {
    try { await navigator.clipboard.writeText($(".summary-page").innerText); toast("הסיכום הועתק"); }
    catch { toast("ההעתקה נכשלה", "err"); }
  };
}
