# Content Mapping

This document maps normalized portfolio content to selectors, routes, and visible UI. It describes current consumers, not the input schema. See [Content Sheet Schema](CONTENT_SHEET_SCHEMA.md) for exact columns and validation, [Content Pipeline](CONTENT_PIPELINE.md) for generation and hashing, and [Local Content Editing](LOCAL_CONTENT_EDITING.md) for the author workflow.

## Render boundary

`src/lib/content/getPortfolioContent.ts` statically imports `src/content/generated/portfolio.generated.json` and validates it before pages use it. Components receive normalized camel-case objects from that import. They do not fetch the workbook or parse CSV in the browser.

Spreadsheet content owns portfolio facts, summaries, dates, external destinations, and asset references. Components still own stable interface copy, section headings, internal routes, accessibility labels, layout, and empty-state text. The spreadsheet is therefore the source of portfolio content, not every literal string rendered by the application.

## Shared Home selection

Research, projects, experience, and education use this candidate rule:

1. If at least one row has `show_on_home=true`, use only those rows.
2. Otherwise, if at least one row has `featured=true`, use only featured rows.
3. Otherwise, use all rows.

Candidates then sort by:

1. featured rows first;
2. `home_order`, with blank values last;
3. `start_date` in descending lexicographic order;
4. `title`, then `institution`, then `id`, depending on the item type.

Research and projects are limited by `max_home_research_items` and `max_home_project_items`. Experience and education intentionally receive no Home limit. `max_home_experience_items` is normalized but has no current selector effect. A missing, zero, or negative Home limit uses the selector fallback rather than hiding the section.

Skills use the same `show_on_home`, then featured, then all candidate rule, but use generic ordering. Recommendations use their own date and limit behavior described below.

## Detail selection

The Research, Projects, and Experience routes use every row in their collection. They sort featured rows first, then `detail_order`, then `start_date` descending, then display name or ID.

When Recommendations are enabled, their detail selector uses every recommendation row and sorts by featured, `detail_order`, `recommendation_date` descending, then recommender name or ID. When disabled, that selector returns an empty array. There is no Education detail route even though an education detail selector remains available in the content library.

## Home composition

The Home page renders in this order:

1. profile hero and overview;
2. Experience;
3. Education;
4. Research;
5. Projects;
6. Skills;
7. Recommendations, when enabled and eligible;
8. global footer.

## Profile and overview

### Identity and role

- The greeting name is `preferred_name`, or the first whitespace-delimited word of `full_name`.
- The header mark uses the first character of `preferred_name`, then `full_name`, and uses `favicon_image` with a component fallback.
- `role_engineer_prefixes`, `role_engineer_suffix`, and `role_alternate` produce the rotating Home role only when the complete validated set is present. Otherwise Home uses `headline`.
- About uses `short_bio`. The helper can fall back to `long_bio`, but valid generated content always has the required non-empty `short_bio`.
- Root metadata uses `site_title` with `full_name` as fallback and `site_description` with `short_bio` as fallback. The search favicon is source-controlled so remote content cannot replace the reviewed profile image; `favicon_image` continues to configure the visible header mark.

### Current Work

Only experience rows whose `end_date` is blank, `Present`, or `Current`, case-insensitively, qualify as current.

1. `current_experience_id` wins only when it references a qualifying current row.
2. Otherwise current rows use the shared Home candidate and ordering rule.
3. If no current row exists, `current_title` and `current_company` provide the compact fallback.

The selected row supplies title, organization, dates, `location`, `home_summary`, and organization logo. Current Work renders the date range and inclusive duration on its first metadata line, then location on the next line. A current-role duration is added after hydration from the browser-local calendar month and refreshed whenever the page becomes visible again; static HTML retains the readable date range. `previous_experience_id` is validated compatibility data and has no current UI consumer.

### Education overview

`primary_education_id` selects its exact education row when populated. Otherwise education uses the shared Home candidate and ordering rule. If no row exists, the profile education fields can still provide a compact fallback.

Non-blank profile values for `university`, `degree`, `field_of_study`, and `graduation` override the selected row's matching visible values. The row can still supply concentration, dates, and logo. The view model retains row location, but the current compact panel does not display location or the start date. It displays institution, the combined degree and field, concentration, and a graduation label. Its logo is decorative in that context.

