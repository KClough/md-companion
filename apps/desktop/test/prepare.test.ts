// The PC program takes its version from the Android build, so About shows the same number on both.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { appVersion, checkElectronVersion, devName, electronFuses, packVersion } from "../prepare.ts";

test("the version is the Android build's versionName", () => {
  assert.equal(appVersion('{"version": "0.26.0"}'), "0.26");
  assert.equal(appVersion('{"version": "0.26.1"}'), "0.26.1");
  assert.match(appVersion(), /^\d+\.\d+/);
  assert.throws(() => appVersion('{"name": "x"}'));
});

test("a private build is named by --dev, and the packer gets three numbers", () => {
  assert.equal(devName(["node", "pack.ts", "--linux"]), "");
  assert.equal(devName(["node", "pack.ts", "--dev", "0.71-dev1", "--linux"]), "0.71-dev1");
  for (const bad of ["0.71", "0.71-dev", "../0.71-dev1", "--linux"]) assert.throws(() => devName(["--dev", bad]), /--dev/);
  assert.throws(() => devName(["--dev"]), /--dev/);
  assert.equal(packVersion("0.70"), "0.70.0");
  assert.equal(packVersion("0.70.1"), "0.70.1");
  assert.equal(packVersion("0.71-dev1"), "0.71.0-dev1");
});

test("launch and packaging require the pinned Electron version and lock down Node entry points", () => {
  const pin = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")).devDependencies.electron;
  checkElectronVersion(pin);
  assert.throws(() => checkElectronVersion("0.0.0"), /Electron/);
  assert.equal(electronFuses.runAsNode, false);
  assert.equal(electronFuses.enableNodeOptionsEnvironmentVariable, false);
  assert.equal(electronFuses.enableNodeCliInspectArguments, false);
});
