// ===== רינדור תיק ההפקה – משותף לתלמידים (עריכה) ולצוות החינוכי (צפייה) =====
import {
  db, doc, updateDoc, setDoc, addDoc, deleteDoc, collection, serverTimestamp
} from "./firebase.js?v=20261210g";
import {
  PARTS, SECTIONS, sectionsFor, COMPONENTS, EPISODE_FIELDS, SEGMENT_TYPES, INSERT_KINDS,
  defaultSegments, CARD_KINDS, USE_IN, GUIDE_POINTS, SUMMARY_GROUPS, MIN_HIGHLIGHTS, uid
} from "./data.js?v=20261210g";
import { OLD_PORTFOLIO_URL } from "./config.js?v=20261210g";
import { esc, nl2br, $, $$, toast, debounce, errMsg, spotifyEmbed, confirmBox, fmtDate, tracked } from "./ui.js?v=20261210g";

export const STATUS = {
  todo: { label: "טרם התחיל", cls: "st-todo" },
  progress: { label: "בעבודה", cls: "st-progress" },
  done: { label: "הושלם", cls: "st-done" },
  submitted: { label: "הוגש לאישור", cls: "st-submitted" },
  approved: { label: "אושר", cls: "st-approved" },
  returned: { label: "הוחזר לתיקון", cls: "st-returned" }
};

/** היקף הבחינה נקבע על ידי המורה (שדה units בפרויקט: 3 או 5) */
export const isUnits5 = p => Number(p?.units) === 5;
export const unitsLabel = p => p?.units ? `${p.units} יח"ל` : "היקף טרם נקבע";
export const stageOf = (p, sid) => (p.stages && p.stages[sid]) || {};
export const dataOf = (p, sid) => stageOf(p, sid).data || {};
export const statusOf = (p, sid) => stageOf(p, sid).status || "todo";

export function statusBadge(st) {
  const s = STATUS[st] || STATUS.todo;
  return `<span class="status ${s.cls}">${s.label}</span>`;
}

export function progressOf(p) {
  const secs = sectionsFor(isUnits5(p)).filter(s => !s.noStatus && !s.optional);
  const done = secs.filter(s => ["done", "approved"].includes(statusOf(p, s.id))).length;
  return { done, total: secs.length, pct: secs.length ? Math.round(done * 100 / secs.length) : 0 };
}

export function partProgress(p, partId) {
  const secs = sectionsFor(isUnits5(p)).filter(s => s.part === partId && !s.noStatus && !s.optional);
  const done = secs.filter(s => ["done", "approved"].includes(statusOf(p, s.id))).length;
  return { done, total: secs.length };
}

export function pendingApprovals(p) {
  return SECTIONS.filter(s => statusOf(p, s.id) === "submitted");
}

// =========================================================
// שמירה
// =========================================================
/** מתזמן כתיבה מאוחדת לשרת, עם מחוון שמירה וניסיון חוזר בשגיאה */
function batchWriter(write, onChange) {
  let pending = {}, deferred = null, timer = null;
  const run = async () => {
    timer = null;
    const upd = pending, d = deferred;
    pending = {}; deferred = null;
    try { await write(upd); d.resolve(); }
    catch (e) {
      pending = { ...upd, ...pending }; // שומרים את השינויים לניסיון חוזר
      d.reject(e);
      toast("השמירה נכשלה: " + errMsg(e), "err");
    }
  };
  const schedule = () => {
    if (!deferred) {
      let res, rej;
      const pr = new Promise((a, b) => { res = a; rej = b; });
      deferred = { resolve: res, reject: rej };
      tracked(pr, () => { add({}); }).catch(() => {});
    }
    clearTimeout(timer);
    timer = setTimeout(run, 600);
  };
  const add = upd => { Object.assign(pending, upd); schedule(); onChange && onChange(); };
  return add;
}

export function makeSaver(ctx) {
  const projRef = doc(db, "projects", ctx.project.teamUid);
  const writeProject = batchWriter(upd => updateDoc(projRef, { ...upd, updatedAt: serverTimestamp() }), () => ctx.onChange && ctx.onChange());
  const epWriters = {};

  const markProgress = (sid, upd) => {
    ctx.project.stages = ctx.project.stages || {};
    const st = ctx.project.stages[sid] = ctx.project.stages[sid] || {};
    if (!st.status || st.status === "todo") { st.status = "progress"; upd[`stages.${sid}.status`] = "progress"; }
    return st;
  };

  return {
    /** שמירת ערך בשדה של סעיף */
    field(sid, key, value) {
      const upd = { [`stages.${sid}.data.${key}`]: value };
      const st = markProgress(sid, upd);
      st.data = st.data || {};
      st.data[key] = value;
      writeProject(upd);
    },
    async status(sid, status, extra = {}) {
      ctx.project.stages = ctx.project.stages || {};
      const st = ctx.project.stages[sid] = ctx.project.stages[sid] || {};
      const upd = { [`stages.${sid}.status`]: status, [`stages.${sid}.statusAt`]: serverTimestamp(), updatedAt: serverTimestamp() };
      Object.entries(extra).forEach(([k, v]) => { upd[`stages.${sid}.${k}`] = v; });
      await tracked(updateDoc(projRef, upd));
      st.status = status;
      Object.assign(st, extra);
      ctx.onChange && ctx.onChange();
    },
    /** שמירת שדות בעמוד פרק */
    episode(sid, key, value) {
      ctx.episodes[sid] = ctx.episodes[sid] || {};
      ctx.episodes[sid][key] = value;
      if (!epWriters[sid]) epWriters[sid] = batchWriter(
        upd => setDoc(doc(db, "projects", ctx.project.teamUid, "episodes", sid), { ...upd, updatedAt: serverTimestamp() }, { merge: true }),
        () => ctx.onChange && ctx.onChange());
      epWriters[sid]({ [key]: value });
      const upd = {};
      markProgress(sid, upd);
      if (Object.keys(upd).length) writeProject(upd);
    }
  };
}

