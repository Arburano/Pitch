// Android resources and manifests are compiled only by Gradle, minutes into the APK build in CI.
// This catches XML that is not well-formed (an unclosed tag, `--` inside a comment, a bare `&`)
// in a moment, as part of `pnpm lint`. It does not check Android's own rules.
//
//   node scripts/check-xml.mjs [file.xml …]      without files — every tracked Android XML
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TRACKED = ["plugins/**/*.xml", "apps/*/src-tauri/gen/android/**/*.xml"];
const NAME = /^[\p{L}_:][\p{L}\p{N}_:.-]*/u;
const ENTITY = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/;

/** First problem as `{ line, message }`, or null when the document is well-formed. */
export function xmlProblem(source) {
  const text = source.replace(/^\uFEFF/, "");
  const at = (i, message) => ({ line: text.slice(0, i).split("\n").length, message });
  const open = [];
  let rootSeen = false;
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "<") {
      const end = text.indexOf("<", i);
      const chunk = text.slice(i, end < 0 ? text.length : end);
      if (open.length === 0 && chunk.trim()) {
        return at(i + chunk.search(/\S/), "text outside the root element");
      }
      const bad = chunk.search(ENTITY);
      if (bad >= 0) return at(i + bad, "bare & — write &amp;");
      i += chunk.length;
      continue;
    }
    if (text.startsWith("<!--", i)) {
      const end = text.indexOf("--", i + 4);
      if (end < 0) return at(i, "comment is not closed");
      if (text[end + 2] !== ">") return at(end, "-- inside a comment");
      i = end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", i)) {
      const end = text.indexOf("]]>", i);
      if (end < 0) return at(i, "CDATA is not closed");
      if (open.length === 0) return at(i, "text outside the root element");
      i = end + 3;
      continue;
    }
    if (text.startsWith("<?", i)) {
      const end = text.indexOf("?>", i);
      if (end < 0) return at(i, "<? is not closed");
      if (/^<\?xml\s/.test(text.slice(i, i + 6)) && i > 0) {
        return at(i, "the XML declaration must come first");
      }
      i = end + 2;
      continue;
    }
    if (text.startsWith("<!DOCTYPE", i)) return at(i, "DOCTYPE is not used in Android resources");

    const closing = text[i + 1] === "/";
    let p = i + (closing ? 2 : 1);
    const name = NAME.exec(text.slice(p, p + 200))?.[0];
    if (!name) return at(i, "bare < — write &lt;");
    p += name.length;
    if (closing) {
      const end = /^\s*>/.exec(text.slice(p));
      if (!end) return at(i, `</${name} is not closed`);
      const last = open.pop();
      if (last?.name !== name) {
        return at(
          i,
          last ? `</${name}> closes <${last.name}> (line ${last.line})` : `extra </${name}>`,
        );
      }
      i = p + end[0].length;
      continue;
    }
    if (open.length === 0 && rootSeen) return at(i, "a second root element");
    rootSeen = true;
    const seen = new Set();
    for (;;) {
      const gap = /^\s*/.exec(text.slice(p))[0].length;
      p += gap;
      if (text.startsWith("/>", p)) {
        p += 2;
        break;
      }
      if (text[p] === ">") {
        open.push({ name, line: at(i, "").line });
        p += 1;
        break;
      }
      const attr = NAME.exec(text.slice(p, p + 200))?.[0];
      if (!attr) return at(p < text.length ? p : i, `<${name}> is not closed`);
      if (gap === 0) return at(p, `no space before the attribute ${attr}`);
      if (seen.has(attr)) return at(p, `the attribute ${attr} is repeated`);
      seen.add(attr);
      const value = /^\s*=\s*("[^"<]*"|'[^'<]*')/.exec(text.slice(p + attr.length));
      if (!value) return at(p, `the attribute ${attr} has no quoted value`);
      if (ENTITY.test(value[1])) return at(p, `bare & in the attribute ${attr} — write &amp;`);
      p += attr.length + value[0].length;
    }
    i = p;
  }
  if (open.length > 0)
    return { line: open.at(-1).line, message: `<${open.at(-1).name}> is not closed` };
  return rootSeen ? null : { line: 1, message: "no root element" };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    // New files too: the check should fail before the commit, not after it.
    const args = ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--"];
    const out = execFileSync("git", [...args, ...TRACKED.map((g) => `:(glob)${g}`)], {
      encoding: "utf8",
    });
    files.push(...out.split("\0").filter(Boolean));
  }
  let bad = 0;
  for (const file of files) {
    let source;
    try {
      source = readFileSync(file, "utf8");
    } catch (e) {
      // Deleted but not committed yet.
      if (e.code === "ENOENT") continue;
      throw e;
    }
    const problem = xmlProblem(source);
    if (!problem) continue;
    bad++;
    console.error(`${file}:${problem.line}: ${problem.message}`);
  }
  if (bad > 0) process.exit(1);
  console.log(`Android XML: ${files.length} files are well-formed`);
}
