import type { MouseEventHandler, Ref } from "react";

type DisclosureEnhancement = {
  contentRef: Ref<HTMLDivElement>;
  detailsRef: Ref<HTMLDetailsElement>;
  enhanced: boolean;
  expanded: boolean;
  isOpen: boolean;
  measurementRef: Ref<HTMLDivElement>;
  onSummaryClick: MouseEventHandler<HTMLElement>;
};

type HomeEducationNativeDetailsProps = {
  bullets: string[];
  institution: string;
  enhancement?: DisclosureEnhancement;
};

/** Shared markup remains a native disclosure when no enhancement is supplied. */
export function HomeEducationNativeDetails({ bullets, institution, enhancement }: HomeEducationNativeDetailsProps) {
  const enhanced = enhancement?.enhanced ?? false;
  const expanded = enhancement?.expanded ?? false;

  return (
    <details
      className="home-education-item__disclosure"
      data-enhanced={enhanced ? "true" : undefined}
      data-expanded={enhanced ? expanded : undefined}
      open={enhanced ? enhancement?.isOpen : undefined}
      ref={enhancement?.detailsRef}
    >
      <summary
        aria-expanded={enhanced ? expanded : undefined}
        className="home-education-item__disclosure-summary hover-base-1 hover-base-1--compact hover-base-1--inline"
        onClick={enhancement?.onSummaryClick}
      >
        <span className="home-education-item__disclosure-label-more">Show more</span>
        <span className="home-education-item__disclosure-label-less">Show less</span>
      </summary>
      <div
        aria-hidden={enhanced && !expanded ? true : undefined}
        className="home-education-item__disclosure-content"
        inert={enhanced && !expanded ? true : undefined}
        ref={enhancement?.contentRef}
      >
        <div className="home-education-item__disclosure-measure" ref={enhancement?.measurementRef}>
          <ul aria-label={`${institution} education details`} className="home-education-item__details">
            {bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}
          </ul>
        </div>
      </div>
    </details>
  );
}