// =========================================================
// רכיבי שדות
// =========================================================
function fieldHtml(f, value, ro, dataAttr) {
  const v = value ?? "";
  const label = `${esc(f.label)}${f.added ? ` <span class="tag-added" title="שאלה מנחה שנוספה">+</span>` : ""}`;
  const help = f.help ? `<div class="help">${esc(f.help)}</div>` : "";
  const guide = f.guide ? `<details class="guide"><summary>שאלות מנחות</summary><p>${esc(f.guide)}</p></details>` : "";
  if (ro) {
    let shown;
    if (!v) shown = `<span class="empty">לא מולא</span>`;
    else if (f.type === "url") shown = linkify(v);
    else shown = linkifyText(v);
    return `<div class="field ro"><div class="lbl">${label}</div>${help}<div class="ro-value">${shown}</div></div>`;
  }
  let input;
  if (f.type === "textarea") input = `<textarea ${dataAttr} rows="${f.rows || 4}" placeholder="${esc(f.placeholder || "")}">${esc(v)}</textarea>`;
  else if (f.type === "select") input = `<select ${dataAttr}><option value="">בחרו...</option>${f.options.map(o => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
  else input = `<input ${dataAttr} type="${f.type === "url" ? "url" : "text"}" dir="${f.type === "url" ? "ltr" : "auto"}" value="${esc(v)}" placeholder="${esc(f.placeholder || "")}">`;
  return `<label class="field"><span class="lbl">${label}</span>${help}${guide}${input}</label>`;
}

function linkify(url) {
  const safe = /^https?:\/\//i.test(url) ? url : "";
  return safe ? `<a href="${esc(safe)}" target="_blank" rel="noopener" dir="ltr">${esc(url)}</a>` : esc(url);
}
function linkifyText(t) {
  return nl2br(t).replace(/(https?:\/\/[^\s<]+)/g, m => `<a href="${m}" target="_blank" rel="noopener" dir="ltr">${m}</a>`);
}

// =========================================================
// סעיף רגיל
// =========================================================
export function renderSectionHtml(sec, ctx) {
  const p = ctx.project, ro = ctx.readOnly, d = dataOf(p, sec.id), u5 = isUnits5(p);
  let html = "";
  if (sec.intro) html += `<div class="intro">${esc(sec.intro)}</div>`;
  for (const b of sec.blocks || []) {
    switch (b.kind) {
      case "info": html += `<div class="info-box">${b.html}</div>`; break;
      case "fields": {
        const fields = b.fields.filter(f => !f.only5 || u5);
        let lastGroup = null;
        html += `<div class="block">${b.title ? `<h3>${esc(b.title)}</h3>` : ""}${b.help ? `<p class="help">${esc(b.help)}</p>` : ""}`;
        for (const f of fields) {
          if (f.group && f.group !== lastGroup) { html += `<h4>${esc(f.group)}</h4>`; lastGroup = f.group; }
          html += fieldHtml(f, d[f.key], ro, `data-k="${esc(f.key)}"`);
        }
        html += `</div>`;
        break;
      }
      case "repeat":
        for (let i = 1; i <= b.times; i++) {
          let lastGroup = null;
          html += `<div class="block"><h3>${esc(b.title)} ${i}</h3>`;
          for (const f of b.fields) {
            if (f.group && f.group !== lastGroup) { html += `<h4>${esc(f.group)}</h4>`; lastGroup = f.group; }
            const key = `${b.keyPrefix}${i}_${f.key}`;
            html += fieldHtml(f, d[key], ro, `data-k="${esc(key)}"`);
          }
          html += `</div>`;
        }
        break;
      case "table": html += tableHtml(b, d[b.key], ro); break;
      case "perStudent": {
        const members = p.members || [];
        members.forEach((name, i) => {
          html += `<div class="block"><h3>שם התלמיד/ה: ${esc(name)}</h3>`;
          for (const f of b.fields) html += fieldHtml(f, d[`${i}_${f.key}`], ro, `data-k="${i}_${esc(f.key)}"`);
          html += `</div>`;
        });
        break;
      }
      case "members": {
        const members = p.members || [];
        html += `<div class="block"><h3>שמות חברי הקבוצה</h3>
          <p class="muted small">בית הספר: <b>${esc(p.schoolName || "")}</b> · היקף הבחינה: <b>${esc(unitsLabel(p))}</b> <span class="muted">(נקבע על ידי המורה)</span></p>
          <div class="members">${members.map((m, i) => {
            const photo = d[`photo${i}`] || "";
            const img = /^https?:\/\//.test(photo) ? `<img src="${esc(photo)}" alt="" onerror="this.style.display='none'">` : `<div class="ph">👤</div>`;
            return `<div class="member">${img}<b>${esc(m)}</b>
              ${ro ? "" : `<input data-k="photo${i}" dir="ltr" placeholder="קישור לתמונה (לא חובה)" value="${esc(photo)}">`}</div>`;
          }).join("")}</div></div>`;
        break;
      }
      case "selfcheck":
        b.groups.forEach((g, gi) => {
          html += `<div class="block"><h3>${esc(g.title)}</h3><div class="selfcheck">`;
          g.items.forEach((q, qi) => {
            const key = `g${gi}_${qi}`, v = d[key] || "";
            html += `<div class="sc-row"><div class="sc-q">${esc(q)}</div><div class="sc-a">
              ${["כן", "חלקית", "לא"].map(o => ro
                ? (v === o ? `<span class="chip on">${o}</span>` : "")
                : `<button type="button" class="chip ${v === o ? "on" : ""}" data-sc="${key}" data-v="${o}">${o}</button>`).join("")}
              ${ro && !v ? `<span class="empty">—</span>` : ""}
            </div></div>`;
          });
          html += `</div></div>`;
        });
        break;
      case "researchLink":
        html += ro ? "" : `<a class="btn ghost" href="#/s/research/${b.ep}">📚 ${esc(b.label)}</a>`;
        break;
      case "components":
        html += `<div class="components">${COMPONENTS.map(c => `<div class="comp"><h4>${esc(c.label)}</h4><p>${esc(c.desc)}</p></div>`).join("")}</div>`;
        break;
    }
  }
  return html;
}

function tableHtml(b, rows, ro) {
  rows = Array.isArray(rows) ? rows.slice() : [];
  if (ro) rows = rows.filter(r => Object.values(r || {}).some(v => String(v).trim()));
  const min = ro ? 0 : (b.minRows || 1);
  while (rows.length < min) rows.push({});
  const head = `<tr>${b.numbered ? "<th>#</th>" : ""}${b.cols.map(c => `<th>${esc(c)}</th>`).join("")}${ro ? "" : "<th></th>"}</tr>`;
  const body = rows.map((r, ri) => `<tr>${b.numbered ? `<td class="num">${ri + 1}</td>` : ""}${b.cols.map((c, ci) => ro
    ? `<td>${nl2br(r["c" + ci] || "")}</td>`
    : `<td><textarea rows="2" data-t="${esc(b.key)}" data-r="${ri}" data-c="${ci}">${esc(r["c" + ci] || "")}</textarea></td>`).join("")}
    ${ro ? "" : `<td><button type="button" class="icon-btn" data-tdel="${esc(b.key)}" data-r="${ri}" title="מחיקת שורה">🗑</button></td>`}</tr>`).join("");
  return `<div class="block"><h3>${esc(b.title)}</h3>${b.help ? `<p class="help">${esc(b.help)}</p>` : ""}
    <div class="table-wrap"><table class="grid">${head}${body || `<tr><td colspan="${b.cols.length + 1}" class="empty">לא מולא</td></tr>`}</table></div>
    ${ro ? "" : `<button type="button" class="btn ghost sm" data-tadd="${esc(b.key)}">+ הוספת שורה</button>`}</div>`;
}

/** חיבור אירועי עריכה לסעיף רגיל */
export function bindSection(root, sec, ctx, saver, rerender) {
  $$("[data-k]", root).forEach(el => {
    const ev = el.tagName === "SELECT" ? "change" : "input";
    el.addEventListener(ev, () => saver.field(sec.id, el.dataset.k, el.value));
  });
  // טבלאות
  const readTable = key => {
    const rows = [];
    $$(`[data-t="${key}"]`, root).forEach(el => {
      const r = +el.dataset.r; rows[r] = rows[r] || {};
      rows[r]["c" + el.dataset.c] = el.value;
    });
    return rows.map(r => r || {});
  };
  $$("[data-t]", root).forEach(el => el.addEventListener("input", () => saver.field(sec.id, el.dataset.t, readTable(el.dataset.t))));
  $$("[data-tadd]", root).forEach(b => b.onclick = () => {
    const rows = readTable(b.dataset.tadd); rows.push({});
    saver.field(sec.id, b.dataset.tadd, rows); rerender();
  });
  $$("[data-tdel]", root).forEach(b => b.onclick = () => {
    const rows = readTable(b.dataset.tdel); rows.splice(+b.dataset.r, 1);
    saver.field(sec.id, b.dataset.tdel, rows); rerender();
  });
  // בדיקה עצמית
  $$("[data-sc]", root).forEach(b => b.onclick = () => {
    $$(`[data-sc="${b.dataset.sc}"]`, root).forEach(x => x.classList.toggle("on", x === b));
    saver.field(sec.id, b.dataset.sc, b.dataset.v);
  });
}

// =========================================================
// עמוד פרק
// =========================================================
export function parseDuration(s) {
  const m = String(s || "").trim().match(/^(\d+)(?::(\d{1,2}))?$/);
  if (!m) return 0;
  return m[2] !== undefined ? (+m[1]) * 60 + (+m[2]) : (+m[1]) * 60;
}
export function fmtDuration(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function renderEpisodeHtml(sec, ctx) {
  const ro = ctx.readOnly;
  if (!ro) {
    ctx.episodes[sec.id] = ctx.episodes[sec.id] || {};
    if (!ctx.episodes[sec.id].segments) ctx.episodes[sec.id].segments = defaultSegments();
  }
  const ep = ctx.episodes[sec.id] || {};
  const segments = ep.segments || [];
  const n = sec.episode;
  const embed = spotifyEmbed(ep.link);
  const total = segments.reduce((a, s) => a + parseDuration(s.duration), 0);

  return `
    ${sec.note ? `<div class="notice">${esc(sec.note)}</div>` : ""}
    <div class="intro">לפני שתתחילו למלא את העמוד עליכם לבצע תחקיר לפרק – איספו כמה שיותר מידע רלוונטי לביסוס התוכן של הפרק
      ${ro ? "" : `<a href="#/s/research/${n}">במסמך ריכוז התחקירים (תחקיר פרק ${n})</a>`}.</div>
    <div class="episode-layout ${ro ? "ro" : ""}">
      <div class="ep-main">
        <div class="block"><h3>מידע כללי</h3>
          ${EPISODE_FIELDS.map(f => fieldHtml(f, ep[f.key], ro, `data-ek="${f.key}"`)).join("")}
          ${embed ? `<iframe class="spotify" src="${esc(embed)}" height="152" frameborder="0" allow="encrypted-media" loading="lazy"></iframe>` : ""}
        </div>

        <div class="block">
          <h3>המסמכים הנלווים להפקת הפרק</h3>
          <p class="help">ליין-אפ לפרק, טקסטים לפתיחים, לסגירים ולקטעי המעבר ושאלות למרואיינים – מסודרים לפי מבנה הפרק.</p>
          <div class="row between"><h4>ליין-אפ הפרק</h4><span class="muted">משך כולל משוער: <b id="totalDur">${fmtDuration(total)}</b></span></div>
          <div id="segments">${segments.map((s, i) => segmentHtml(s, i, segments.length, ro)).join("") || `<p class="empty">לא מולא</p>`}</div>
          ${ro ? "" : `<div class="row add-seg">
            <select id="newSegType">${Object.entries(SEGMENT_TYPES).map(([k, t]) => `<option value="${k}">${esc(t.label)}</option>`).join("")}</select>
            <button type="button" class="btn ghost sm" id="addSeg">+ הוספת חלק לליין-אפ</button></div>`}
        </div>

        <div class="block">
          ${fieldHtml({ label: "מסמכים וטקסטים נוספים", help: "כל טקסט נלווה נוסף: שאלות גיבוי, הערות למרואיין, תיאום הקלטה וכו'. סדרו את הטקסטים כך שיופיעו בצורה ברורה ומסודרת עם כותרות.", type: "textarea", rows: 6 }, ep.extra, ro, `data-ek="extra"`)}
        </div>

        <div class="block"><h3>מצב הפקה</h3>
          <div class="checks">
            ${[["recorded", "הפרק הוקלט"], ["edited", "הפרק נערך"], ["published", "הפרק עלה לספוטיפיי"]].map(([k, l]) =>
              `<label class="check"><input type="checkbox" data-eb="${k}" ${ep[k] ? "checked" : ""} ${ro ? "disabled" : ""}> ${l}</label>`).join("")}
          </div>
        </div>
      </div>
      <aside class="ep-side">
        ${researchSideHtml(n, ctx)}
      </aside>
    </div>`;
}

function segmentHtml(s, i, count, ro) {
  const t = SEGMENT_TYPES[s.type] || { label: s.type, hint: "" };
  if (ro) return `<div class="segment ro seg-${esc(s.type)}">
      <div class="seg-head"><span class="seg-num">${i + 1}</span><b>${esc(t.label)}</b>${s.title ? ` – ${esc(s.title)}` : ""}
        ${s.insertKind ? `<span class="chip">${esc(s.insertKind)}</span>` : ""}${s.duration ? `<span class="muted">⏱ ${esc(s.duration)}</span>` : ""}</div>
      <div class="seg-text">${s.text ? nl2br(s.text) : `<span class="empty">ללא טקסט</span>`}</div>
      ${s.notes ? `<div class="seg-notes">📝 ${nl2br(s.notes)}</div>` : ""}</div>`;
  return `<div class="segment seg-${esc(s.type)}" data-seg="${esc(s.id)}">
    <div class="seg-head">
      <span class="seg-num">${i + 1}</span>
      <select data-sf="type">${Object.entries(SEGMENT_TYPES).map(([k, tt]) => `<option value="${k}" ${k === s.type ? "selected" : ""}>${esc(tt.label)}</option>`).join("")}</select>
      <input data-sf="title" placeholder="כותרת (לא חובה)" value="${esc(s.title)}">
      ${s.type === "insert" ? `<select data-sf="insertKind"><option value="">סוג אינסרט</option>${INSERT_KINDS.map(k => `<option ${k === s.insertKind ? "selected" : ""}>${k}</option>`).join("")}</select>` : ""}
      <input data-sf="duration" class="dur" placeholder="דק׳:שנ׳" value="${esc(s.duration)}" dir="ltr" title="משך משוער, למשל 1:30">
      <span class="seg-tools">
        <button type="button" class="icon-btn" data-move="-1" ${i === 0 ? "disabled" : ""} title="למעלה">▲</button>
        <button type="button" class="icon-btn" data-move="1" ${i === count - 1 ? "disabled" : ""} title="למטה">▼</button>
        <button type="button" class="icon-btn" data-segdel title="מחיקה">🗑</button>
      </span>
    </div>
    <div class="help">${esc(t.hint)}</div>
    <textarea data-sf="text" rows="4" placeholder="הטקסט / השאלות לחלק זה">${esc(s.text)}</textarea>
    <input data-sf="notes" placeholder="הערות הפקה (מוזיקה, אפקט, מי מדבר...)" value="${esc(s.notes)}">
  </div>`;
}

/** פאנל צד: סיכום התחקיר של הפרק לשילוב בתסריט */
function researchSideHtml(n, ctx) {
  const ro = ctx.readOnly;
  const cards = ctx.cards.filter(c => +c.episode === n);
  const hi = cards.filter(c => c.highlight);
  const rest = cards.filter(c => !c.highlight);
  const epSegs = epDocOf(ctx, n).segments || [];
  const g = dataOf(ctx.project, "research");
  const guide = GUIDE_POINTS.map(p => g[`g${n}_${p.key}`] ? `<div class="gp"><b>${esc(p.label)}:</b> ${nl2br(g[`g${n}_${p.key}`])}</div>` : "").join("");
  const cardLi = c => `<li class="rcard ${c.highlight ? "hi" : ""}">
      <div class="rc-top"><span class="chip">${esc(CARD_KINDS[c.kind] || "")}</span>${c.useIn ? `<span class="chip alt">${esc(c.useIn)}</span>` : ""}${placementsOf(c, epSegs).length ? `<span class="chip okc">✓ שובץ</span>` : ""}</div>
      <div>${nl2br(c.content)}</div>
      ${c.source ? `<div class="src">מקור: ${c.url ? linkify(c.url) : ""} ${esc(c.source)}</div>` : ""}
      ${ro ? "" : `<button type="button" class="btn sm ghost" data-insert="${esc(c.id)}">⬅ שילוב בחלק הנבחר</button>`}
    </li>`;
  return `<div class="side-box">
    <h3>📚 סיכום תחקיר – פרק ${n}</h3>
    <p class="muted small">${ro ? "" : "לחצו על חלק בליין-אפ ואז על \"שילוב\" כדי להכניס את פרט המידע לטקסט."}</p>
    <div class="hl-count ${hi.length >= MIN_HIGHLIGHTS ? "ok" : ""}">⭐ ${hi.length}/${MIN_HIGHLIGHTS} פרטי מידע מסומנים לשילוב בפרק</div>
    ${guide ? `<div class="guide-points">${guide}</div>` : ""}
    ${hi.length ? `<h4>⭐ פרטי מידע לשילוב בפרק</h4><ul class="rcards">${hi.map(cardLi).join("")}</ul>` : ""}
    ${rest.length ? `<details><summary>שאר כרטיסי המידע (${rest.length})</summary><ul class="rcards">${rest.map(cardLi).join("")}</ul></details>` : ""}
    ${!cards.length ? `<p class="empty">עדיין אין כרטיסי מידע לפרק זה.</p>` : ""}
    ${ro ? "" : `<div class="row"><a class="btn ghost sm" href="#/s/research/${n}">לתחקיר הפרק</a><a class="btn ghost sm" href="#/summary/${n}">דף סיכום להדפסה</a></div>`}
  </div>`;
}

export function bindEpisode(root, sec, ctx, saver, rerender) {
  const sid = sec.id;
  const ep = ctx.episodes[sid] = ctx.episodes[sid] || {};
  if (!ep.segments) ep.segments = defaultSegments();
  let focusedSeg = null;

  $$("[data-ek]", root).forEach(el => el.addEventListener(el.tagName === "SELECT" ? "change" : "input", () => {
    saver.episode(sid, el.dataset.ek, el.value);
  }));
  $$("[data-eb]", root).forEach(el => el.addEventListener("change", () => saver.episode(sid, el.dataset.eb, el.checked)));

  const saveSegs = () => {
    saver.episode(sid, "segments", ep.segments);
    const tot = ep.segments.reduce((a, s) => a + parseDuration(s.duration), 0);
    const el = $("#totalDur", root); if (el) el.textContent = fmtDuration(tot);
  };
  $$("[data-seg]", root).forEach(card => {
    const id = card.dataset.seg;
    const seg = () => ep.segments.find(s => s.id === id);
    card.addEventListener("focusin", () => {
      focusedSeg = id;
      $$(".segment.focused", root).forEach(x => x.classList.remove("focused"));
      card.classList.add("focused");
    });
    $$("[data-sf]", card).forEach(el => {
      const ev = el.tagName === "SELECT" ? "change" : "input";
      el.addEventListener(ev, () => {
        seg()[el.dataset.sf] = el.value;
        saveSegs();
        if (el.dataset.sf === "type") rerender();
      });
    });
    $$("[data-move]", card).forEach(b => b.onclick = () => {
      const i = ep.segments.findIndex(s => s.id === id), j = i + (+b.dataset.move);
      [ep.segments[i], ep.segments[j]] = [ep.segments[j], ep.segments[i]];
      saveSegs(); rerender();
    });
    $("[data-segdel]", card).onclick = async () => {
      if (!(await confirmBox("למחוק את החלק הזה מהליין-אפ?"))) return;
      ep.segments = ep.segments.filter(s => s.id !== id);
      saveSegs(); rerender();
    };
  });
  const add = $("#addSeg", root);
  if (add) add.onclick = () => {
    ep.segments.push({ id: uid(), type: $("#newSegType", root).value, title: "", text: "", duration: "", insertKind: "", notes: "" });
    saveSegs(); rerender();
  };
  // שילוב פרט מידע מהתחקיר
  $$("[data-insert]", root).forEach(b => b.onclick = () => {
    const card = ctx.cards.find(c => c.id === b.dataset.insert);
    const targetId = focusedSeg || ep.segments[0]?.id;
    if (!card || !targetId) return toast("בחרו קודם חלק בליין-אפ", "err");
    const seg = ep.segments.find(s => s.id === targetId);
    const piece = card.content + (card.source ? ` (מקור: ${card.source})` : "");
    seg.text = (seg.text ? seg.text + "\n" : "") + piece;
    const ta = $(`[data-seg="${targetId}"] [data-sf="text"]`, root);
    if (ta) { ta.value = seg.text; ta.focus(); }
    saveSegs();
    toast("פרט המידע שולב בליין-אפ");
  });
}

// =========================================================
// מסמך ריכוז תחקירים
// =========================================================
export function researchTabs(ctx) {
  const max = isUnits5(ctx.project) ? 7 : 6;
  return [0, ...Array.from({ length: max }, (_, i) => i + 1)];
}

// =========================================================
// מפת שילוב בתסריט: איפה כל פרט מידע מהתחקיר משתלב בפרק
// =========================================================
/** לאילו סוגי חלקים בליין-אפ מתאים כל יעד שילוב */
const USE_TO_SEG = {
  "פתיח": ["opening", "jingle"],
  "פתיח לשאלה": ["interview"],
  "גוף הפרק": ["content", "discussion", "interview"],
  "קטע מעבר": ["transition", "insert"],
  "סגיר": ["closing"]
};
/** סדר הופעה בתסריט */
const SCRIPT_ORDER = ["פתיח", "פתיח לשאלה", "גוף הפרק", "קטע מעבר", "סגיר"];
const norm = t => String(t || "").replace(/\s+/g, " ").trim();

/** מסמך הפרק (י"ב אם התחילו למלא אותו, אחרת י"א) */
export function epDocOf(ctx, n) {
  const a = ctx.episodes[`y12ep${n}`], b = ctx.episodes[`y11ep${n}`];
  if (a && ((a.segments || []).some(s => s.text) || a.topic)) return a;
  return b || a || {};
}
const segLabel = (s, i) => `${i + 1}. ${(SEGMENT_TYPES[s.type] || { label: s.type }).label}${s.title ? ` – ${s.title}` : ""}`;

/** באילו חלקים בליין-אפ כבר מופיע הטקסט של הכרטיס */
function placementsOf(card, segments) {
  const key = norm(card.content).slice(0, 60);
  if (key.length < 8) return [];
  return segments.map((s, i) => norm(s.text).includes(key) ? segLabel(s, i) : null).filter(Boolean);
}
/** חלקים בליין-אפ שמתאימים ליעד השילוב של הכרטיס */
function suggestedSegs(card, segments) {
  const types = USE_TO_SEG[card.useIn] || [];
  return segments.map((s, i) => types.includes(s.type) ? segLabel(s, i) : null).filter(Boolean);
}

/** הנתונים של מפת השילוב לפרק אחד */
export function scriptMapData(ctx, n) {
  const cards = ctx.cards.filter(c => +c.episode === n);
  const segments = epDocOf(ctx, n).segments || [];
  const items = cards.map(c => ({ c, placed: placementsOf(c, segments), suggest: suggestedSegs(c, segments) }));
  const hi = items.filter(x => x.c.highlight);
  return {
    cards, segments, items, hi,
    rest: items.filter(x => !x.c.highlight),
    placedCount: hi.filter(x => x.placed.length).length,
    noUse: hi.filter(x => !x.c.useIn),
    missingSeg: SCRIPT_ORDER.filter(u => hi.some(x => x.c.useIn === u) && segments.length && !segments.some(s => (USE_TO_SEG[u] || []).includes(s.type)))
  };
}

const kindCounts = cards => Object.entries(CARD_KINDS).map(([k, l]) => [l, cards.filter(c => c.kind === k).length]).filter(([, v]) => v);

/** טבלת "איפה כל פריט משתלב" – לפי סדר התסריט */
export function scriptMapHtml(ctx, n, opts = {}) {
  const m = scriptMapData(ctx, n);
  const epSid = n <= 2 && epDocOf(ctx, n) !== ctx.episodes[`y12ep${n}`] ? `y11ep${n}` : `y12ep${n}`;
  const epHref = ctx.readOnly ? null : `#/s/${epSid}`;
  const statusCell = x => x.placed.length
    ? `<span class="pl ok">✓ שובץ ב: ${x.placed.map(esc).join(", ")}</span>`
    : x.suggest.length ? `<span class="pl todo">⬅ לשבץ ב: ${x.suggest.map(esc).join(" / ")}</span>`
    : x.c.useIn ? `<span class="pl warn">אין עדיין בליין-אפ חלק מסוג "${esc(x.c.useIn)}"</span>`
    : `<span class="pl warn">לא נבחר היכן ישולב</span>`;
  const row = (x, i) => `<tr><td class="num">${i + 1}</td>
      <td>${nl2br(x.c.content)}${x.c.source ? `<div class="src">מקור: ${esc(x.c.source)}</div>` : ""}</td>
      <td><span class="chip">${esc(CARD_KINDS[x.c.kind] || "")}</span></td><td>${statusCell(x)}</td></tr>`;
  const groups = SCRIPT_ORDER.concat([""]).map(u => ({ u, list: m.hi.filter(x => (x.c.useIn || "") === u) })).filter(g => g.list.length);
  let k = 0;
  const table = groups.length ? `<div class="table-wrap"><table class="grid script-map">
      <tr><th>#</th><th>פרט המידע</th><th>סוג</th><th>היכן משתלב בתסריט</th></tr>
      ${groups.map(g => `<tr class="map-group"><td colspan="4">${g.u ? `🎬 ${esc(g.u)}` : "❓ ללא שיוך – בחרו היכן ישולב"} <span class="muted small">(${g.list.length})</span></td></tr>
        ${g.list.map(x => row(x, k++)).join("")}`).join("")}</table></div>`
    : `<p class="empty">עדיין לא סומנו ⭐ פרטי מידע לשילוב בפרק${ctx.readOnly ? "" : " – סמנו כוכב על כרטיסי המידע בתחקיר הפרק"}.</p>`;
  const warns = [
    m.hi.length < MIN_HIGHLIGHTS ? `סומנו ${m.hi.length} מתוך ${MIN_HIGHLIGHTS} פרטי מידע לפחות.` : "",
    m.noUse.length ? `${m.noUse.length} פרטי מידע מסומנים בלי יעד שילוב (פתיח, סגיר, קטע מעבר...).` : "",
    !m.segments.length && m.hi.length ? "עדיין לא נבנה ליין-אפ לפרק – אחרי שתבנו אותו, המערכת תציע לאיזה חלק לשבץ כל פריט." : "",
    m.missingSeg.length ? `חסרים בליין-אפ חלקים מסוג: ${m.missingSeg.join(", ")}.` : ""
  ].filter(Boolean);
  return `<div class="script-map-box">
    ${opts.noTitle ? "" : `<h3>🗺️ מפת שילוב בתסריט – פרק ${n}</h3>`}
    <div class="map-stats">
      <span><b>${m.cards.length}</b> כרטיסי מידע</span>
      <span><b>${m.hi.length}</b>/${MIN_HIGHLIGHTS} ⭐ לשילוב</span>
      <span><b>${m.placedCount}</b> כבר שובצו בליין-אפ</span>
      <span><b>${m.hi.length - m.placedCount}</b> ממתינים לשיבוץ</span>
    </div>
    ${kindCounts(m.cards).length ? `<p class="small muted">נאסף: ${kindCounts(m.cards).map(([l, v]) => `${esc(l)} ${v}`).join(" · ")}</p>` : ""}
    ${warns.length ? `<div class="notice warn small">${warns.map(esc).join("<br>")}</div>` : ""}
    ${table}
    ${m.rest.length && !opts.hideRest ? `<details><summary>עוד ${m.rest.length} כרטיסי מידע שנאספו ולא סומנו ⭐ (אפשר לסמן כדי לשלב בפרק)</summary>
      ${SUMMARY_GROUPS.map(g => { const l = m.rest.filter(x => g.kinds.includes(x.c.kind)); return l.length ? `<h4>${esc(g.title)}</h4><ul>${l.map(x => `<li>${nl2br(x.c.content)}${x.c.useIn ? ` <span class="chip alt">${esc(x.c.useIn)}</span>` : ""}</li>`).join("")}</ul>` : ""; }).join("")}</details>` : ""}
    ${epHref && !opts.noLinks ? `<div class="row no-print"><a class="btn ghost sm" href="${epHref}">🎙 לליין-אפ של פרק ${n}</a><a class="btn ghost sm" href="${ctx.summaryBase}/${n}">📄 דף סיכום להדפסה</a></div>` : ""}
  </div>`;
}

