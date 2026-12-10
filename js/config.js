// ===== הגדרות Firebase =====
// החליפו את הערכים בערכים מתוך Firebase Console:
// Project settings → General → Your apps → Web app → SDK setup and configuration
export const firebaseConfig = {
  apiKey: "REPLACE_ME",
  authDomain: "REPLACE_ME.firebaseapp.com",
  projectId: "REPLACE_ME",
  storageBucket: "REPLACE_ME.appspot.com",
  messagingSenderId: "REPLACE_ME",
  appId: "REPLACE_ME"
};

// שם האפליקציה כפי שיוצג בכותרת
export const APP_NAME = "סטודיו פודקאסט";

// סיומת לכתובות הדוא"ל הפנימיות של צוותי התלמידים (לא נשלח אליהן דואר)
export const TEAM_EMAIL_DOMAIN = "teams.podcast-studio.app";

// חשבון המנהל: נכנסים אליו עם סיסמה בלבד (מסך "כניסת מנהל").
// אם משנים את הכתובת – יש לעדכן אותה גם בקובץ firestore.rules
export const ADMIN_EMAIL = "admin@teams.podcast-studio.app";
