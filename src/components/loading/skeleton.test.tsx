import { render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import type { ProjectItem, ResearchItem } from "@/content/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canonicalResearchSkeletonItems, researchSkeletonFixtures } from "../../../tests/fixtures/researchSkeletonContent";

const researchContentFixture = vi.hoisted(() => ({
  items: [] as ResearchItem[],
  projects: [] as ProjectItem[]
}));

vi.mock("@/lib/content/getPortfolioContent", () => ({
  getPortfolioContent: () => ({
    profile: {},
    research: researchContentFixture.items,
    projects: researchContentFixture.projects,
    siteSettings: { enableSkeletons: true }
  })
}));
import LoadingContact from "@/app/contact/loading";
import LoadingContactTerms from "@/app/contact-terms/loading";
import LoadingExperience from "@/app/experience/loading";
import LoadingHome from "@/app/(home)/loading";
import LoadingPrivacy from "@/app/privacy/loading";
import LoadingProjects from "@/app/projects/loading";
import LoadingRecommendations from "@/app/recommendations/loading";
import LoadingResearch from "@/app/research/loading";
import LoadingResume from "@/app/resume/loading";
import LoadingSecurity from "@/app/security/loading";
import LoadingTerms from "@/app/terms/loading";
import { experienceSkeletonProfiles } from "@/features/experience/loading/ExperiencePageSkeleton";
import { HomePageSkeleton } from "@/features/home/loading/HomePageSkeleton";
import { legalSkeletonProfiles } from "@/features/legal/loading/LegalPageSkeleton";
import { PageSkeleton } from "@/components/loading/PageSkeleton";
import { SectionHeader } from "@/components/layout/SectionHeader";
import { getProjectSkeletonProfiles } from "@/features/projects/loading/projectSkeletonProfiles";
import { researchSkeletonProfiles } from "@/features/research/loading/ResearchPageSkeleton";
import { RouteHeaderSkeleton } from "@/components/loading/RouteHeaderSkeleton";
import { RouteSkeleton, routeSkeletons, skeletonRoutePaths } from "@/app/RouteSkeleton";
import { SkeletonBlock } from "@/components/loading/SkeletonBlock";
import { SkeletonText } from "@/components/loading/SkeletonText";
import { siteRoutePaths, type SiteRoutePath } from "@/lib/routing/siteRoutes";
import { getResearchVisibleResources } from "@/features/research/content/researchNarratives";
import { routeHeaderContent } from "@/lib/content/routeHeaderContent";

const routeLoadingComponents = {
  "/": LoadingHome,
  "/experience": LoadingExperience,
  "/research": LoadingResearch,
  "/projects": LoadingProjects,
  "/recommendations": LoadingRecommendations,
  "/resume": LoadingResume,
  "/contact": LoadingContact,
  "/contact-terms": LoadingContactTerms,
  "/terms": LoadingTerms,
  "/privacy": LoadingPrivacy,
  "/security": LoadingSecurity
} as const satisfies Readonly<Record<SiteRoutePath, ComponentType>>;

function getResearchResourceCounts(container: HTMLElement): number[] {
  return Array.from(container.querySelectorAll(".research-skeleton__resources")).map(
    (resources) => resources.querySelectorAll(":scope > .skeleton-block").length
  );
}

describe("skeleton components", () => {
  afterEach(() => {
    researchContentFixture.items = [];
    researchContentFixture.projects = [];
  });

  it("renders block shapes without content text", () => {
    const { container } = render(<SkeletonText rows={3} />);

    expect(container.textContent).toBe("");
    expect(screen.getAllByTestId("skeleton-block")).toHaveLength(3);
  });

  it("sets aria-hidden on primitive skeleton blocks", () => {
    render(<SkeletonBlock />);

    expect(screen.getByTestId("skeleton-block")).toHaveAttribute("aria-hidden", "true");
  });

  it("renders page skeleton structure with loading state", () => {
    render(
      <PageSkeleton pathname="/projects">
        <SkeletonBlock />
      </PageSkeleton>
    );

    expect(screen.getByLabelText("Loading page")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByLabelText("Loading page").querySelector(".route-header-skeleton__ink")).toBeInTheDocument();
  });

  it("renders Home page skeleton without real content text", () => {
    const { container } = render(<HomePageSkeleton projectProfiles={[]} />);

    expect(container.textContent).toBe("");
    expect(container.querySelectorAll(".home-skeleton__skill-group")).toHaveLength(3);
    expect(container.querySelector(".home-skeleton__portrait-column")).toContainElement(
      container.querySelector(".home-skeleton__portrait")
    );
    expect(Array.from(container.querySelectorAll("[data-skeleton-section]")).map((section) => section.getAttribute("data-skeleton-section"))).toEqual([
      "experience",
      "education",
      "research",
      "projects",
      "skills",
      "recommendations"
    ]);
    expect(container.querySelectorAll('[data-skeleton-section="education"] .home-skeleton__row')).toHaveLength(1);
    expect(container.querySelectorAll('[data-skeleton-section="recommendations"] .home-skeleton__card')).toHaveLength(3);
    expect(container.querySelectorAll(".home-skeleton__identity-list > .skeleton-block")).toHaveLength(5);
    expect(
      Array.from(container.querySelectorAll(".home-skeleton__experience-group")).map(
        (group) => group.querySelectorAll(".home-skeleton__experience-role").length
      )
    ).toEqual([1, 1, 2, 2]);
  });

  it("renders one combined Experience intro skeleton without a separate page header", () => {
    const { container } = render(<LoadingExperience />);

    expect(container.querySelectorAll(".experience-skeleton__intro")).toHaveLength(1);
    expect(container.querySelector(".experience-skeleton__intro-copy")).toBeInTheDocument();
    expect(container.querySelector(".experience-skeleton__intro-control")).toBeInTheDocument();
    expect(container.querySelector(".experience-skeleton__intro-copy .route-header-skeleton__title")).toBeInTheDocument();
    expect(container.querySelectorAll(".experience-skeleton__card")).toHaveLength(6);
    expect(container.querySelectorAll(".experience-skeleton__chapters")).toHaveLength(4);
    expect(
      Array.from(container.querySelectorAll(".experience-skeleton__chapters")).map(
        (chapters) => chapters.querySelectorAll(":scope > .skeleton-block").length
      )
    ).toEqual([4, 4, 4, 4]);
    expect(experienceSkeletonProfiles.map((profile) => profile.overviewRows)).toEqual([0, 0, 4, 4, 4, 4]);
    expect(experienceSkeletonProfiles.map((profile) => profile.metadataLines)).toEqual([2, 2, 2, 2, 2, 2]);
    expect(experienceSkeletonProfiles.map((profile) => profile.summaryLines)).toEqual([0, 0, 2, 2, 2, 2]);
    expect(experienceSkeletonProfiles.map((profile) => profile.resourceCount)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(container.querySelectorAll(".experience-skeleton__body")).toHaveLength(4);
    expect(container.querySelector(".experience-skeleton__badges")).not.toBeInTheDocument();
    expect(container.querySelector(".experience-skeleton__resources")).not.toBeInTheDocument();
    expect(container.querySelector(".skeleton-page__header")).not.toBeInTheDocument();
  });

  for (const { items, name, resourceCounts } of researchSkeletonFixtures) {
    it(`keeps the custom Research intro title footprint aligned with ${name}`, () => {
      researchContentFixture.items = [...items];
      const { container } = render(<LoadingResearch />);
      const renderedResourceCounts = getResearchResourceCounts(container);
      const resolvedResourceCounts = items.map((item) => {
        const resources = getResearchVisibleResources(item);

        return resources.links.length + resources.pendingLinks.length;
      });

      expect(container.querySelector(".research-skeleton__intro-copy .route-header-skeleton__title")).toBeInTheDocument();
      expect(container.querySelectorAll(".research-skeleton__project")).toHaveLength(3);
      expect(
        Array.from(container.querySelectorAll(".research-skeleton__project")).map(
          (project) => project.querySelectorAll(".research-skeleton__details > .skeleton-block").length
        )
      ).toEqual([4, 3, 3]);
      expect(container.querySelectorAll(".research-skeleton__video-toolbar > .skeleton-block")).toHaveLength(3);
      expect(container.querySelectorAll(".research-skeleton__media-stack")).toHaveLength(1);
      expect(container.querySelectorAll(".research-skeleton__media-row--abstract")).toHaveLength(1);
      expect(container.querySelectorAll(".research-skeleton__media-row--video")).toHaveLength(1);
      expect(container.querySelectorAll(".research-skeleton__media-divider")).toHaveLength(1);
      expect(container.querySelectorAll(".research-skeleton__single-media")).toHaveLength(2);
      expect(container.querySelectorAll('[class*="research-skeleton__explainer"]')).toHaveLength(0);
      expect(container.querySelectorAll(".research-skeleton__abstract-frame")).toHaveLength(3);
      expect(resolvedResourceCounts).toEqual(resourceCounts);
      expect(renderedResourceCounts).toEqual(resolvedResourceCounts);
      expect(container.querySelectorAll("[role=dialog]")).toHaveLength(0);
    });
  }

  it("forwards canonical Research detail content only when the route composition receives it", () => {
    const productionFixture = researchSkeletonFixtures[1];

    researchContentFixture.items = [...productionFixture.items];
    const defaultRender = render(<RouteSkeleton pathname="/research" />);
    const canonicalRender = render(
      <RouteSkeleton pathname="/research" researchDetailItems={canonicalResearchSkeletonItems} />
    );

    expect(getResearchResourceCounts(defaultRender.container)).toEqual(productionFixture.resourceCounts);
    expect(getResearchResourceCounts(canonicalRender.container)).toEqual(researchSkeletonFixtures[0].resourceCounts);
  });

  it("uses one exhaustive loader-safe header registry and hides canonical ink from assistive technology", () => {
    expect(Object.keys(routeHeaderContent)).toEqual(siteRoutePaths);
    expect(routeHeaderContent["/"]).toBeNull();
    expect(routeHeaderContent["/experience"]).toMatchObject({ accessory: "detail-level", placement: "embedded", title: "Experience" });
    expect(routeHeaderContent["/research"]).toMatchObject({ accessory: "detail-level", placement: "embedded", title: "Applied AI Research" });
    expect(routeHeaderContent["/terms"].eyebrow).toBe("Site notice");
    expect(routeHeaderContent["/contact-terms"].title).toBe("Contact & Communication Terms");

    const { container } = render(<RouteHeaderSkeleton pathname="/security" />);
    const skeleton = container.querySelector(".route-header-skeleton");
    expect(skeleton).toHaveAttribute("aria-hidden", "true");
    expect(skeleton?.querySelectorAll("a, button, input, select, textarea, [tabindex]")).toHaveLength(0);
    expect(skeleton?.querySelector(".route-header-skeleton__ink")).toHaveTextContent("Site notice");
  });

  it("uses the validated Experience summary override in both resolved and loading header copy", () => {
    const override = { profile: { experienceSummary: "A distinct, valid Experience summary used only for this server render." } };
    const { container } = render(
      <>
        <SectionHeader description={override.profile.experienceSummary} headingLevel="h1" title="Experience" variant="page" />
        <RouteHeaderSkeleton content={override} pathname="/experience" />
      </>
    );

    expect(container.querySelector(".section-header:not(.route-header-skeleton) .page-description")).toHaveTextContent(
      override.profile.experienceSummary
    );
    expect(container.querySelector(".route-header-skeleton__description .route-header-skeleton__ink")).toHaveTextContent(
      override.profile.experienceSummary
    );
  });

  it("keeps Home project skeleton profiles app-composed for generated, explicit, and empty content", () => {
    const generatedProjects: ProjectItem[] = [
      {
        id: "generated-project",
        title: "Generated project",
        homeSkills: [],
        stack: [],
        links: [
          { label: "Live demo", url: "https://example.com/generated" },
          { label: "Source code", url: "https://github.com/example/generated" }
        ],
        featured: false,
        showOnHome: true
      }
    ];
    const explicitProjects: ProjectItem[] = [
      {
        id: "explicit-project",
        title: "Explicit project",
        homeSkills: [],
        stack: [],
        links: [
          { label: "Source code", url: "https://github.com/example/explicit" },
          { label: "Download", url: "https://github.com/example/explicit/releases/latest" }
        ],
        featured: false,
        showOnHome: false
      }
    ];
    researchContentFixture.projects = generatedProjects;
    const { container, rerender } = render(<RouteSkeleton pathname="/" />);
    const projectCards = () => Array.from(container.querySelectorAll<HTMLElement>('[data-skeleton-section="projects"] .home-skeleton__card'));
    const actionWidths = () => projectCards().flatMap((card) =>
      Array.from(card.querySelectorAll<HTMLElement>(".home-skeleton__card-actions > .skeleton-block")).map((block) => block.style.width)
    );

    expect(projectCards()).toHaveLength(1);
    expect(actionWidths()).toEqual(["92px", "84px"]);

    rerender(<RouteSkeleton homeProjectItems={explicitProjects} pathname="/" />);
    expect(projectCards()).toHaveLength(1);
    expect(actionWidths()).toEqual(["92px", "88px"]);

    rerender(<RouteSkeleton homeProjectItems={[]} pathname="/" />);
    expect(projectCards()).toHaveLength(0);
  });

  it("derives project loader actions from selected content", () => {
    const profiles = getProjectSkeletonProfiles([
      {
        id: "with-demo",
        title: "With demo",
        homeSkills: [],
        stack: [],
        links: [
          { label: "Live demo", url: "https://example.com/demo" },
          { label: "Source code", url: "https://github.com/example/source" }
        ],
        featured: false,
        showOnHome: false
      },
      {
        id: "source-only",
        title: "Source only",
        homeSkills: [],
        stack: [],
        links: [{ label: "Source code", url: "https://github.com/example/source-only" }],
        featured: false,
        showOnHome: false
      }
    ]);

    expect(profiles.map((profile) => profile.actionWidths)).toEqual([[112, 96], [112]]);
    expect(profiles.map((profile) => profile.summaryWidths)).toEqual([[100, 86], [100, 72]]);
    expect(getProjectSkeletonProfiles([{
      id: "notepal",
      title: "NotePal",
      homeSkills: [],
      stack: [],
      links: [],
      featured: false,
      showOnHome: false
    }]).at(0)).toMatchObject({ hasAttribution: true });
    expect(researchSkeletonProfiles.map((profile) => profile.formalTitle)).toEqual([true, false, true]);
  });

  it("covers every declared route with a local loading boundary and registered composition", () => {
    expect(skeletonRoutePaths).toEqual(siteRoutePaths);
    expect(Object.keys(routeSkeletons)).toEqual(siteRoutePaths);
    expect(Object.keys(routeLoadingComponents)).toEqual(siteRoutePaths);

    for (const pathname of siteRoutePaths) {
      const Component = routeLoadingComponents[pathname];
      const { unmount } = render(<Component />);
      const loadingPage = screen.getByLabelText("Loading page");

      expect(screen.getByTestId(`loading-boundary-${pathname}`)).toBeInTheDocument();
      expect(loadingPage).toHaveClass("skeleton-page");
      expect(loadingPage).not.toHaveClass("page-container");
      unmount();
    }
  });

  it("keeps shared legal sections route-faithful through registered row profiles", () => {
    const expectedLegalContentShapes = {
      "/contact-terms": [
        ["paragraph", "paragraph"],
        ["paragraph", "paragraph"],
        ["paragraph", "paragraph", "paragraph"],
        ["paragraph", "paragraph"],
        ["paragraph", "paragraph"],
        ["paragraph", "paragraph"],
        ["paragraph", "paragraph"],
        ["paragraph", "paragraph"],
        ["paragraph", "paragraph", "paragraph"],
        ["paragraph", "paragraph"],
        ["paragraph"],
        ["paragraph", "paragraph", "paragraph"],
        ["paragraph", "paragraph"]
      ],
      "/terms": [
        ["paragraph", "paragraph"],
        ["paragraph", "paragraph", "paragraph"],
        ["paragraph", "paragraph"],
        ["paragraph"],
        ["paragraph", "paragraph"],
        ["paragraph"],
        ["paragraph"]
      ],
      "/privacy": [
        ["paragraph", "paragraph", "paragraph"],
        ["paragraph", "paragraph", "paragraph"],
        ["paragraph"],
        ["paragraph", "paragraph", "paragraph", "paragraph", "paragraph", "paragraph", "paragraph", "paragraph", "paragraph"],
        ["paragraph", "paragraph"],
        ["paragraph", "paragraph", "paragraph"],
        ["paragraph"],
        ["paragraph"]
      ],
      "/security": [
        ["paragraph", "paragraph", "paragraph"],
        ["paragraph", "paragraph", "paragraph", "paragraph", "paragraph", "paragraph"],
        ["paragraph", "list", "paragraph"],
        ["paragraph", "list", "paragraph"],
        ["paragraph"],
        ["paragraph"],
        ["paragraph"]
      ]
    } as const;
    const expectedListItemCounts = {
      "/contact-terms": [],
      "/terms": [],
      "/privacy": [],
      "/security": [4, 6]
    } as const;
    const expectedParagraphRowTotals = {
      "/contact-terms": [8, 8, 11, 8, 10, 10, 9, 9, 12, 8, 4, 14, 8],
      "/terms": [5, 8, 8, 3, 7, 4, 2],
      "/privacy": [9, 15, 5, 51, 6, 16, 5, 3],
      "/security": [13, 34, 4, 4, 3, 3, 2]
    } as const;
    const expectedListItemRows = {
      "/contact-terms": [],
      "/terms": [],
      "/privacy": [],
      "/security": [
        [1, 2, 1, 2],
        [1, 2, 2, 2, 2, 3]
      ]
    } as const;

    expect(Object.keys(legalSkeletonProfiles)).toEqual(Object.keys(expectedLegalContentShapes));

    for (const pathname of ["/contact-terms", "/terms", "/privacy", "/security"] as const) {
      const profile = legalSkeletonProfiles[pathname];
      const { container, unmount } = render(<RouteSkeleton pathname={pathname} />);
      const renderedSections = Array.from(container.querySelectorAll(".legal-skeleton__section"));

      expect(container.querySelector(".skeleton-page--legal")).toBeInTheDocument();
      expect(container.querySelector(".legal-skeleton")).toBeInTheDocument();
      expect(routeSkeletons[pathname]).toBeDefined();
      expect(profile.map((section) => section.content.map((block) => block.type))).toEqual(
        expectedLegalContentShapes[pathname]
      );
      expect(
        profile.map((section) =>
          section.content.reduce((total, block) => total + (block.type === "paragraph" ? block.rows : 0), 0)
        )
      ).toEqual(expectedParagraphRowTotals[pathname]);
      expect(
        profile.flatMap((section) => section.content.filter((block) => block.type === "list").map((block) => block.itemRows))
      ).toEqual(expectedListItemRows[pathname]);
      expect(renderedSections).toHaveLength(expectedLegalContentShapes[pathname].length);
      expect(
        renderedSections.map((section) => section.querySelectorAll(":scope > .legal-skeleton__content > .skeleton-text").length)
      ).toEqual(profile.map((section) => section.content.filter((block) => block.type === "paragraph").length));
      expect(
        renderedSections
          .flatMap((section) => Array.from(section.querySelectorAll(":scope > .legal-skeleton__content > .legal-skeleton__list")))
          .map((list) => list.querySelectorAll(".legal-skeleton__list-item").length)
      ).toEqual(expectedListItemCounts[pathname]);
      unmount();
    }
  });

  it("uses route-local geometry for the interactive page bodies", () => {
    const { container, rerender } = render(<RouteSkeleton pathname="/contact" />);
    expect(container.querySelector(".skeleton-page__header .route-header-skeleton__ink")).toHaveTextContent("Contact");
    expect(container.querySelector(".contact-skeleton__gate")).toBeInTheDocument();
    expect(container.querySelector(".contact-skeleton__verification-well")).toHaveStyle({ height: "136px" });
    expect(container.querySelector(".contact-skeleton__progress")).not.toBeInTheDocument();
    expect(container.querySelector(".contact-skeleton__fallback")).toBeInTheDocument();

    rerender(<RouteSkeleton pathname="/projects" />);
    expect(container.querySelectorAll(".detail-card-skeleton--project")).toHaveLength(researchContentFixture.projects.length);

    rerender(<RouteSkeleton pathname="/recommendations" />);
    expect(container.querySelectorAll(".detail-card-skeleton--recommendation")).toHaveLength(5);

    rerender(<RouteSkeleton pathname="/resume" />);
    expect(container.querySelector(".resume-skeleton__actions")).toBeInTheDocument();
  });
});
