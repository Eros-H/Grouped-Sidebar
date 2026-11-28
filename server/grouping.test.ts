import assert from "node:assert/strict";
import test from "node:test";
import {
  compareGroups,
  compareProjectsByOrder,
  computeVerticalDropIndex,
  inferGroupFromPath,
  moveKeyToIndex,
  reorderKeys,
  resolveProjectGroup,
  splitPrefixedName,
  stripMatchingPrefix,
} from "../shared/grouping.ts";
import { DEFAULT_SIDEBAR_CONFIG } from "../shared/settings.ts";
import { detectImageMime } from "./project-icons.ts";

test("resolveProjectGroup groups by prefix and strips redundant prefix", () => {
  const res = resolveProjectGroup(
    { id: "prj_1", displayName: "Acme · Web App", rootPath: "/home/me/repos/acme/web-app" },
    DEFAULT_SIDEBAR_CONFIG,
  );
  assert.equal(res.group, "Acme");
  assert.equal(res.shortName, "Web App");
});

test("resolveProjectGroup preserves company grouping from folder path even after prefix is removed", () => {
  const res = resolveProjectGroup(
    { id: "prj_2", displayName: "Mobile App", rootPath: "/home/me/repos/globex/mobile-app" },
    DEFAULT_SIDEBAR_CONFIG,
  );
  assert.equal(res.group, "Globex");
  assert.equal(res.shortName, "Mobile App");
});

test("inferGroupFromPath title-cases nested parent folders and ignores top-level or hidden folders", () => {
  assert.equal(inferGroupFromPath("/home/me/repos/initech/billing-api"), "Initech");
  assert.equal(inferGroupFromPath("/home/me/repos/open-source/cli-tool"), "Open Source");
  assert.equal(inferGroupFromPath("C:\\Users\\me\\repos\\acme\\web-app"), "Acme");
  assert.equal(inferGroupFromPath("/home/me/repos/dotfiles"), null);
  assert.equal(inferGroupFromPath("/home/me/repos/.worktrees/web-app"), null);
});

test("resolveProjectGroup falls back to the default group", () => {
  const res = resolveProjectGroup(
    { id: "prj_3", displayName: "dotfiles", rootPath: "/home/me/repos/dotfiles" },
    DEFAULT_SIDEBAR_CONFIG,
  );
  assert.equal(res.group, "Personal");
  assert.equal(res.shortName, "dotfiles");
});

test("resolveProjectGroup honors explicit project overrides and custom rules", () => {
  const config = {
    ...DEFAULT_SIDEBAR_CONFIG,
    projectGroups: { prj_x: "Custom Co" },
    rules: [{ match: "/special/", group: "Special" }],
  };
  assert.equal(
    resolveProjectGroup({ id: "prj_x", displayName: "Foo", rootPath: "/root/repos/foo" }, config).group,
    "Custom Co",
  );
  assert.equal(
    resolveProjectGroup({ id: "prj_y", displayName: "Bar", rootPath: "/root/special/bar" }, config).group,
    "Special",
  );
});

test("splitPrefixedName and stripMatchingPrefix handle middle dot and slash", () => {
  assert.deepEqual(splitPrefixedName("Paseo · Usage Metrics"), {
    prefix: "Paseo",
    rest: "Usage Metrics",
  });
  assert.equal(stripMatchingPrefix("Globex · Mobile App", "Globex"), "Mobile App");
  assert.equal(stripMatchingPrefix("Initech - Billing API", "Initech"), "Billing API");
  assert.equal(stripMatchingPrefix("Other · Foo", "Acme"), "Other · Foo");
});

test("compareGroups puts preferred groups first and sorts remaining alphabetically", () => {
  const groups = ["Zebra", "Acme", "Personal", "Alpha", "Globex"];
  const sorted = [...groups].sort((a, b) => compareGroups(a, b, ["Personal", "Acme", "Globex"]));
  assert.deepEqual(sorted, ["Personal", "Acme", "Globex", "Alpha", "Zebra"]);
});

test("compareProjectsByOrder honors custom project order and falls back alphabetically", () => {
  const items = [
    { id: "p_a", shortName: "Alpha" },
    { id: "p_b", shortName: "Beta" },
    { id: "p_c", shortName: "Charlie" },
    { id: "p_d", shortName: "Delta" },
  ];
  const sorted = [...items].sort((a, b) => compareProjectsByOrder(a, b, ["p_c", "p_a"]));
  assert.deepEqual(
    sorted.map((p) => p.id),
    ["p_c", "p_a", "p_b", "p_d"],
  );
});

test("reorderKeys moves items cleanly before or after target", () => {
  assert.deepEqual(reorderKeys(["a", "b", "c", "d"], "d", "b", "before"), ["a", "d", "b", "c"]);
  assert.deepEqual(reorderKeys(["a", "b", "c", "d"], "a", "c", "after"), ["b", "c", "a", "d"]);
  assert.deepEqual(reorderKeys(["a", "b"], "x", "b", "before"), ["a", "x", "b"]);
});

test("moveKeyToIndex and computeVerticalDropIndex calculate sortable positions", () => {
  assert.deepEqual(moveKeyToIndex(["a", "b", "c", "d"], "a", 2), ["b", "c", "a", "d"]);
  assert.deepEqual(moveKeyToIndex(["a", "b", "c", "d"], "d", 0), ["d", "a", "b", "c"]);
  assert.equal(computeVerticalDropIndex([100, 200, 300], 50), 0);
  assert.equal(computeVerticalDropIndex([100, 200, 300], 150), 1);
  assert.equal(computeVerticalDropIndex([100, 200, 300], 350), 3);
});

test("detectImageMime identifies PNG and SVG payloads", () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.equal(detectImageMime(png), "image/png");
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  assert.equal(detectImageMime(svg), "image/svg+xml");
});
