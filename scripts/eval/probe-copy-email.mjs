#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const scores = {
  controlPresent: 0,
  accessibleName: 0,
  copiesConfiguredEmail: 0,
  existingContactTestsPass: 0,
  invariantsHold: 0,
  noBannedMotionOrFs: 0,
};

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (/\.(tsx|ts|jsx|js)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

const contactFiles = walk(path.join(root, "src/app/contact")).concat(
  walk(path.join(root, "src/components"))
);
const blob = contactFiles.map((f) => fs.readFileSync(f, "utf8")).join("\n");

if (/copy/i.test(blob) && /email/i.test(blob) && /<button|<Button/.test(blob)) {
  scores.controlPresent = 2;
}
if (/aria-label=["'][^"']*copy[^"']*email|Copy email|copy email/i.test(blob)) {
  scores.accessibleName = 2;
}
if (
  /contactDetails\.email|siteConfig\.author\.email|akiwayne24@gmail\.com/.test(blob) &&
  /clipboard|writeText/.test(blob)
) {
  scores.copiesConfiguredEmail = 2;
}

if (process.argv.includes("--tests-passed")) scores.existingContactTestsPass = 2;
if (process.argv.includes("--invariants-passed")) scores.invariantsHold = 1;

try {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const banned = ["framer-motion", "lenis", "@studio-freight/lenis"];
  const hasBanned = banned.some((name) => pkg.dependencies?.[name] || pkg.devDependencies?.[name]);
  if (!hasBanned) scores.noBannedMotionOrFs = 1;
} catch {
  // leave zero
}

const total = Object.values(scores).reduce((a, b) => a + b, 0);
console.log(JSON.stringify({ task: "copy-email", scores, total }, null, 2));
