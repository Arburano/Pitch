PASS

Re-check after switch to fast-xml-parser 5.12.1 (license MIT, verified in node_modules/fast-xml-parser/package.json).
- Backtracking: malformed tag with 24/40/5000 attributes -> BadResponse "Not a feed" in <=1 ms (was 1.3 s / hang).
- Double entities: `AT&amp;amp;T` -> "AT&amp;T"; `&amp;lt;b&amp;gt;` -> "&lt;b&gt;" (decoded once); CDATA description with &amp; -> "x & y".
- Prefixed Atom (`a:feed/a:entry`) now yields the entry; mixed CDATA/text title -> "a b c".
- Check: biome clean, tsc clean, vitest 45/45 pass. Out-of-scope files belong to other tasks.
Remaining (non-blocking): truncated feed (unclosed tags) is accepted leniently and returns entries parsed so far.