### Research overview

The compact profile Research panel uses a distinct selector:

1. If any research row has `show_on_home=true`, use the first such row after Home sorting.
2. Otherwise, use `featured_research_id` when it resolves.
3. Otherwise, use the first row after Home sorting.

It displays `home_title` with `title` fallback. When `profile_byline` or `profile_labs` is present, those structured values suppress narrative summary copy. Otherwise summary falls back from `profile_summary` to `home_summary` to `detail_summary`.

Published `links` with valid labels and URLs are shown. `pending_links` are trimmed, deduplicated case-insensitively, and omitted when their label matches a published link. Pending items are disabled labels, not destinations. The compact organization logo is decorative.

### Identity links

The profile identity list is assembled in this fixed order:

1. location;
2. timezone;
3. email;
4. portfolio or website;
5. LinkedIn;
6. GitHub.

Link matching uses the declared `kind` and an inferred kind from label or URL. Email falls back to `profile.email`. Other link kinds selected for general Home use do not appear in this identity list.

## Links

General Home links first select rows where any of `is_primary`, `show_on_home`, or `show_in_header` is true. If none match, they fall back to all links. They use generic ordering and are capped at six before the profile identity mapper filters to supported identity kinds.

Header links use only `show_in_header=true`, use generic ordering, and are capped at four. The same selected set appears as persistent desktop header actions and follows the route links inside the mobile dock rail while remaining outside the route-navigation landmark.

Footer resources include GitHub and LinkedIn rows whose `show_in_footer` value is true, preserving generic link order. Other footer resource links come from `site_settings`, with one exception: if `repository_url` is blank, the footer can use the first link whose kind is `repository`, `source`, or `github_repository`. That repository fallback does not consult `show_in_footer`. `icon` is normalized but has no current footer consumer.

## Experience

The page introduction uses the optional profile `experience_summary` value, with component fallback copy when the value is absent.

Home shows the complete selected experience set and groups it by `organization.trim().toLowerCase()`. Organization capitalization and surrounding whitespace therefore do not create separate groups. The first available logo in a group is reused for the group, with generated initials as the no-logo fallback.

Home displays organization, title, date range with an inclusive month duration, location on the line directly below, and organization logo. Current-role durations are enhanced after hydration from the browser-local calendar month and refreshed whenever the page becomes visible again; static HTML keeps the readable date range. It does not display type, summaries, bullets, skills, or role resources.

The Experience route displays every row as its own logo-led card with title, organization, date range with an inclusive month duration, location directly below it, and every safe authored resource through `GlassIconLink` in a labelled resource group. Closed durations are deterministic; malformed or reversed monthly ranges omit duration. It does not render role-type or current-status badges, the Home grouping, or the internal `featured` flag.

Known role IDs use the curated plain-language and technical narratives in `src/features/experience/content/experienceNarratives.ts`. Each view supplies a summary plus role-specific evidence chapters; technical tools are attached to the chapter where they were used instead of appearing as one undifferentiated stack. The page-level selector changes every card together. Unknown IDs fall back to the row's Home/detail summaries, bullets, and skills. An absent fallback summary stays empty. In each mode, rows without a summary, sections, or resources render only identity metadata; link-only rows render their safe resources.

## Education

Home displays every selected education row. It uses institution, logo or generated initials, degree and field, concentration, date range, location, and bullets.

