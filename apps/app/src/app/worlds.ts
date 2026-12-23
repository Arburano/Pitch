/**
 * «Колірний світ» розділу (design/study/v4, tokens.css): книги й «Сьогодні» — синій, мови — червоний,
 * мозок — жовтий. AppLayout ставить його на <html data-world>, токени міняються самі.
 */
export type World = "blue" | "red" | "yellow";

export function worldOf(pathname: string): World {
  if (pathname.startsWith("/languages")) return "red";
  if (pathname.startsWith("/brain")) return "yellow";
  return "blue";
}
