// The built page's script holds no comments and no unneeded whitespace, and otherwise equals its source.

import { test } from "node:test";
import assert from "node:assert/strict";
import { shorten } from "../cli/shorten.ts";

const short = (js: string) => shorten("a.ts", js);
/** The opening of an expression inside a template. */
const IN = "$" + "{";

test("notes and needless blanks go, line ends stay one of each run", () => {
  assert.equal(short("// top\n\nconst a = 1; // one\n\n\n/* two\n lines */\n  const   b = a + 2;\n"), "const a=1;\nconst b=a+2;");
  assert.equal(short("return /* note\n */ 5;"), "return\n5;", "a note over a line's end is a line's end");
  assert.equal(short("a + +b - -c + ++d; a++ + b"), "a+ +b- -c+ ++d;a++ +b");
  assert.equal(short("1 .x; 0.5 + .5; typeof x in y"), "1 .x;0.5+.5;typeof x in y");
});

test("what looks like a note in a string, a template or a pattern stays", () => {
  for (const js of [
    'a="http://x/*y*/  z";',
    "a='it\\'s // here';",
    `a=\`p { /* css */  top: 0 } // ${IN}b+\`//  ${IN}c}/* */\`}  // \`;`,
    "a=`$ \\` \\${ // `;",
    'a=/[/]\\/\\/* "/g.test(b);',
    "if(a)/ \\/\\/ '/.test(b);",
    "return/  '/;",
  ])
    assert.equal(short(js), js);
  assert.equal(short(`a = \`${IN}{ b: 1 }.b /* n */ } //\`;`), `a=\`${IN}{b:1}.b} //\`;`);
});

test("a division is no pattern", () => {
  assert.equal(short("a / b; // it's\nc"), "a / b;\nc");
  assert.equal(short("(a + b) / 2; // /\nx[1] / y++ / 3 // '"), "(a+b) / 2;\nx[1] / y++ / 3");
  assert.equal(short("x.return / 2; // /"), "x.return / 2;");
});

test("what cannot be read for certain stops the build with the file's name", () => {
  assert.throws(() => short("a = {} / 2 / 1;"), /a\.ts: a division or a pattern/);
  assert.throws(() => short("a = `b"), /a\.ts: a template without an end/);
  assert.throws(() => short("a = (1;"), /a\.ts: a bracket/);
});