`home_summary`, `detail_summary`, and `detail_order` have no current UI consumer. They are also intentionally excluded from `contentHash`; see [Content Pipeline](CONTENT_PIPELINE.md#content-hash).

## Research

Home Research cards display:

- `home_title` with `title` fallback;
- organization; dates and locations are omitted at every viewport size;
- `home_summary` with `detail_summary` fallback;
- at most one inferred GitHub action using its authored label;
- at most one inferred publication action using its authored label;
- at most one inferred website action using its authored label.

Those action kinds always appear in the order above, while labels such as `Reference manuscript`, `Software DOI`, and `Live site` retain their precise authored meaning. Home cards ignore `pending_links`, role, impact, bullets, skills, profile-only fields, research media, and organization logo.

The Research route gives the three established projects concise display titles, then uses `home_title` with formal `title` fallback for other IDs. It displays the authored organization logo and alt text beside a subtle order label, a distinct formal title when appropriate, impact, every published link, and deduplicated pending-link labels; it intentionally omits role, organization text, date range, and location. CytoCV, Adversarial Machine Learning, and Guide Donor Scheduler receive verified project-specific Overview and Technical narratives plus contained graphical abstracts. A complete canonical `graphical_abstract` and `graphical_abstract_alt` pair wins. When both fields are absent, those three known IDs use their checked-in curated abstract so the legacy production workbook remains presentable; incomplete pairs fail validation and never fall back. Legacy `image` is never consumed. The exact CytoCV ID also receives the registered self-hosted supplementary video when no canonical `video` value is present, or when that value selects its exact registered path; its visual retains the graphical abstract as a contained poster and separately preserves the graphical-abstract preview. Unknown research IDs fall back to `home_summary`, `detail_summary`, bullets, skills, and a neutral labelled diagram when media is absent. Content order controls the left-right visual alternation.

Published links keep their authored labels and order. A pending label that matches a published label is suppressed case-insensitively. Other pending labels render as native disabled controls with their exact authored visible label; the CytoCV `Manuscript` entry is announced as not yet published until a URL is published.

Research graphical-abstract fields are validated and rendered inputs. The path and alternative text are paired, and the optional video depends on that abstract as its poster. A narrated video must resolve to reviewed local captions and a readable transcript through the registered media record; it does not add any remote provider or tracker. Existing `links` and `pending_links` continue to own live-site, source, DOI, manuscript, and later publication destinations.

At `720px` and below, Home Research and Project cards use the short presentation sentences in `src/features/home/content/homeMobileSummaries.ts`. Unknown IDs use the first sentence of the selected authored summary. Desktop copy and the workbook schema remain unchanged.

## Projects

Home Project cards display `title`, optional `subtitle`, `home_summary` with detail fallback, up to three ordered `home_skills` above `720px`, and at most one action each for inferred GitHub and website links. The fixed action labels and order are `Source code`, then `Live demo`.

A Home skill with complete summary and details opens its evidence dialog. A skill without those optional fields remains a static badge. Generation guarantees at most three skills and validates numbered explanation pairs against their positions.

The Projects route displays a title, one detail-summary sentence with Home fallback, a local visual frame, and the same ordered Source code and Live demo actions as Home. Missing actions are omitted. Problem, solution, impact, subtitle, and full stack remain compatible source fields but are not displayed in the concise gallery. `featured` affects sorting without appearing as a chip; the reviewed five-row import sets it false on every row and uses explicit detail ordering.

Known project IDs receive independent Preview and Architecture views. For those IDs, the typed local registry owns the reviewed screenshot or native-preview definition, meaningful alt text, intrinsic dimensions, status badge, and code-rendered architecture diagram. The workbook `image` field remains the authored fallback for unknown IDs. Unknown IDs keep authored image and text fallbacks without an invented diagram. The current import features Compliance Label Assistant, NotePal, and Tergion on Home while preserving its three-item compact layout. See [Project showcase](PROJECT_SHOWCASE.md) for the exact import file, source evidence, editorial limits, and preview provenance.

## Skills

Skills use the `show_on_home`, then featured, then all candidate rule. They sort by `priority`, `order`, category, then name. `max_home_skill_items` limits the selected flat list when it is a positive value.

Selected skills are grouped by the exact normalized `category` string. Categories sort by `category_order`, then category name. Skills within each category use generic ordering. The schema does not require a fixed category count or a fixed number of skills per category.

The Home badge displays `name` and `icon`. The complete `proficiency`, `summary`, and `where_used` set enables the skill dialog; generation rejects a partial set.

## Recommendations

The Home section and navigation item appear only when `enable_recommendations` is not false and either at least one recommendation exists or `show_empty_recommendations=true`. The static `/recommendations` route still exists when hidden; its detail selector returns no rows when Recommendations are disabled.

Home candidates use `show_on_home`, then featured, then all. They sort by featured, `home_order`, `recommendation_date` descending, then recommender name or ID. A positive `max_home_recommendation_items` sets the limit. A missing, zero, or negative value falls back to three.

Home and detail cards both display the unchanged `full_quote`, recommender name, title, organization, recommendation date, relationship, and optional inline full-quote link. `linkedin_url` is the recommender-profile destination exposed as `View profile`; a distinct `source_url` is the published-recommendation destination exposed through the provenance link and `View recommendation`. The five checked-in recommendation IDs (`billy-gardner-mcintyre`, `brent-lagesse`, `annuska-zolyomi`, `anoop-prasad`, and `minh-nhat-huynh`) fall back to Nicolas's LinkedIn recommendations page if their source is absent or repeats their profile URL. Future IDs do not inherit that fallback and require a distinct source to expose verification. The provenance link reads `Verified` on Home and `Verified on LinkedIn` on the detail route. Home actions remain text-only, while detail actions may pair their visible labels with a decorative LinkedIn icon. Quote expansion and line clamping affect presentation only.

`home_quote`, `context`, and recommendation `skills` are normalized but have no current UI consumer.

## Site settings

| Setting | Current effect |
| --- | --- |
| `site_title` | Metadata title, with profile full name fallback. |
| `site_description` | Default metadata description, with short bio fallback. |
| `default_theme` | Server-rendered and no-JavaScript fallback using `navy`, `light`, or `dark`; unsupported values resolve to `navy`. With scripting and media-query support, visitors without a saved override follow their device Light or Dark preference. The `navy` identifier is displayed as My mode. |
| `enable_skeletons` | Loading fallback behavior. |
| `enable_scroll_motion` | Page and section motion behavior. |
| `enable_glass_effects` | `data-glass-effects` value on the site shell. |
| `enable_recommendations` | Recommendations Home section, detail content, and route eligibility. |
| `show_empty_recommendations` | Allows an empty Recommendations section and route. |
| `max_home_research_items` | Positive Home Research limit. |
| `max_home_project_items` | Positive Home Projects limit. |
| `max_home_experience_items` | Normalized compatibility setting with no current selector effect. |
| `max_home_recommendation_items` | Positive Home Recommendations limit; otherwise three. |
| `max_home_skill_items` | Positive flat skill limit before grouping. |
| `recommendations_nav_label` | Header navigation label only. |
| `copyright_owner` | Footer owner, with profile full name fallback. |
| `license_name`, `license_url` | Footer license resource when both are populated. |
| `repository_url` | Preferred footer source-code destination. |
| `legal_contact_email` | Footer contact email, with profile email fallback. |
| `legal_effective_date` | Security notice date. The Terms, Contact Terms, and Privacy Notice keep component-owned revision dates beside their route copy. |
| `hosting_provider_name`, `hosting_privacy_url` | Privacy and hosting notice content. |

The footer's notice labels, internal notice routes, descriptive text, and closing statement are component-owned. The footer always includes the contact form, adds contact email when available, and conditionally adds repository and license resources.

## Compatibility fields without a current UI consumer

These accepted fields should not be treated as display controls:

- profile: `previous_experience_id`, `primary_cta_label`, `secondary_cta_label`;
- links: `icon`, `show_in_footer`;
- recommendations: `home_quote`, `context`, `skills`;
- education: `home_summary`, `detail_summary`, `detail_order`;
- site settings: `max_home_experience_items`.

## Authoritative implementation

| Concern | Source |
| --- | --- |
| Home selection | `src/features/home/content/selectHomeContent.ts` and `src/lib/content/selectVisibleContent.ts` |
| Detail and recommendation selection | feature-owned `content/select*DetailContent.ts` modules and `src/features/recommendations/content/selectRecommendationContent.ts` |
| Shared ordering | `src/lib/content/sortPortfolioContent.ts` |
| Profile overview fallbacks | `src/features/home/content/profileOverview.ts` |
| Home composition | `src/features/home/components/HomeOverview.tsx` |
| Header link selection and navigation | `src/components/layout/BlobHeader.tsx`, `src/components/navigation/navigationItems.ts` |
| Footer resources | `src/components/layout/BlobFooter.tsx` |
| Collection renderers | `src/components/portfolio/` |
| Route consumers | `src/app/` |
