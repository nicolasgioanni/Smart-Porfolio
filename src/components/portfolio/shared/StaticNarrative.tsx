import type { DetailModeContent } from "@/lib/content/detailNarratives";

export function StaticNarrative({ content, title }: { content: DetailModeContent; title: string }) {
  return (
    <section className="static-narrative">
      <h3>{title}</h3>
      {content.summary ? <p>{content.summary}</p> : null}
      {content.sections.map((section) => (
        <details key={section.id}>
          <summary><span>{section.title}</span>{section.signal ? <span> — {section.signal}</span> : null}</summary>
          <p>{section.lead}</p>
          {section.details.length > 0 ? <ul>{section.details.map((detail) => <li key={detail}>{detail}</li>)}</ul> : null}
          {section.tools?.length ? <p>Tools: {section.tools.join(", ")}</p> : null}
        </details>
      ))}
    </section>
  );
}
