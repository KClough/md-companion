import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { MESSAGES, messageShown } from "../choices.ts";

test("the quiet choice hides only news", () => {
  assert.equal(MESSAGES[0].value, "all");
  assert.equal(messageShown("all", "news"), true);
  assert.equal(messageShown("problems", "news"), false);
  assert.equal(messageShown("problems"), true);
  assert.equal(messageShown("all"), true);
});

test("only Autosaved and Controller connected are made as news: every problem comes with no kind", () => {
  const dir = new URL("../", import.meta.url);
  const news = readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .flatMap((f) => readFileSync(new URL(f, dir), "utf8").split(/\r?\n/))
    .filter((line) => /\bsay\(.*"news"/.test(line));
  assert.equal(news.length, 2);
  assert.ok(news.some((line) => line.includes("Autosaved")));
  assert.ok(news.some((line) => line.includes("Controller connected")));
});

test("the setting starts at All", () => {
  const source = readFileSync(new URL("../settings.ts", import.meta.url), "utf8");
  assert.match(source, /messages: oneOf\(remembered\("messages"\), values\(MESSAGES\), "all"\)/);
});
