// ===== הרשאות משולבות: מורה שקיבל מהמנהל גם הרשאת בוחן =====
export const isApproved = p => p && p.status === "approved";
/** האם המשתמש רשאי לבחון ולתת ציון (בוחן ותיק, או מורה שהמנהל הפעיל לו הרשאת בוחן) */
export const canExamine = p => isApproved(p) && (p.role === "examiner" || (p.role === "teacher" && p.examiner === true));
/** בתי הספר שבהם המשתמש בוחן */
export const examSchoolsOf = p => (p?.role === "examiner" ? p.schoolIds : p?.examSchoolIds) || [];
