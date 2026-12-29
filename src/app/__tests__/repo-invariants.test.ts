import { execFileSync } from "node:child_process";
import { join } from "node:path";

describe("repository invariants", () => {
  it("holds the contracts previously stated only in agent docs", () => {
    const script = join(__dirname, "..", "..", "..", "scripts", "check-invariants.mjs");
    const output = execFileSync(process.execPath, [script], { encoding: "utf8" });
    expect(output).toMatch(/Repository invariants verified/);
  });
});
