// ===== נתונים וכלים משותפים לאפליקציית ההגשות והשיפוט =====
import { esc, nl2br, spotifyEmbed } from "../js/ui.js?v=20261215d";

/** השדות של טופס ההגשה. required: חובה לפני הגשה */
export const FIELDS = [
  { key: "projectName", label: "שם הפרויקט", required: true },
  { key: "topic", label: "נושא הפרויקט", required: true },
  { key: "portfolioUrl", label: "קישור לתיק ההפקה", required: true, url: true },
  { key: "spotifyUrl", label: "קישור לספוטיפיי", required: true, url: true }
];

export const STATUS = {
  draft: ["טיוטה", "st-progress"],
  submitted: ["הוגש", "st-submitted"],
  returned: ["הוחזר לתיקון", "st-returned"]
};
export const statusBadge = s => {
  const [l, c] = STATUS[s?.status || "draft"] || STATUS.draft;
  return `<span class="status ${c}">${l}</span>`;
};

export const isUrl = v => /^https?:\/\/\S+\.\S+/i.test(String(v || "").trim());

/** מה חסר כדי להגיש */
export function missingOf(s) {
  const miss = [];
  if (!(s.members || []).filter(Boolean).length) miss.push("שמות התלמידים");
  if (!["3", "5"].includes(String(s.units || ""))) miss.push("מספר יח\"ל");
  for (const f of FIELDS) {
    const v = String(s[f.key] || "").trim();
    if (f.required && !v) miss.push(f.label);
    else if (v && f.url && !isUrl(v)) miss.push(f.label + " (קישור לא תקין)");
  }
  return miss;
}

export const unitsPill = u => `<span class="units-pill u${["3", "5"].includes(String(u)) ? u : 0}">${["3", "5"].includes(String(u)) ? u + " יח\"ל" : "יח\"ל לא נקבע"}</span>`;

/** מחלק רשימה לקבוצות 5 / 3 / לא נקבע */
export function byUnits(list) {
  return [["5", list.filter(s => String(s.units) === "5")], ["3", list.filter(s => String(s.units) === "3")],
    ["0", list.filter(s => !["3", "5"].includes(String(s.units)))]].filter(([, l]) => l.length);
}

export const linkCell = s => `<span class="link-list">
  ${isUrl(s.portfolioUrl) ? `<a href="${esc(s.portfolioUrl)}" target="_blank" rel="noopener">📄 תיק הפקה</a>` : ""}
  ${isUrl(s.spotifyUrl) ? `<a href="${esc(s.spotifyUrl)}" target="_blank" rel="noopener">🎧 ספוטיפיי</a>` : ""}</span>`;

export const sortByName = (a, b) => String(a.displayName || "").localeCompare(String(b.displayName || ""), "he");

/** מסנן שורות טבלה לפי טקסט, בית ספר, יח"ל ומצב (data-text / data-school / data-units / data-state) */
export function bindFilters(root, { text, school, units, state }) {
  const apply = () => {
    const q = text ? text.value.trim().toLowerCase() : "";
    root.querySelectorAll("[data-text]").forEach(el => {
      const ok = (!q || el.dataset.text.includes(q))
        && (!school || !school.value || el.dataset.school === school.value)
        && (!units || !units.value || el.dataset.units === units.value)
        && (!state || !state.value || el.dataset.state === state.value);
      el.style.display = ok ? "" : "none";
    });
    // הסתרת קבוצות יח"ל ריקות
    root.querySelectorAll("[data-group]").forEach(g => {
      g.style.display = [...g.querySelectorAll("[data-text]")].some(el => el.style.display !== "none") ? "" : "none";
    });
  };
  [text, school, units, state].forEach(el => { if (el) el[el.tagName === "INPUT" ? "oninput" : "onchange"] = apply; });
  apply();
}

/** בתי הספר של ההתמחות – המנהל טוען אותם לרשימה בלחיצה אחת (מנהל ← בתי ספר) */
export const SPECIALIZATION_SCHOOLS = [
  "עירוני ה' חיפה", "גימנסיה קריית מוצקין", "עמל נופרים טבריה", "הר וגיא", "העמק המערבי - יפעת",
  "מקיף ו' באר שבע", "מקיף א' באר שבע", "מקיף ה' ראשון לציון", "מקיף ו' ראשון לציון", "באר טוביה",
  "אורט אפרידר אשקלון", "כפר גלים", "לילינטל רמלה", "אריה מאיר קריית גת", "נעמי שמר גן יבנה",
  "גינסבורג יבנה", "רוטברג רמת השרון", "בן גוריון נס ציונה", "אורט אריאל"
];
/** השוואת שמות בתי ספר בלי רווחים כפולים וגרשיים שונים */
export const normSchool = n => String(n || "").trim().replace(/\s+/g, " ").replace(/[׳`’]/g, "'").replace(/[״“”]/g, '"');
/** מפתח השוואה: בלי מקפים, פיסוק ורווחים כפולים */
const schoolKey = n => normSchool(n).replace(/[-–—,.()]/g, " ").replace(/\s+/g, " ").trim();
/** האם שני שמות הם אותו בית ספר (גם "אורט נעמי שמר גן יבנה" = "נעמי שמר גן יבנה", "העמק המערבי יפעת" = "העמק המערבי - יפעת") */
export const sameSchool = (a, b) => {
  const x = schoolKey(a), y = schoolKey(b);
  return x === y || (x.length > 5 && y.length > 5 && (` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `)));
};

/** קישור לתיק ההפקה הדיגיטלי המלא של הצוות (באפליקציה הראשית) */
export const portfolioAppLink = teamUid => teamUid
  ? `<a class="btn ghost sm" href="../#/view/${esc(teamUid)}" target="_blank" rel="noopener">📖 תיק ההפקה הדיגיטלי המלא</a>` : "";

/** פרטי ההגשה – משותף למורה, לבוחן ולמנהל */
export function submissionDetails(s) {
  const emb = spotifyEmbed(s.spotifyUrl);
  return `<p>${unitsPill(s.units)} · ${esc(s.schoolName || "")}</p>
    <p><b>תלמידים:</b> ${esc((s.members || []).join(", "))}</p>
    <p><b>שם הפרויקט:</b> ${esc(s.projectName || "—")}</p>
    <p><b>נושא:</b> ${nl2br(s.topic || "—")}</p>
    <p>${linkCell(s)} ${portfolioAppLink(s.teamUid || s.id)}</p>
    ${emb ? `<iframe src="${esc(emb)}" width="100%" height="152" frameborder="0" allow="encrypted-media" loading="lazy" style="border-radius:12px"></iframe>` : ""}`;
}
