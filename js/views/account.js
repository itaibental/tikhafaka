import {
  auth, db, doc, setDoc, updateDoc, writeBatch, updatePassword, EmailAuthProvider, reauthenticateWithCredential, logAction
} from "../firebase.js?v=20261220a";
import { esc, modal, toast, errMsg } from "../ui.js?v=20261220a";
import { refreshSession } from "../app.js?v=20261220a";
import { isFullName } from "../teams.js?v=20261220a";

export function openAccountModal(session) {
  const p = session.profile;
  const isTeam = p.role === "team";
  const members = p.members || [];
  const m = modal("החשבון שלי", `
    ${isTeam ? `
      <h4>חברי הצוות</h4>
      ${[0, 1, 2].map(i => `<label>שם מלא – תלמיד/ה ${i + 1} <input data-member="${i}" value="${esc(members[i] || "")}" maxlength="60" placeholder="שם פרטי ושם משפחה"></label>`).join("")}
      <button class="btn ghost" id="saveMembers">שמירת שמות</button><hr>` : ""}
    <h4>שינוי סיסמה</h4>
    <label>סיסמה נוכחית <input type="password" id="curPass"></label>
    <label>סיסמה חדשה (לפחות 6 תווים) <input type="password" id="newPass"></label>
    ${isTeam ? `<p class="notice small">הסיסמה גלויה למורה ולמנהל.</p>` : ""}
    <button class="btn" id="savePass">עדכון סיסמה</button>`);

  if (isTeam) m.querySelector("#saveMembers").onclick = async () => {
    const newMembers = [...m.querySelectorAll("[data-member]")].map(i => i.value.trim()).filter(Boolean);
    if (!newMembers.length) return toast("יש להזין לפחות שם אחד", "err");
    if (newMembers.some(n => !isFullName(n))) return toast("יש לכתוב שם מלא – שם פרטי ושם משפחה", "err");
    const displayName = newMembers.join(", ");
    const uid = auth.currentUser.uid;
    try {
      const b = writeBatch(db);
      b.update(doc(db, "users", uid), { members: newMembers, displayName });
      b.update(doc(db, "teamDirectory", uid), { members: newMembers, displayName });
      b.update(doc(db, "projects", uid), { members: newMembers, displayName });
      await b.commit();
      toast("השמות עודכנו");
      m.close();
      refreshSession();
    } catch (e) { toast(errMsg(e), "err"); }
  };

  m.querySelector("#savePass").onclick = async () => {
    const cur = m.querySelector("#curPass").value, np = m.querySelector("#newPass").value;
    if (np.length < 6) return toast("הסיסמה חייבת להכיל לפחות 6 תווים", "err");
    try {
      const user = auth.currentUser;
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, cur));
      await updatePassword(user, np);
      if (isTeam) await updateDoc(doc(db, "secrets", user.uid), { password: np });
      if (p.role === "teacher" || p.role === "examiner") await setDoc(doc(db, "staffSecrets", user.uid), { password: np, email: user.email }, { merge: true }).catch(e => console.warn(e));
      logAction(p, "שינוי סיסמה");
      toast("הסיסמה עודכנה");
      m.close();
    } catch (e) { toast(errMsg(e), "err"); }
  };
}
