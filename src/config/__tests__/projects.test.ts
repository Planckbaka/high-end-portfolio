import { projects } from "@/config/data";

describe("projects catalog", () => {
  it("leads with the flagship iroha-code repository", () => {
    expect(projects[0]?.id).toBe("iroha-code");
    expect(projects[0]?.title).toBe("iroha-code");
    expect(projects[0]?.url).toBe("https://github.com/Planckbaka/iroha-code");
    expect(projects[0]?.category).toMatch(/flagship/i);
  });

  it("keeps the existing project ids after the flagship entry", () => {
    expect(projects.map((project) => project.id)).toEqual([
      "iroha-code",
      "gemini-research",
      "pi-go",
      "engineering-labs",
    ]);
  });

  it("describes iroha-code with verified public facts only", () => {
    const iroha = projects.find((project) => project.id === "iroha-code");
    expect(iroha).toBeDefined();
    const copy = [
      iroha?.description,
      iroha?.problem,
      iroha?.contribution,
      iroha?.tradeoff,
      iroha?.validation,
      iroha?.limitations,
      iroha?.evidenceNote,
      ...(iroha?.tags ?? []),
    ].join(" ");
    expect(copy).toContain("Go 1.26");
    expect(copy).toContain("Apache-2.0");
    expect(copy).toContain("Lipgloss");
    expect(copy).toContain("Glamour");
    expect(copy).toContain("go install github.com/Planckbaka/iroha-code/cmd/iroha@main");
    expect(copy).not.toMatch(/bubble tea/i);
    expect(copy).not.toMatch(/\bstars?\b/i);
    expect(iroha?.evidence?.map((link) => link.href)).toEqual([
      "https://github.com/Planckbaka/iroha-code",
      "https://github.com/Planckbaka/iroha-code/releases",
    ]);
  });
});
