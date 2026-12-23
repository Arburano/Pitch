/**
 * «Колірний світ» розділу (design/study/v4, tokens.css): книги й «Сьогодні» — синій, мови — червоний,
 * мозок — жовтий, курси — зелений. AppLayout ставить його на <html data-world>, токени міняються самі.
 */
export type World = "blue" | "red" | "yellow" | "green";

export function worldOf(pathname: string): World {
  if (pathname.startsWith("/languages")) return "red";
  if (pathname.startsWith("/brain")) return "yellow";
  if (pathname.startsWith("/courses")) return "green";
  return "blue";
}
