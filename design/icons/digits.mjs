const ON = { 0: "abcdef", 1: "bc", 2: "abdeg", 3: "abcdg", 4: "bcfg", 5: "acdfg", 6: "acdefg", 7: "abc", 8: "abcdefg", 9: "abcdfg", A: "abcefg", C: "adef" };

/**
 * Семисегментні цифри як багатокутники навколо нуля (y — донизу).
 * w × h — розмір цифри, t — товщина сегмента. «1» займає лише свій сегмент.
 */
export function digits(text, w, h, t) {
  const g = t * 0.07;
  const k = t / 2;
  const gap = t * 0.95;
  const width = (c) => (c === "." || c === ":" ? t : c === "1" ? t : w);
  let x = -([...text].reduce((n, c) => n + width(c) + gap, 0) - gap) / 2;
  const across = (y) => [
    [x + g + k, y],
    [x + g + t, y - k],
    [x + w - g - t, y - k],
    [x + w - g - k, y],
    [x + w - g - t, y + k],
    [x + g + t, y + k],
  ];
  const along = (px, y0, y1) => [
    [px, y0 + g],
    [px + k, y0 + g + k],
    [px + k, y1 - g - k],
    [px, y1 - g],
    [px - k, y1 - g - k],
    [px - k, y0 + g + k],
  ];
  const top = -h / 2 + k;
  const bottom = h / 2 - k;
  const out = [];
  for (const c of text) {
    if (c === ".") {
      out.push([
        [x, bottom - k],
        [x + t, bottom - k],
        [x + t, bottom + k],
        [x, bottom + k],
      ]);
    } else if (c === ":") {
      for (const y of [-h * 0.2, h * 0.2]) {
        out.push([
          [x, y - k],
          [x + t, y - k],
          [x + t, y + k],
          [x, y + k],
        ]);
      }
    } else if (c === "+") {
      const a = w * 0.42;
      const m = x + w / 2;
      const arms = [m - k, -k, m - k, -a, m + k, -a, m + k, -k, m + a, -k, m + a, k, m + k, k, m + k, a, m - k, a, m - k, k, m - a, k, m - a, -k];
      out.push(Array.from({ length: 12 }, (_, i) => [arms[2 * i], arms[2 * i + 1]]));
    } else {
      const left = x + k;
      const right = x + width(c) - k;
      for (const s of ON[c]) {
        if (s === "a") out.push(across(top));
        else if (s === "g") out.push(across(0));
        else if (s === "d") out.push(across(bottom));
        else out.push(along(s === "f" || s === "e" ? left : right, s === "f" || s === "b" ? top : 0, s === "f" || s === "b" ? 0 : bottom));
      }
    }
    x += width(c) + gap;
  }
  return out;
}
