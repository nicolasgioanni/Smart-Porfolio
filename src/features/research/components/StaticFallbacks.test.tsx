import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ExperienceNoScriptFallback } from "@/features/experience/components/ExperienceNoScriptFallback";
import { ResearchNoScriptFallback } from "@/features/research/components/ResearchNoScriptFallback";
import type { ExperienceItem, ResearchItem } from "@/content/types";

const shared = { id: "custom-record", title: "Custom work", homeSummary: "Overview from workbook", detailSummary: "Technical from workbook", bullets: ["First result", "Second result"], skills: ["Custom tool"], links: [{ label: "Documentation", url: "https://example.com/docs" }], featured: false, showOnHome: false };

describe("static fallback content", () => {
  it("renders custom Experience narratives, evidence, metadata and resources", () => {
    const item: ExperienceItem = { ...shared, organization: "Example organization", location: "Remote", startDate: "2022-01", endDate: "2023-01" };
    const { container } = render(<ExperienceNoScriptFallback items={[item]} summary="Experience summary" />);
    expect(screen.getByText("Example organization")).toBeInTheDocument();
    expect(screen.getByText("Remote")).toBeInTheDocument();
    expect(screen.getByText("Overview from workbook")).toBeInTheDocument();
    expect(screen.getAllByText("Technical from workbook").length).toBeGreaterThan(0);
    expect(container.querySelectorAll("details").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Second result").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Documentation" })).toHaveAttribute("href", "https://example.com/docs");
  });

  it("renders custom Research resources and pending labels without dead controls", () => {
    const item: ResearchItem = { ...shared, pendingLinks: ["Manuscript"] };
    const { container } = render(<ResearchNoScriptFallback items={[item]} />);
    const card = within(container.querySelector("article")!);
    expect(card.getByText("Overview from workbook")).toBeInTheDocument();
    expect(card.getByText("Technical from workbook")).toBeInTheDocument();
    expect(card.getByText("Manuscript — not yet published")).toBeInTheDocument();
    expect(card.getByRole("link", { name: "Documentation for Custom work" })).toHaveAttribute("href", "https://example.com/docs");
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });
});