/** סיכום כולל של כל מה שנאסף בכל התחקירים */
function researchOverviewHtml(ctx) {
  const eps = researchTabs(ctx).filter(n => n > 0);
  const general = ctx.cards.filter(c => +c.episode === 0);
  const all = ctx.cards;
  const d = dataOf(ctx.project, "research");
  const rows = eps.map(n => {
    const m = scriptMapData(ctx, n);
    return { n, m, topic: epDocOf(ctx, n).spotifyName || epDocOf(ctx, n).topic || "" };
  });
  return `
    <div class="intro">כאן מרוכז כל המידע שאספתם לאורך התחקירים, ולכל פרט מידע שסומן ⭐ – היכן הוא משתלב בתסריט של הפרק. המערכת מזהה פריט כ"שובץ" כשהטקסט שלו מופיע באחד מחלקי הליין-אפ (למשל אחרי לחיצה על "שילוב").</div>
    <div class="stats">
      <div class="stat"><b>${all.length}</b><span>כרטיסי מידע בסך הכול</span></div>
      <div class="stat"><b>${rows.reduce((a, r) => a + r.m.hi.length, 0)}</b><span>⭐ פרטי מידע לשילוב</span></div>
      <div class="stat"><b>${rows.reduce((a, r) => a + r.m.placedCount, 0)}</b><span>שובצו בתסריט</span></div>
      <div class="stat"><b>${new Set(all.map(c => c.url || c.source).filter(Boolean)).size}</b><span>מקורות</span></div>
    </div>
    <div class="table-wrap"><table class="grid">
      <tr><th>פרק</th><th>נושא</th><th>כרטיסים</th><th>⭐</th><th>שובצו</th><th>ממתינים</th><th></th></tr>
      ${rows.map(r => `<tr><td><b>פרק ${r.n}</b></td><td class="small">${esc(String(r.topic).slice(0, 70))}</td><td>${r.m.cards.length}</td>
        <td><span class="${r.m.hi.length >= MIN_HIGHLIGHTS ? "ok-txt" : "warn-txt"}">${r.m.hi.length}/${MIN_HIGHLIGHTS}</span></td>
        <td>${r.m.placedCount}</td><td>${r.m.hi.length - r.m.placedCount}</td>
        <td><a class="btn ghost sm" href="${ctx.base}/${r.n}">לתחקיר</a></td></tr>`).join("")}
    </table></div>
    ${rows.map(r => `<details class="block" ${r.m.hi.length ? "open" : ""}><summary><b>פרק ${r.n}</b>${r.topic ? ` – ${esc(String(r.topic).slice(0, 60))}` : ""} <span class="muted small">(${r.m.placedCount}/${r.m.hi.length} שובצו)</span></summary>
      ${scriptMapHtml(ctx, r.n, { noTitle: true })}</details>`).join("")}
    <details class="block"><summary><b>תחקיר כללי ראשוני</b> <span class="muted small">(${general.length} כרטיסים)</span></summary>
      ${d.text0 ? `<p>${nl2br(d.text0)}</p>` : ""}
      ${SUMMARY_GROUPS.map(g => { const l = general.filter(c => g.kinds.includes(c.kind)); return l.length ? `<h4>${esc(g.title)}</h4><ul>${l.map(c => `<li>${nl2br(c.content)}${c.source ? ` <span class="src">(${esc(c.source)})</span>` : ""}</li>`).join("")}</ul>` : ""; }).join("") || (d.text0 ? "" : `<p class="empty">אין עדיין מידע.</p>`)}
      <p class="muted small">את המידע מהתחקיר הכללי אפשר להעתיק לכרטיס בתחקיר של פרק מסוים ולסמן אותו ⭐ כדי לשלב אותו בפרק.</p>
    </details>`;
}

