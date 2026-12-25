import { pageMetadata } from "@/lib/page-metadata";
import Link from "next/link";
import { projects } from "@/config/data";
import { getAllArticles } from "@/lib/markdown";
import type { Project, ProjectEvidenceLink } from "@/types";

export const metadata = pageMetadata(
  "Projects",
  "Flagship iroha-code coding agent, agent engineering, and reproducible Go, Python, and CPU model-inference experiments.",
  "/projects"
);

function defaultEvidence(project: Project): {
  links: ProjectEvidenceLink[];
  note: string;
} {
  if (project.id === "pi-go") {
    return {
      links: [
        { href: "/labs/go/agent", label: "Teaching implementation ↗" },
        { href: "/labs/go/gateway", label: "Gateway admission lab ↗" },
        { href: "/labs/engineering-labs.zip", label: "Download labs ↓", download: true },
      ],
      note: "Small teaching implementations; these files do not establish production or GPU performance.",
    };
  }
  if (project.id === "gemini-research") {
    return {
      links: [
        { href: "/labs/llm/flagship-2026", label: "2026 Flagship & Muon lab ↗" },
        { href: "/labs/llm/roofline-flash", label: "Roofline & Online Softmax lab ↗" },
        { href: "/series/llm-ai-infra", label: "Nine-part research monograph ↗" },
        { href: "/labs/engineering-labs.zip", label: "Download labs ↓", download: true },
      ],
      note: "Small teaching implementations; these files do not establish production or GPU performance.",
    };
  }
  return {
    links: [
      { href: "/labs", label: "Reproduction guide ↗" },
      { href: "/labs/llm/kv-cache", label: "Decoder & KV cache lab ↗" },
      { href: "/labs/results/cache-results.json", label: "Raw CPU measurements ↗" },
      { href: "/labs/engineering-labs.zip", label: "Download labs ↓", download: true },
    ],
    note: "Small teaching implementations; these files do not establish production or GPU performance.",
  };
}

function EvidenceLink({ link }: { link: ProjectEvidenceLink }) {
  if (link.external) {
    return (
      <a className="text-link" href={link.href} target="_blank" rel="noopener noreferrer">
        {link.label}
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    );
  }
  if (link.download) {
    return (
      <a className="text-link" href={link.href} download>
        {link.label}
      </a>
    );
  }
  if (link.href.startsWith("/labs/results/")) {
    return (
      <a className="text-link" href={link.href}>
        {link.label}
      </a>
    );
  }
  return (
    <Link className="text-link" href={link.href}>
      {link.label}
    </Link>
  );
}

export default function Projects() {
  const articles = getAllArticles();
  return (
    <div className="site-shell page-bottom">
      <header className="page-heading">
        <h1>
          Built to be
          <br />
          understood.
        </h1>
        <p>
          Projects and experiments, with their design decisions, evidence, and limits kept close to
          the code.
        </p>
      </header>
      <nav className="project-directory" aria-label="Project index">
        {projects.map((project, index) => (
          <a href={`#${project.id}`} key={project.id}>
            <span className="eyebrow">
              {String(index + 1).padStart(2, "0")} / {project.category}
            </span>
            <span>
              {project.title}
              <span aria-hidden="true">↘</span>
            </span>
          </a>
        ))}
      </nav>
      {projects.map((project, index) => {
        const evidence = project.evidence
          ? {
              links: project.evidence,
              note: project.evidenceNote ?? "",
            }
          : defaultEvidence(project);
        const relatedArticles = project.articles
          .map((slug) => articles.find((article) => article.slug === slug))
          .filter((article) => article != null);
        return (
          <article className="project-detail" id={project.id} key={project.id}>
            <div className="project-identity">
              <span className="project-folio" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <p className="eyebrow">{project.category}</p>
              <h2>{project.title}</h2>
              <div className="tags">
                {project.tags.map((tag) => (
                  <span className="tag" key={tag}>
                    {tag}
                  </span>
                ))}
              </div>
              {project.url && (
                <div className="inline-links">
                  <a
                    className="text-link"
                    href={project.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {project.urlLabel ?? "Upstream reference"} ↗
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </div>
              )}
            </div>
            <div>
              {[
                ["The problem", project.problem],
                ["The work", project.contribution],
                ["Design tradeoff", project.tradeoff],
                ["Validation", project.validation],
                ["Limits", project.limitations],
              ].map(([heading, body]) => (
                <section key={heading}>
                  <h3>{heading}</h3>
                  <p>{body}</p>
                </section>
              ))}
              <section aria-label={`${project.title} evidence`}>
                <h3>Inspect the evidence</h3>
                <div className="inline-links">
                  {evidence.links.map((link) => (
                    <EvidenceLink key={link.href} link={link} />
                  ))}
                </div>
                {evidence.note ? <p>{evidence.note}</p> : null}
              </section>
              {relatedArticles.length > 0 ? (
                <>
                  <h3>Read the accompanying work</h3>
                  <ul>
                    {relatedArticles.map((article) => (
                      <li key={article.slug}>
                        <Link className="text-link" href={`/articles/${article.slug}`}>
                          {article.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}
