/**
 * Колір категорії — палітра `--c-cat-1..8` (tokens.css). Класи перелічені повністю,
 * щоб Tailwind їх знайшов; слот поза 1..8 — сланець (8).
 */
const BG = [
  "bg-[var(--c-cat-1)]",
  "bg-[var(--c-cat-2)]",
  "bg-[var(--c-cat-3)]",
  "bg-[var(--c-cat-4)]",
  "bg-[var(--c-cat-5)]",
  "bg-[var(--c-cat-6)]",
  "bg-[var(--c-cat-7)]",
  "bg-[var(--c-cat-8)]",
] as const;

const slotIndex = (slot: number | null | undefined) =>
  slot && slot >= 1 && slot <= 8 ? slot - 1 : 7;

export const catBg = (slot: number | null | undefined): string => BG[slotIndex(slot)] ?? BG[7];
export const catVar = (slot: number | null | undefined) => `var(--c-cat-${slotIndex(slot) + 1})`;

/** Іконки типових категорій (`fin_category.icon`) → Material Symbols. */
const ICONS: Record<string, string> = {
  home: "home",
  "shopping-cart": "shopping_cart",
  coffee: "local_cafe",
  bus: "directions_bus",
  gamepad: "sports_esports",
  "heart-pulse": "ecg_heart",
  "shopping-bag": "shopping_bag",
  plane: "flight",
  repeat: "autorenew",
  dots: "more_horiz",
  briefcase: "work",
  laptop: "laptop_mac",
  percent: "percent",
  gift: "redeem",
  "credit-card": "credit_card",
  payments: "payments",
  // Рахунки заощаджень (демо F8 і рахунки, створені на екрані «Заощадження»).
  monitoring: "monitoring",
  account_balance: "account_balance",
  currency_bitcoin: "currency_bitcoin",
  savings: "savings",
};

/** Іконки на вибір у редакторі категорії (Налаштування, F9) — зберігаються як імена Material. */
export const CATEGORY_ICON_CHOICES = [
  "home",
  "shopping_cart",
  "local_cafe",
  "restaurant",
  "directions_bus",
  "local_taxi",
  "local_gas_station",
  "sports_esports",
  "movie",
  "ecg_heart",
  "medication",
  "fitness_center",
  "shopping_bag",
  "checkroom",
  "flight",
  "autorenew",
  "school",
  "menu_book",
  "pets",
  "child_care",
  "phone_iphone",
  "wifi",
  "bolt",
  "work",
  "laptop_mac",
  "percent",
  "redeem",
  "savings",
  "more_horiz",
  "category",
] as const;

/** Також типи рахунків з Налаштувань (`ACCOUNT_ICON`). */
const MATERIAL = new Set<string>([
  ...CATEGORY_ICON_CHOICES,
  "credit_card",
  "account_balance_wallet",
]);

export const materialIcon = (icon: string | null | undefined, fallback = "category") =>
  (icon && (ICONS[icon] ?? (MATERIAL.has(icon) ? icon : undefined))) || fallback;
