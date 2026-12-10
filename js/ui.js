// ===== כלי עזר לממשק =====

export function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** מפרק טקסט רב-שורתי לתצוגה */
export function nl2br(v) { return esc(v).replace(/\n/g, "<br>"); }

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function toast(msg, type = "ok") {
  const el = document.createElement("div");
  el.className = "toast " + type;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add("show"), 10);
  setTimeout(() => { el.classList.remove("show"); setTimeout(() => el.remove(), 300); }, 3200);
}

/** חלון קופץ. מחזיר את האלמנט; close() סוגר */
export function modal(title, bodyHtml, { wide = false } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "modal-backdrop";
  wrap.innerHTML = `
    <div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true">
      <div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close aria-label="סגירה">✕</button></div>
      <div class="modal-body">${bodyHtml}</div>
    </div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener("click", e => { if (e.target === wrap || e.target.closest("[data-close]")) close(); });
  wrap.close = close;
  return wrap;
}

export function confirmBox(text) {
  return new Promise(resolve => {
    const m = modal("אישור", `<p>${esc(text)}</p>
      <div class="row end"><button class="btn ghost" data-no>ביטול</button><button class="btn" data-yes>אישור</button></div>`);
    m.querySelector("[data-yes]").onclick = () => { m.close(); resolve(true); };
    m.querySelector("[data-no]").onclick = () => { m.close(); resolve(false); };
  });
}

export function debounce(fn, ms = 700) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export function fmtDate(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });
}

/** מחולל סיסמה פשוטה לאיפוס */
export function randomPassword() {
  const words = ["gal", "kol", "mic", "pod", "sod", "tov", "or", "yam", "ruach", "shir"];
  return words[Math.floor(Math.random() * words.length)] + Math.floor(1000 + Math.random() * 9000);
}

/** ממיר קישור ספוטיפיי לקישור הטמעה */
export function spotifyEmbed(url) {
  const m = String(url || "").match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(episode|show|track|playlist)\/([A-Za-z0-9]+)/);
  return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}` : null;
}

export function errMsg(e) {
  const code = e?.code || "";
  const map = {
    "auth/invalid-credential": "פרטי הכניסה שגויים",
    "auth/wrong-password": "סיסמה שגויה",
    "auth/user-not-found": "המשתמש לא נמצא",
    "auth/email-already-in-use": "כתובת הדוא״ל כבר רשומה",
    "auth/weak-password": "הסיסמה חייבת להכיל לפחות 6 תווים",
    "auth/invalid-email": "כתובת דוא״ל לא תקינה",
    "auth/too-many-requests": "יותר מדי ניסיונות. נסו שוב בעוד כמה דקות",
    "permission-denied": "אין הרשאה לפעולה זו",
    "auth/network-request-failed": "בעיית תקשורת – בדקו את החיבור לאינטרנט"
  };
  return map[code] || e?.message || "אירעה שגיאה";
}

// =========================================================
// תיבות טקסט שמתרחבות לפי התוכן (ואפשר גם למשוך את הידית למעלה ולמטה)
// =========================================================
export function growTextarea(ta) {
  if (!ta || ta.tagName !== "TEXTAREA" || ta.dataset.manual) return;
  ta.style.height = "auto";
  ta.style.height = (ta.scrollHeight + 2) + "px";
}
export function initAutoGrow() {
  document.addEventListener("input", e => growTextarea(e.target));
  // אחרי גרירה ידנית של הידית – לא מקטינים חזרה אוטומטית
  document.addEventListener("mouseup", e => {
    if (e.target.tagName === "TEXTAREA" && e.target.style.height && e.target.offsetHeight > e.target.scrollHeight + 4) e.target.dataset.manual = "1";
  });
  const obs = new MutationObserver(muts => {
    for (const m of muts) m.addedNodes.forEach(n => {
      if (n.nodeType !== 1) return;
      if (n.tagName === "TEXTAREA") growTextarea(n);
      n.querySelectorAll?.("textarea").forEach(growTextarea);
    });
  });
  obs.observe(document.body, { childList: true, subtree: true });
}

// =========================================================
// מחוון שמירה בשרת
// =========================================================
const save = { pending: 0, error: null, retry: null, lastOk: null, offline: !navigator.onLine };

function paintSave() {
  const b = document.getElementById("saveBtn");
  if (!b) return;
  let cls, txt, title;
  if (save.error) { cls = "err"; txt = "⚠ לא נשמר – לחצו לנסות שוב"; title = save.error; }
  else if (save.offline && save.pending) { cls = "offline"; txt = "📴 אין חיבור – יישמר כשהחיבור יחזור"; title = ""; }
  else if (save.pending) { cls = "saving"; txt = "⏳ שומר בשרת..."; title = ""; }
  else { cls = "ok"; txt = "✓ הכל נשמר בשרת"; title = save.lastOk ? "נשמר לאחרונה: " + save.lastOk.toLocaleTimeString("he-IL") : ""; }
  b.className = "save-btn " + cls;
  b.textContent = txt;
  b.title = title;
}

/** עוטף פעולת כתיבה לשרת ומעדכן את המחוון */
export async function tracked(promiseOrFn, retry) {
  save.pending++; save.error = null; paintSave();
  try {
    const r = await (typeof promiseOrFn === "function" ? promiseOrFn() : promiseOrFn);
    save.lastOk = new Date();
    return r;
  } catch (e) {
    save.error = errMsg(e);
    save.retry = retry || null;
    throw e;
  } finally {
    save.pending--; paintSave();
  }
}
export function hasUnsaved() { return save.pending > 0 || !!save.error; }

export function initSaveIndicator() {
  window.addEventListener("online", () => { save.offline = false; paintSave(); });
  window.addEventListener("offline", () => { save.offline = true; paintSave(); });
  window.addEventListener("beforeunload", e => { if (hasUnsaved()) { e.preventDefault(); e.returnValue = ""; } });
  document.addEventListener("click", e => {
    const b = e.target.closest("#saveBtn");
    if (!b) return;
    if (save.error && save.retry) { const r = save.retry; save.error = null; save.retry = null; paintSave(); r(); }
    else if (save.pending) toast("השמירה בתהליך...");
    else toast(save.lastOk ? `כל השינויים נשמרו בשרת (${save.lastOk.toLocaleTimeString("he-IL")})` : "אין שינויים שממתינים לשמירה");
  });
}
export { paintSave };
