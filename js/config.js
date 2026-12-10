// ===== הגדרות Firebase =====
// החליפו את הערכים בערכים מתוך Firebase Console:
// Project settings → General → Your apps → Web app → SDK setup and configuration
export const firebaseConfig = {
  apiKey: "AIzaSyD2T8UggW6tQ9nQYsLU0ZOfLU1dKY9XzbE",
  authDomain: "tikhafaka.firebaseapp.com",
  projectId: "tikhafaka",
  storageBucket: "tikhafaka.firebasestorage.app",
  messagingSenderId: "577428437973",
  appId: "1:577428437973:web:a081626748965636f91b5c",
  measurementId: "G-7W5P1WSVB0"
};

// שם האפליקציה כפי שיוצג בכותרת
export const APP_NAME = "סטודיו פודקאסט";

// סיומת לכתובות הדוא"ל הפנימיות של צוותי התלמידים (לא נשלח אליהן דואר)
export const TEAM_EMAIL_DOMAIN = "teams.podcast-studio.app";

// חשבון המנהל: נכנסים אליו עם סיסמה בלבד (מסך "כניסת מנהל").
// אם משנים את הכתובת – יש לעדכן אותה גם בקובץ firestore.rules
export const ADMIN_EMAIL = "admin@teams.podcast-studio.app";
