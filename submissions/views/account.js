// ===== החשבון שלי: שינוי סיסמה (בוחן – מתעדכן גם העותק שהמנהל רואה) =====
import {
  auth, db, doc, setDoc, serverTimestamp, updatePassword, EmailAuthProvider, reauthenticateWithCredential, logAction
} from "../../js/firebase.js?v=20261220a";
import { modal, toast, errMsg } from "../../js/ui.js?v=20261220a";

export function openAccountModal(session) {
  const p = session.profile;
  const visible = p.role === "team" ? "הסיסמה גלויה למורה ולמנהל." : (p.role === "examiner" || p.role === "teacher") ? "הסיסמה גלויה למנהל המערכת." : "";
  const m = modal("החשבון שלי", `
    <h4>שינוי סיסמה</h4>
    <label>סיסמה נוכחית <input type="password" id="curPass"></label>
    <label>סיסמה חדשה (לפחות 6 תווים) <input type="password" id="newPass"></label>
    ${visible ? `<p class="notice small">${visible}</p>` : ""}
    <button class="btn" id="savePass">שינוי סיסמה</button>`);
  m.querySelector("#savePass").onclick = async () => {
    const cur = m.querySelector("#curPass").value, np = m.querySelector("#newPass").value;
    if (np.length < 6) return toast("הסיסמה חייבת להכיל לפחות 6 תווים", "err");
    try {
      const u = auth.currentUser;
      await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, cur));
      await updatePassword(u, np);
      if (p.role === "team") await setDoc(doc(db, "secrets", u.uid), { password: np }, { merge: true });
      if (p.role === "examiner" || p.role === "teacher") await setDoc(doc(db, "staffSecrets", u.uid), { password: np, email: u.email, updatedAt: serverTimestamp() }, { merge: true });
      logAction(p, "שינוי סיסמה");
      toast("הסיסמה עודכנה");
      m.close();
    } catch (e) { toast(errMsg(e), "err"); }
  };
}