function researchTabsHtml(ctx, ep) {
  return `<a class="tab tab-map ${ep === -1 ? "active" : ""}" href="${ctx.base}/-1">🗺️ סיכום כולל ומפת שילוב</a>` + researchTabs(ctx).map(n => {
    const cnt = ctx.cards.filter(c => +c.episode === n).length;
    return `<a class="tab ${n === ep ? "active" : ""}" href="${ctx.base}/${n}">${n === 0 ? "תחקיר כללי ראשוני" : `תחקיר פרק ${n}`} <span class="cnt">${cnt}</span></a>`;
  }).join("");
}

export function renderResearchHtml(ctx, ep) {
  const ro = ctx.readOnly;
  if (ep === -1) return `<div class="tabs scroll">${researchTabsHtml(ctx, ep)}</div>${researchOverviewHtml(ctx)}`;
  const d = dataOf(ctx.project, "research");
  const cards = ctx.cards.filter(c => +c.episode === ep).sort((a, b) => (b.highlight ? 1 : 0) - (a.highlight ? 1 : 0));
  const hi = cards.filter(c => c.highlight).length;
  const tabs = researchTabsHtml(ctx, ep);

  return `
    <div class="intro">כתבו במסך זה את התחקירים לפרוייקט ולפרקים השונים. ${ep > 0 ? `לאחר כתיבת התחקיר סמנו ⭐ לפחות ${MIN_HIGHLIGHTS} פרטי מידע שיופיעו כקטעי קישור בתוך הפרק המוקלט – בפתיחים ובסגירים, בקטעי מעבר ובפתיח לשאלות.` : "התחקיר הכללי ילווה הן את הפרוייקטון והן את פרוייקט הגמר."}</div>
    <div class="tabs scroll">${tabs}</div>

    ${ep > 0 ? `<div class="row between">
      <div class="hl-count ${hi >= MIN_HIGHLIGHTS ? "ok" : ""}">⭐ ${hi}/${MIN_HIGHLIGHTS} פרטי מידע מסומנים</div>
      <span class="row"><a class="btn ghost sm" href="#scriptMap" onclick="event.preventDefault();document.getElementById('scriptMap').scrollIntoView({behavior:'smooth'})">🗺️ מפת שילוב בתסריט</a>
      <a class="btn ghost sm" href="${ctx.summaryBase}/${ep}">📄 סיכום התחקיר לפי נקודות מנחות</a></span></div>` : ""}

    <div class="block">
      <h3>${ep === 0 ? "תחקיר כללי ראשוני" : `תחקיר פרק ${ep}`} – טקסט חופשי</h3>
      ${fieldHtml({ label: "כתבו את התחקיר במילים שלכם (אין להעתיק ישירות מהמקורות)", type: "textarea", rows: 8 }, d[`text${ep}`], ro, `data-rk="text${ep}"`)}
    </div>

    ${ep > 0 ? `<div class="block"><h3>נקודות מנחות לסיכום התחקיר</h3>
      ${GUIDE_POINTS.map(p => fieldHtml({ label: p.label, type: "textarea", rows: 2 }, d[`g${ep}_${p.key}`], ro, `data-rk="g${ep}_${p.key}"`)).join("")}
    </div>` : ""}

    <div class="block">
      <h3>כרטיסי מידע ${ep > 0 ? "ופרטי מידע לשילוב בפרק" : ""}</h3>
      ${ro ? "" : `<form id="cardForm" class="card-form">
        <div class="row wrap">
          <select name="kind">${Object.entries(CARD_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
          ${ep > 0 ? `<select name="useIn"><option value="">היכן ישולב בפרק?</option>${USE_IN.map(u => `<option>${u}</option>`).join("")}</select>` : ""}
          ${ep > 0 ? `<label class="check"><input type="checkbox" name="highlight"> ⭐ פרט מידע לשילוב בפרק</label>` : ""}
        </div>
        <textarea name="content" rows="3" placeholder="המידע במילים שלכם" required></textarea>
        <div class="row wrap">
          <input name="source" placeholder="שם המקור (אתר, ספר, מרואיין...)">
          <input name="url" dir="ltr" placeholder="https://קישור למקור">
          <button class="btn">+ הוספת כרטיס</button>
        </div>
      </form>`}
      <ul class="rcards big">${cards.map(c => cardHtml(c, ro, ep)).join("") || `<li class="empty">אין עדיין כרטיסי מידע.</li>`}</ul>
    </div>
    ${ep > 0 ? `<div class="block" id="scriptMap">${scriptMapHtml(ctx, ep)}</div>` : ""}`;
}

function cardHtml(c, ro, ep) {
  return `<li class="rcard ${c.highlight ? "hi" : ""}" data-card="${esc(c.id)}">
    <div class="rc-top">
      <span class="chip">${esc(CARD_KINDS[c.kind] || "")}</span>
      ${c.useIn ? `<span class="chip alt">${esc(c.useIn)}</span>` : ""}
      ${ro ? (c.highlight ? "⭐" : "") : `<span class="seg-tools">
        ${ep > 0 ? `<button type="button" class="icon-btn star ${c.highlight ? "on" : ""}" data-star title="סימון לשילוב בפרק">${c.highlight ? "⭐" : "☆"}</button>` : ""}
        <button type="button" class="icon-btn" data-cedit title="עריכה">✏️</button>
        <button type="button" class="icon-btn" data-cdel title="מחיקה">🗑</button></span>`}
    </div>
    <div class="rc-content">${nl2br(c.content)}</div>
    ${c.source || c.url ? `<div class="src">מקור: ${esc(c.source || "")} ${c.url ? linkify(c.url) : ""}</div>` : ""}
  </li>`;
}

export function bindResearch(root, ctx, ep, saver, rerender) {
  const tid = ctx.project.teamUid;
  $$("[data-rk]", root).forEach(el => el.addEventListener("input", () => saver.field("research", el.dataset.rk, el.value)));
  const form = $("#cardForm", root);
  if (form) form.onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(form);
    const card = {
      episode: ep, kind: fd.get("kind"), content: String(fd.get("content")).trim(),
      source: String(fd.get("source") || "").trim(), url: String(fd.get("url") || "").trim(),
      useIn: fd.get("useIn") || "", highlight: !!fd.get("highlight"), createdAt: serverTimestamp()
    };
    if (!card.content) return;
    try {
      const ref = await tracked(addDoc(collection(db, "projects", tid, "cards"), card));
      ctx.cards.push({ id: ref.id, ...card });
      if (statusOf(ctx.project, "research") === "todo") saver.status("research", "progress");
      rerender();
      toast("הכרטיס נוסף");
    } catch (err) { toast(errMsg(err), "err"); }
  };
  $$("[data-card]", root).forEach(li => {
    const id = li.dataset.card;
    const card = ctx.cards.find(c => c.id === id);
    const ref = doc(db, "projects", tid, "cards", id);
    const star = $("[data-star]", li);
    if (star) star.onclick = async () => {
      card.highlight = !card.highlight;
      await tracked(updateDoc(ref, { highlight: card.highlight })).catch(e => toast(errMsg(e), "err"));
      rerender();
    };
    const del = $("[data-cdel]", li);
    if (del) del.onclick = async () => {
      if (!(await confirmBox("למחוק את כרטיס המידע?"))) return;
      await tracked(deleteDoc(ref)).catch(e => toast(errMsg(e), "err"));
      ctx.cards = ctx.cards.filter(c => c.id !== id);
      rerender();
    };
    const edit = $("[data-cedit]", li);
    if (edit) edit.onclick = () => {
      li.innerHTML = `<div class="card-form">
        <div class="row wrap">
          <select data-f="kind">${Object.entries(CARD_KINDS).map(([k, v]) => `<option value="${k}" ${k === card.kind ? "selected" : ""}>${v}</option>`).join("")}</select>
          ${ep > 0 ? `<select data-f="useIn"><option value="">היכן ישולב בפרק?</option>${USE_IN.map(u => `<option ${u === card.useIn ? "selected" : ""}>${u}</option>`).join("")}</select>` : ""}
        </div>
        <textarea data-f="content" rows="3">${esc(card.content)}</textarea>
        <div class="row wrap"><input data-f="source" value="${esc(card.source)}" placeholder="שם המקור"><input data-f="url" dir="ltr" value="${esc(card.url)}" placeholder="https://"></div>
        <div class="row"><button class="btn sm" data-save>שמירה</button><button class="btn ghost sm" data-cancel>ביטול</button></div></div>`;
      $("[data-cancel]", li).onclick = rerender;
      $("[data-save]", li).onclick = async () => {
        const upd = {};
        $$("[data-f]", li).forEach(el => { upd[el.dataset.f] = el.value.trim(); });
        Object.assign(card, upd);
        await tracked(updateDoc(ref, upd)).catch(e => toast(errMsg(e), "err"));
        rerender();
      };
    };
  });
}

// =========================================================
// דף סיכום התחקיר (להדפסה)
// =========================================================
export function summaryHtml(ctx, n) {
  const p = ctx.project;
  const d = dataOf(p, "research");
  const cards = ctx.cards.filter(c => +c.episode === n);
  const hi = cards.filter(c => c.highlight);
  const epDoc = ctx.episodes[`y12ep${n}`]?.topic ? ctx.episodes[`y12ep${n}`] : (ctx.episodes[`y11ep${n}`] || {});
  const projectName = dataOf(p, "main").projectName || "";
  const sources = [...new Map(cards.filter(c => c.source || c.url).map(c => [(c.url || c.source), c])).values()];


  return `<article class="summary-page">
    <header>
      <h1>סיכום תחקיר – פרק ${n}</h1>
      <p>${esc(projectName)}${projectName ? " · " : ""}${esc(p.displayName || "")} · ${esc(p.schoolName || "")}</p>
      ${epDoc.spotifyName ? `<p><b>שם הפרק:</b> ${esc(epDoc.spotifyName)}</p>` : ""}
      ${epDoc.topic ? `<p><b>נושא הפרק:</b> ${nl2br(epDoc.topic)}</p>` : ""}
    </header>
    <section><h2>נקודות מנחות</h2>
      ${GUIDE_POINTS.map(g => `<div class="gp"><b>${esc(g.label)}:</b> ${d[`g${n}_${g.key}`] ? nl2br(d[`g${n}_${g.key}`]) : `<span class="empty">לא מולא</span>`}</div>`).join("")}
    </section>
    <section><h2>🗺️ איפה כל פרט מידע משתלב בתסריט</h2>
      ${scriptMapHtml(ctx, n, { noTitle: true, hideRest: true, noLinks: true })}
    </section>
    <section><h2>כל המידע לפי נושאים</h2>
      ${SUMMARY_GROUPS.map(g => {
        const items = cards.filter(c => g.kinds.includes(c.kind));
        return items.length ? `<h3>${esc(g.title)}</h3><ul>${items.map(c => `<li>${c.highlight ? "⭐ " : ""}${nl2br(c.content)}</li>`).join("")}</ul>` : "";
      }).join("") || `<p class="empty">אין כרטיסי מידע.</p>`}
    </section>
    ${d[`text${n}`] ? `<section><h2>טקסט התחקיר</h2><p>${nl2br(d[`text${n}`])}</p></section>` : ""}
    <section><h2>מקורות</h2>
      ${sources.length ? `<ol>${sources.map(c => `<li>${esc(c.source || "")} ${c.url ? `<span dir="ltr">${esc(c.url)}</span>` : ""}</li>`).join("")}</ol>` : `<p class="empty">לא צוינו מקורות.</p>`}
    </section>
  </article>`;
}

// =========================================================
// הערות ומשובים
// =========================================================
export function commentsHtml(comments, sid) {
  const list = comments.filter(c => (sid ? c.sectionId === sid : true));
  if (!list.length) return "";
  return `<div class="comments">${list.map(c => `
    <div class="comment role-${esc(c.role)}">
      <div class="c-head"><b>${esc(c.authorName)}</b> <span class="muted small">${esc(roleName(c.role))} · ${fmtDate(c.createdAt)}${!sid && c.sectionTitle ? ` · ${esc(c.sectionTitle)}` : ""}</span></div>
      <div>${nl2br(c.text)}</div>
    </div>`).join("")}</div>`;
}

export function roleName(r) {
  return { teacher: "מורה", examiner: "בוחן", admin: "מנהל", team: "צוות" }[r] || "";
}

export { PARTS, SECTIONS, sectionsFor };

// =========================================================
// מצב מילוי סעיפים (לחלונית התלמיד ולתצוגת הצוות החינוכי)
// =========================================================
const filled = v => Array.isArray(v) ? v.some(r => Object.values(r || {}).some(x => String(x).trim())) : !!String(v ?? "").trim();

/** מחזיר {done, total} – כמה שדות מולאו בסעיף; null לסעיפי מידע בלבד */
export function fillOf(sec, ctx) {
  const p = ctx.project, d = dataOf(p, sec.id), u5 = isUnits5(p);
  let done = 0, total = 0;
  const count = v => { total++; if (filled(v)) done++; };
  if (sec.episode) {
    const ep = ctx.episodes[sec.id] || {};
    EPISODE_FIELDS.forEach(f => count(ep[f.key]));
    count((ep.segments || []).some(s => String(s.text || "").trim()) ? "x" : "");
    return { done, total };
  }
  if (sec.custom === "research") {
    researchTabs(ctx).forEach(n => count(d[`text${n}`] || (ctx.cards.some(c => +c.episode === n) ? "x" : "")));
    return { done, total };
  }
  for (const b of sec.blocks || []) {
    if (b.kind === "fields") b.fields.filter(f => !f.only5 || u5).forEach(f => count(d[f.key]));
    else if (b.kind === "repeat") for (let i = 1; i <= b.times; i++) b.fields.forEach(f => count(d[`${b.keyPrefix}${i}_${f.key}`]));
    else if (b.kind === "table") count(d[b.key]);
    else if (b.kind === "perStudent") (p.members || []).forEach((_, i) => b.fields.forEach(f => count(d[`${i}_${f.key}`])));
    else if (b.kind === "selfcheck") b.groups.forEach((g, gi) => g.items.forEach((_, qi) => count(d[`g${gi}_${qi}`])));
  }
  return total ? { done, total } : null;
}

export function fillIcon(f) {
  if (!f) return "";
  if (f.done === 0) return `<span class="fill-ic none" title="לא מולא">○</span>`;
  if (f.done >= f.total) return `<span class="fill-ic full" title="מולא במלואו">✓</span>`;
  return `<span class="fill-ic part" title="מולא חלקית">◐</span>`;
}

/** חלונית מצב המילוי */
export function fillPanelHtml(ctx, currentId, hrefFor) {
  const secs = sectionsFor(isUnits5(ctx.project));
  let allDone = 0, allTotal = 0;
  const parts = PARTS.map(part => {
    const items = secs.filter(s => s.part === part.id).map(s => {
      const f = fillOf(s, ctx);
      if (f && !s.optional) { allDone += f.done; allTotal += f.total; }
      const pct = f ? Math.round(f.done * 100 / f.total) : 0;
      return `<a class="fp-item ${s.id === currentId ? "active" : ""}" href="${hrefFor(s.id)}">
        ${f ? fillIcon(f) : `<span class="fill-ic info">ℹ</span>`}
        <span class="fp-title">${esc(s.title)}</span>
        ${f ? `<span class="fp-count">${f.done}/${f.total}</span><span class="fp-bar"><i style="width:${pct}%"></i></span>` : ""}
      </a>`;
    }).join("");
    return `<div class="fp-part"><div class="fp-part-title" style="color:${part.color}">${esc(part.title)}</div>${items}</div>`;
  }).join("");
  const pct = allTotal ? Math.round(allDone * 100 / allTotal) : 0;
  return `<div class="fp-head"><b>📋 מצב מילוי התיק</b><span>${allDone}/${allTotal} שדות · ${pct}%</span></div>
    <div class="fp-legend"><span class="fill-ic full">✓</span> מולא <span class="fill-ic part">◐</span> חלקית <span class="fill-ic none">○</span> טרם מולא</div>
    ${parts}`;
}


// =========================================================
// סקאלת התקדמות צבעונית לפי פרקי התיק (לצוות החינוכי) וקישור לתיק הישן
// =========================================================
export function oldPortfolioHtml() {
  return `<div class="old-portfolio no-print">📎 <a href="${esc(OLD_PORTFOLIO_URL)}" target="_blank" rel="noopener">תיק ההפקה בפורמט הישן – תשפ"ז</a></div>`;
}

export function progressScaleHtml(ctx) {
  const secs = sectionsFor(isUnits5(ctx.project));
  let allDone = 0, allTotal = 0;
  const parts = PARTS.map(part => {
    let done = 0, total = 0;
    secs.filter(s => s.part === part.id && !s.optional).forEach(s => {
      const f = fillOf(s, ctx);
      if (f) { done += f.done; total += f.total; }
    });
    allDone += done; allTotal += total;
    return { part, done, total, pct: total ? Math.round(done * 100 / total) : 0 };
  }).filter(x => x.total);
  const pct = allTotal ? Math.round(allDone * 100 / allTotal) : 0;
  return `<div class="pscale no-print">
    <div class="pscale-head"><b>📊 התקדמות התיק</b><span>מולאו ${allDone} מתוך ${allTotal} שדות · ${pct}% · נותרו ${allTotal - allDone}</span></div>
    <div class="pscale-bar">${parts.map(x => `<div class="pscale-seg" style="flex:${x.total};--c:${x.part.color}" title="${esc(x.part.title)}: ${x.done}/${x.total}">
        <i style="width:${x.pct}%"></i><span>${x.pct}%</span></div>`).join("")}</div>
    <div class="pscale-legend">${parts.map(x => `<span><em style="background:${x.part.color}"></em>${esc(x.part.title)}: <b>${x.done}/${x.total}</b> · נשאר ${x.total - x.done}</span>`).join("")}</div>
  </div>`;
}
