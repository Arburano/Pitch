/**
 * План поверх застосунків, що відволікають, на час задачі (W8k, docs/workspace/PROACTIVE.md
 * «Реалізація W8k»): режими й список того, поверх чого вікно не показується ніколи. Саме вікно —
 * на Android, у плагіні `lifeos-focus`.
 */

export const FOCUS_MODES = ["off", "remind", "plan"] as const;
export type FocusMode = (typeof FOCUS_MODES)[number];

/**
 * Вікна не буде за жодних налаштувань. Двійник `FocusGate.NEVER` у Kotlin (звіряється через
 * `fixtures/never-block.json` плагіна); головний екран, телефон, SMS і клавіатури саме цього
 * телефона плагін додає сам.
 */
export const NEVER_BLOCK: ReadonlySet<string> = new Set([
  // Сам Workspace.
  "app.lifeos.workspace",
  // Система й налаштування: вихід завжди відкритий.
  "android",
  "com.android.systemui",
  "com.android.settings",
  "com.samsung.android.lool",
  "com.miui.securitycenter",
  "com.android.intentresolver",
  // Дзвінки, екстрена допомога, SMS.
  "com.android.phone",
  "com.android.server.telecom",
  "com.android.incallui",
  "com.android.dialer",
  "com.google.android.dialer",
  "com.samsung.android.dialer",
  "com.samsung.android.incallui",
  "com.android.emergency",
  "com.android.cellbroadcastreceiver",
  "com.google.android.cellbroadcastreceiver",
  "com.google.android.apps.safetyhub",
  "com.sec.android.app.safetyassistance",
  "com.android.mms",
  "com.android.messaging",
  "com.google.android.apps.messaging",
  "com.samsung.android.messaging",
  // Встановлення й дозволи.
  "com.android.packageinstaller",
  "com.google.android.packageinstaller",
  "com.miui.packageinstaller",
  "com.samsung.android.packageinstaller",
  "com.android.permissioncontroller",
  "com.google.android.permissioncontroller",
  // Поширені головні екрани.
  "com.android.launcher3",
  "com.google.android.apps.nexuslauncher",
  "com.sec.android.app.launcher",
  "com.miui.home",
  "com.mi.android.globallauncher",
  // Поширені клавіатури.
  "com.google.android.inputmethod.latin",
  "com.samsung.android.honeyboard",
  "com.touchtype.swiftkey",
]);

export const isNeverBlocked = (pkg: string): boolean => NEVER_BLOCK.has(pkg);
