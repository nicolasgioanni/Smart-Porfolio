import { readFileSync } from "node:fs";
import path from "node:path";
import type { AnchorHTMLAttributes } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import ContactTermsPage, { generateMetadata as generateContactTermsMetadata } from "@/app/contact-terms/page";
import PrivacyPage, { generateMetadata as generatePrivacyMetadata } from "@/app/privacy/page";
import SecurityPage, { generateMetadata as generateSecurityMetadata } from "@/app/security/page";
import TermsPage, { generateMetadata as generateTermsMetadata } from "@/app/terms/page";
import { resolveLegalEffectiveDate } from "@/features/legal/components/LegalDocument";

const siteSettingsTemplate = readFileSync(
  path.join(process.cwd(), "src", "content", "templates", "site_settings.csv"),
  "utf8"
);
const termsEffectiveDate = resolveLegalEffectiveDate("2026-09-13");
const securityEffectiveDate = resolveLegalEffectiveDate("2026-12-08");

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  )
}));

beforeAll(() => {
  class IntersectionObserverMock implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin = "0px";
    readonly thresholds = [0];
    disconnect() {}
    observe() {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
    unobserve() {}
  }

  vi.stubGlobal("IntersectionObserver", IntersectionObserverMock);
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("legal document routes", () => {
  it("renders the terms title, effective-date field, and required verification language", () => {
    render(<TermsPage />);

    const title = screen.getByRole("heading", { level: 1, name: "Site Terms & Accuracy Notice" });
    const introModule = title.closest(".page-intro__surface");
    const effectiveDate = screen.getByText(/Effective date:/).closest("p");

    expect(introModule).toHaveClass("glass-surface", "glass-surface--strong");
    expect(introModule).toHaveTextContent("Site notice");
    expect(introModule).toHaveTextContent("How portfolio information may be used, verified, and attributed.");
    expect(introModule).not.toContainElement(effectiveDate);
    expect(effectiveDate?.querySelector("time")).toBeInTheDocument();
    expect(effectiveDate?.querySelector("time")).toHaveAttribute("datetime", termsEffectiveDate.iso);
    expect(effectiveDate?.querySelector("time")).toHaveTextContent(termsEffectiveDate.label);
    expect(effectiveDate).toHaveClass("legal-document__effective-date");
    expect(
      screen.getByText(/Employment, education, credentials, metrics, authorship, project status, and availability/).closest("p")
    ).toHaveTextContent(
      "Employment, education, credentials, metrics, authorship, project status, and availability should be independently confirmed through Nicolas Gioanni at ngioanni@uw.edu and, where appropriate, the relevant institution or organization before being relied upon for a material decision."
    );
    expect(screen.getByRole("link", { name: "Privacy Notice" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "Contact & Communication Terms" })).toHaveAttribute("href", "/contact-terms");
  });

  it("publishes contact communication choices, limits, and links without changing contact processing", () => {
    render(<ContactTermsPage />);

    const title = screen.getByRole("heading", { level: 1, name: "Contact & Communication Terms" });
    const introModule = title.closest(".page-intro__surface");
    const effectiveDate = screen.getByText(/Effective date:/).closest("p");

    expect(introModule).toHaveClass("glass-surface", "glass-surface--strong");
    expect(introModule).toHaveTextContent("Conditions for contact requests, replies, communication costs, and responsible use.");
    expect(effectiveDate?.querySelector("time")).toHaveAttribute("datetime", "2026-12-08");
    expect(effectiveDate?.querySelector("time")).toHaveTextContent("December 8, 2026");
    expect(screen.getByRole("heading", { name: "What communication you request" })).toBeInTheDocument();
    expect(screen.getByText(/automated email confirmation and permits email replies and reasonable follow-up/)).toBeInTheDocument();
    expect(screen.getByText(/Requesting an email verification code sends a message/)).toHaveTextContent("before the form is submitted");
    expect(screen.getByText(/manually placed call or a personally composed text/)).toBeInTheDocument();
    expect(screen.getByText(/does not authorize marketing campaigns/)).toBeInTheDocument();
    expect(screen.getByText(/best-effort intention, not a guaranteed response time/)).toBeInTheDocument();
    expect(screen.getByText(/does not by itself establish an NDA, legal privilege/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing in these Terms excludes or limits liability for fraud/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "contact form" })).toHaveAttribute("href", "/contact");
    expect(screen.getByRole("link", { name: "Site Terms & Accuracy Notice" })).toHaveAttribute("href", "/terms");
    expect(screen.getAllByRole("link", { name: "Privacy Notice" })[0]).toHaveAttribute("href", "/privacy");
    expect(screen.getAllByRole("link", { name: "Security & Responsible Disclosure Notice" })[0]).toHaveAttribute("href", "/security");
  });

  it("discloses active contact processing, providers, retention, theme storage, and the correction channel", () => {
    render(<PrivacyPage />);

    const title = screen.getByRole("heading", { level: 1, name: "Privacy Notice" });
    const introModule = title.closest(".page-intro__surface");
    const effectiveDate = screen.getByText(/Effective date:/).closest("p");

    expect(introModule).toHaveClass("glass-surface", "glass-surface--strong");
    expect(introModule).toHaveTextContent("Site notice");
    expect(introModule).toHaveTextContent(
      "What information may be processed when you visit this portfolio or choose to make contact."
    );
    expect(introModule).not.toContainElement(effectiveDate);
    expect(effectiveDate).toHaveClass("legal-document__effective-date");
    expect(effectiveDate?.querySelector("time")).toHaveAttribute("datetime", "2026-12-24");
    expect(effectiveDate?.querySelector("time")).toHaveTextContent("December 24, 2026");
    expect(screen.getByText("portfolio-theme")).toBeInTheDocument();
    expect(screen.getByText(/reads your browser or device light-or-dark color preference locally/)).toBeInTheDocument();
    expect(screen.getByText(/system preference is not written to browser storage or retained as a site preference/)).toBeInTheDocument();
    expect(screen.getByText(/theme feature does not transmit it to the portfolio owner/)).toBeInTheDocument();
    expect(screen.getByText(/Choosing System or clearing the value removes the override/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Browser storage and essential verification cookies" })).toBeInTheDocument();
    expect(screen.getByText(/sets a signed contact-verification cookie for up to 30 minutes/)).toBeInTheDocument();
    expect(screen.getByText(/not your name, email address, phone number, message/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Contact requests and email communications" })).toBeInTheDocument();
    expect(screen.getByText(/first name, last name, email address, optional phone number, a message of up to 500/)).toBeInTheDocument();
    expect(screen.getByText(/Opening the form records a form-start timestamp/)).toBeInTheDocument();
    const diagnostics = screen.getByText(/To diagnose contact form problems/);
    expect(diagnostics).toHaveTextContent("roughly how long each step took");
    expect(diagnostics).toHaveTextContent("exclude form entries, IP addresses, verification codes, identifiers and credentials");
    const delivery = screen.getByText(/Resend may send signed delivery events/);
    expect(delivery).toHaveTextContent("hashed identifiers, message type, outcome and timestamps");
    expect(delivery).toHaveTextContent("Scheduled cleanup removes records older than 24 days");
    expect(delivery).toHaveTextContent("does not store addresses, subjects, message bodies or raw error details");
    const reporting = screen.getByText(/Postmark aggregate authentication reports/);
    expect(reporting).toHaveTextContent("sending mail server IP addresses, authentication results and message counts");
    expect(reporting).toHaveTextContent("does not request message contents or add tracking scripts or cookies");
    expect(screen.getByText(/visible upfront Turnstile gate.*before contact fields are entered/)).toBeInTheDocument();
    expect(screen.getByText(/message of up to 500 characters.*both required acknowledgments/)).toBeInTheDocument();
    expect(screen.getByText(/fresh, single-use token/)).toBeInTheDocument();
    expect(screen.getByText(/requires successful verification, the expected action and hostname, and matching custom data/)).toBeInTheDocument();
    expect(screen.getByText(/your email address and submission identifier are sent over HTTPS/)).toHaveTextContent("before you select Send request");
    expect(screen.getByText(/Resend and the receiving mail system receive/)).toHaveTextContent("your address and the code");
    expect(screen.getByText(/Your name, optional phone number, message, and acknowledgments remain in your browser until you choose/)).toBeInTheDocument();
    expect(screen.getByText(/second host-only, secure, script-inaccessible, same-site cookie/)).toHaveTextContent("up to two hours");
    expect(screen.getByText(/keyed code and proof digests, attempt counter, and expiry times/)).toHaveTextContent("10 minutes and two hours");
    expect(screen.getByText(/does not send the Turnstile response through Cloudflare verification a second time/)).toBeInTheDocument();
    expect(screen.getByText(/uncertain delivery outcome, reviewed fields are locked/)).toBeInTheDocument();
    expect(screen.getByText(/still-valid signed ticket permits only that same locked delivery retry/)).toBeInTheDocument();
    expect(screen.getByText(/returns to the locked review and does not send automatically/)).toBeInTheDocument();
    expect(screen.getByText(/stores a keyed HMAC-SHA-256 value rather than the address itself/)).toBeInTheDocument();
    expect(screen.getByText(/changed same-identifier retry is rejected without storing the field values/)).toBeInTheDocument();
    expect(screen.getByText(/server sends only the domain portion of the supplied address/)).toBeInTheDocument();
    expect(screen.getByText(/rolling limits of two per normalized email address per 24 hours, ten per IP address per hour, and 100 across the environment per 24 hours/)).toBeInTheDocument();
    expect(screen.getByText(/does not store or log the raw IP address, name, raw email address, phone number, or message in this record/)).toBeInTheDocument();
    expect(screen.getByText(/confirmation uses fixed copy without repeating your submitted details/)).toBeInTheDocument();
    expect(screen.getByText(/Resend receives the submitted name, email address, optional phone number, message/)).toBeInTheDocument();
    expect(screen.getByText(/Resend is asked first to deliver a transactional confirmation/)).toBeInTheDocument();
    expect(screen.getByText(/Acceptance by Resend does not guarantee final mailbox delivery/)).toBeInTheDocument();
    expect(screen.getByText(/does not send Resend the Turnstile token/)).toBeInTheDocument();
    expect(screen.getByText(/Full contact submissions are not added to a first-party contact database/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Cloudflare Privacy Policy" })).toHaveAttribute(
      "href",
      "https://www.cloudflare.com/privacypolicy/"
    );
    expect(screen.getByRole("link", { name: "Turnstile Privacy Addendum" })).toHaveAttribute(
      "href",
      "https://www.cloudflare.com/turnstile-privacy-policy/"
    );
    expect(screen.getByRole("link", { name: "1.1.1.1 Public DNS Resolver privacy commitments" })).toHaveAttribute(
      "href",
      "https://developers.cloudflare.com/1.1.1.1/privacy/public-dns-resolver/"
    );
    expect(screen.getByRole("link", { name: "Data Processing Addendum" })).toHaveAttribute(
      "href",
      "https://resend.com/legal/dpa"
    );
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute(
      "href",
      "https://resend.com/legal/privacy-policy"
    );
    expect(screen.getByRole("link", { name: "D1 Time Travel documentation" })).toHaveAttribute(
      "href",
      "https://developers.cloudflare.com/d1/reference/time-travel/"
    );
    expect(screen.getByRole("heading", { name: "Questions and privacy requests" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Changes to this Notice" })).toBeInTheDocument();
  });

  it("states the scoped contact architecture, active safeguards, and disclosure limits", () => {
    render(<SecurityPage />);

    const title = screen.getByRole("heading", { level: 1, name: "Security & Responsible Disclosure" });
    const introModule = title.closest(".page-intro__surface");
    const effectiveDate = screen.getByText(/Effective date:/).closest("p");

    expect(introModule).toHaveClass("glass-surface", "glass-surface--strong");
    expect(introModule).toHaveTextContent("Site notice");
    expect(introModule).toHaveTextContent(
      "How to report a suspected portfolio security issue without disrupting visitors or third-party services."
    );
    expect(introModule).not.toContainElement(effectiveDate);
    expect(effectiveDate).toHaveClass("legal-document__effective-date");
    expect(effectiveDate?.querySelector("time")).toBeInTheDocument();
    expect(effectiveDate?.querySelector("time")).toHaveAttribute("datetime", securityEffectiveDate.iso);
    expect(effectiveDate?.querySelector("time")).toHaveTextContent(securityEffectiveDate.label);
    expect(screen.getByText(/public portfolio pages are statically generated/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Contact submission safeguards" })).toBeInTheDocument();
    expect(screen.getByText(/renders a visible Turnstile gate/)).toBeInTheDocument();
    expect(screen.getByText(/two required acknowledgments.*500-character message maximum/)).toBeInTheDocument();
    expect(screen.getByText(/server verifies the token through Cloudflare Siteverify/)).toBeInTheDocument();
    expect(screen.getByText(/custom data matching the submitted identifier/)).toBeInTheDocument();
    expect(screen.getByText(/operation UUID scopes one bounded retry/)).toBeInTheDocument();
    expect(screen.getByText(/signing key is derived with domain-separated HKDF/)).toBeInTheDocument();
    expect(screen.getByText(/single-use code expires after 10 minutes/)).toHaveTextContent("up to two hours");
    expect(screen.getByText(/D1 stores keyed code and proof digests/)).toHaveTextContent("attempt counter and expiry times");
    expect(screen.getByText(/without calling Siteverify a second time/)).toBeInTheDocument();
    expect(screen.getByText(/time spent at the gate does not satisfy the minimum completion check/)).toBeInTheDocument();
    expect(screen.getByText(/bounded mail-domain DNS validation/)).toBeInTheDocument();
    expect(screen.getByText(/same separately idempotent Resend payloads/)).toBeInTheDocument();
    expect(screen.getByText(/returns to locked review without sending automatically/)).toBeInTheDocument();
    expect(screen.getByText(/rolling limits of two reservations per normalized email address per 24 hours, ten per IP address per hour, and 100 across the environment per 24 hours/)).toBeInTheDocument();
    expect(screen.getByText(/separately keyed HMAC-SHA-256 values for the normalized email and canonical IP/)).toBeInTheDocument();
    expect(screen.getByText(/keyed fingerprints of the normalized delivery payload and delivery configuration, a renderer version/)).toBeInTheDocument();
    expect(screen.getByText(/does not store the raw IP address, email address, name, phone number, or message in D1/)).toBeInTheDocument();
    expect(screen.getByText(/WAF rate limiting remains defense in depth/)).toBeInTheDocument();
    expect(screen.getByText(/noreply@mail\.nicolasmgioanni\.dev/)).toBeInTheDocument();
    expect(screen.getByText(/private owner destination and all provider secrets remain server-side/)).toBeInTheDocument();
    expect(screen.getByText(/submitted visitor address that passes format and mail-domain routing checks/)).toBeInTheDocument();
    expect(
      screen.getByText(/fail closed when required Turnstile, ticket, DNS validation, quota storage/)
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Vulnerability Disclosure Policy" })).toHaveAttribute(
      "href",
      "https://www.cloudflare.com/disclosure/"
    );
    expect(screen.getByRole("link", { name: "Coordinated Disclosure Policy" })).toHaveAttribute(
      "href",
      "https://docs.github.com/en/site-policy/security-policies/coordinated-disclosure-of-security-vulnerabilities"
    );
    expect(screen.getByRole("link", { name: "Responsible Disclosure page" })).toHaveAttribute(
      "href",
      "https://resend.com/security/responsible-disclosure"
    );
    expect(screen.getByText("The affected portfolio URL or asset.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "No authorization, safe harbor, reward, or bug bounty" })).toBeInTheDocument();
  });

  it("publishes distinct production metadata for every notice", () => {
    expect(generateTermsMetadata().title).toEqual({
      absolute: "Nicolas Gioanni | Site Terms & Accuracy Notice"
    });
    expect(generatePrivacyMetadata().title).toEqual({ absolute: "Nicolas Gioanni | Privacy Notice" });
    expect(generateContactTermsMetadata().title).toEqual({ absolute: "Nicolas Gioanni | Contact & Communication Terms" });
    expect(generateSecurityMetadata().title).toEqual({
      absolute: "Nicolas Gioanni | Security & Responsible Disclosure"
    });
  });
});

describe("legal effective-date normalization", () => {
  it("publishes and formats the shared legal effective date", () => {
    expect(siteSettingsTemplate).toMatch(/^legal_effective_date,2026-08-30$/m);
    expect(resolveLegalEffectiveDate("2026-08-30")).toEqual({ iso: "2026-08-30", label: "August 30, 2026" });
  });

  it("formats another valid settings date and rejects impossible values", () => {
    expect(resolveLegalEffectiveDate("2027-01-09")).toEqual({ iso: "2027-01-09", label: "January 9, 2027" });
    expect(resolveLegalEffectiveDate("2026-02-31")).toEqual({ iso: "2026-08-30", label: "August 30, 2026" });
  });
});
