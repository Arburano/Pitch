import assert from "node:assert/strict";
import test from "node:test";
import { xmlProblem } from "./check-xml.mjs";

test("accepts a usual Android resource", () => {
  const ok = `<?xml version="1.0" encoding="utf-8"?>
<!-- colours - of the window -->
<resources xmlns:tools='http://schemas.android.com/tools'>
  <color name="bg">#0B0C10</color>
  <string name="a">A &amp; B &#8211; <b>c</b> <![CDATA[<raw> & text]]></string>
  <item name="x" tools:ignore="A > B" />
</resources>
`;
  assert.equal(xmlProblem(ok), null);
});

test("finds what breaks the resource compiler, with the line", () => {
  const cases = [
    ["<a>\n<!-- one -- two -->\n</a>", 2, /inside a comment/],
    ["<a>\n<!-- x --->\n</a>", 2, /inside a comment/],
    ["<a>\n<b>\n</a>", 3, /closes <b> \(line 2\)/],
    ["<a>\n<b/>", 1, /<a> is not closed/],
    ["<a>x & y</a>", 1, /bare &/],
    ['<a b="x & y"/>', 1, /bare & in the attribute b/],
    ["<a b=1/>", 1, /no quoted value/],
    ['<a b="1" b="2"/>', 1, /repeated/],
    ['<a b="1"c="2"/>', 1, /no space/],
    ["<a/>\n<b/>", 2, /second root/],
    ["\n<?xml version='1.0'?>\n<a/>", 2, /must come first/],
    ["<!-- only -->", 1, /no root/],
  ];
  for (const [source, line, message] of cases) {
    const problem = xmlProblem(source);
    assert.ok(problem, source);
    assert.equal(problem.line, line, source);
    assert.match(problem.message, message);
  }
});
