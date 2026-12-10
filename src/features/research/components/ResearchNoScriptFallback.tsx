import type { ResearchItem } from "@/content/types";
import { GlassIconLink } from "@/components/glass/GlassIconLink";
import { PageContainer } from "@/components/layout/PageContainer";
import { EmptyState } from "@/components/portfolio/shared/EmptyState";
import { StaticNarrative } from "@/components/portfolio/shared/StaticNarrative";
import {
  getResearchDisplayTitle,
  getResearchFormalTitle,
  getResearchModeContent,
  getResearchVisibleResources
} from "@/features/research/content/researchNarratives";
import { getResearchGraphicalAbstract } from "@/features/research/content/researchGraphicalAbstracts";
import { getResearchVideo } from "@/features/research/content/researchVideos";
import { getLinkKind } from "@/lib/content/displayHelpers";
import { routeHeaderContent } from "@/lib/content/routeHeaderContent";

export function ResearchNoScriptFallback({ items }: { items: ResearchItem[] }) {
  const header = routeHeaderContent["/research"];
  return (
    <PageContainer title={header.title} description={header.description} className="page-container--research" introVariant="panel" motionEnabled={false}>
      <div className="research-list">
        {items.length === 0 ? <EmptyState message="Research entries will appear here when content is available." /> : null}
        {items.map (item => {
          const abstract = getResearchGraphicalAbstract(item);
          const video = getResearchVideo(item);
          const title = getResearchDisplayTitle(item);
          const formalTitle = getResearchFormalTitle(item);
          const { links, pendingLinks } = getResearchVisibleResources(item);
          return (
            <article className="glass-surface glass-surface--default research-project" id={item.id} key={item.id}>
              <div className="research-project__visual">
                {abstract ? (
                  <figure>
                    <a href={abstract.src}>
                      <img className="research-abstract__thumbnail" src={abstract.src} alt={abstract.alt} width={abstract.width} height={abstract.height} />
                    </a>
                    <figcaption><a href={abstract.src}>{abstract.displayTitle}</a></figcaption>
                  </figure>
                ) : null}
                {video ? (
                  <figure>
                    <figcaption>{video.displayTitle}</figcaption>
                    <video className="research-video-player__media" aria-label={`${title} supplementary workflow video`} controls preload="metadata" playsInline poster={abstract?.src} width={video.width} height={video.height}>
                      <source src={video.src} type={video.mimeType} />
                      <track kind="captions" src={video.captionsSrc} srcLang="en" label="English" default />
                    </video>
                  </figure>
                ) : null}
              </div>
              <div className="research-project__content">
                <h2>{title}</h2>
                {formalTitle ? <p>{formalTitle}</p> : null}
                <StaticNarrative title="Overview" content={getResearchModeContent(item, "overview")} />
                <StaticNarrative title="Technical" content={getResearchModeContent(item, "technical")} />
                {item.impact ? <p>{item.impact}</p> : null}
                <div aria-label={`${title} resources`} className="research-project__resources" role="group">
                  {links.map((link) => (
                    <GlassIconLink aria-label={`${link.label} for ${title}`} className="research-project__resource" key={`${link.label}-${link.url}`} kind={getLinkKind(link)} label={link.label} url={link.url} />
                  ))}
                  {pendingLinks.map((label) => <span key={label}>{label} — not yet published</span>)}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </PageContainer>
  );
}
