# Smart Portfolio documentation

This documentation explains how Smart Portfolio is authored, built, tested, deployed, operated, and reviewed. The root [project README](../README.md) is the visitor-facing overview. The guides here provide the implementation detail needed to change the system safely.

## Documentation principles

- Implementation is authoritative. Package scripts, application code, validators, Cloudflare Functions, and GitHub Actions take precedence over prose.
- Public portfolio content and private runtime configuration are separate concerns.
- A guide explains a system or procedure. A checklist provides a concise verification pass and links to its guide.
- Shared facts should have one detailed home and be linked elsewhere instead of copied.
- Documentation changes are part of the quality gate and must pass `npm run docs:check`.

## Choose a path

| Reader | Start with | Continue with |
| --- | --- | --- |
| Portfolio owner or developer setting up a local copy | [Local development](development/LOCAL_DEVELOPMENT.md) | [Agent ownership map](development/AGENT_MAP.md) | Task routing and maintained ownership boundaries. |
| [CI input and evidence contracts](quality/CI_CONTRACTS.md) | Candidate, snapshot, receipt, rerun, and deployment contracts. |
| [Agent workflow](development/AGENT_WORKFLOW.md) for repository changes, or [local content editing](content/LOCAL_CONTENT_EDITING.md) for content updates |
| Agent or automated contributor | [Agent ownership map](development/AGENT_MAP.md) | Task routing and maintained ownership boundaries. |
| [CI input and evidence contracts](quality/CI_CONTRACTS.md) | Candidate, snapshot, receipt, rerun, and deployment contracts. |
| [Agent workflow](development/AGENT_WORKFLOW.md) | [Local development](development/LOCAL_DEVELOPMENT.md), the selected repository skill, and [testing](quality/TESTING.md) |
| Design contributor | [Design system](design/DESIGN_SYSTEM.md) | [Accessibility](design/ACCESSIBILITY.md), [animation guidelines](design/ANIMATION_GUIDELINES.md), and [skeleton loading guidelines](design/SKELETON_LOADING_GUIDELINES.md) |
| Deployment operator restoring this service or adapting a fork | [Deployment](operations/DEPLOYMENT.md) | [Operations](operations/OPERATIONS.md), [testing](quality/TESTING.md), and [troubleshooting](development/TROUBLESHOOTING.md) |
| Security reviewer | [Security](security/SECURITY.md) | [Contact system](security/CONTACT_SYSTEM.md), [architecture](architecture/ARCHITECTURE.md), and [security checklist](security/SECURITY_CHECKLIST.md) |

## Dependency and setup contract

1. Install a Node 22 release selected by [`.nvmrc`](../.nvmrc) that meets the minimum declared by `package.json`; the setup helper enforces that minimum.
2. Use `npm ci` for a reproducible dependency installation. [`package-lock.json`](../package-lock.json) locks the exact dependency tree and must stay synchronized with [`package.json`](../package.json).
3. Run the Windows `npm run setup:local` command or the cross-platform `npm run setup:local:node` command from [Local development](development/LOCAL_DEVELOPMENT.md). The helper creates an ignored `.env` from `.env.example`, installs dependencies when required, and prepares local content.

This is an npm repository: `package.json`, `package-lock.json`, and `.nvmrc` are the dependency requirements. A separate `requirements.txt` would not be used by the application or CI.

## Start here

| Document | Purpose |
| --- | --- |
| [Project README](../README.md) | Product overview, architecture summary, setup path, route map, and links into the documentation suite. |
| [Architecture](architecture/ARCHITECTURE.md) | System boundaries, layers, data flow, tradeoffs, and authoritative implementation sources. |
| [Implementation inventory](architecture/IMPLEMENTATION_INVENTORY.md) | Source-of-truth and guide ownership map. |
| [Project structure](architecture/PROJECT_STRUCTURE.md) | Repository tree, route ownership, component groups, tests, and guidance on where changes belong. |

## Content authoring

| Document | Purpose |
| --- | --- |
| [Content pipeline](content/CONTENT_PIPELINE.md) | Local and remote source modes, XLSX validation, normalization, generated JSON, and semantic hashing. |
| [Content sheet schema](content/CONTENT_SHEET_SCHEMA.md) | Exact field reference for supported source data. |
| [Content mapping](content/CONTENT_MAPPING.md) | Mapping from source fields through generated types and selectors to routes and components. |
| [Local content editing](content/LOCAL_CONTENT_EDITING.md) | Owner-focused procedure for editing local templates, assets, and workbook-backed content. |
| [Content replacement checklist](content/CONTENT_REPLACEMENT_CHECKLIST.md) | Short publication checklist for replacing portfolio content safely. |
| [Asset provenance](content/ASSET_PROVENANCE.md) | Source, publication status, and transformation record for externally sourced public assets. |
| [Research media](content/RESEARCH_MEDIA.md) | Publication facts, accessibility artifacts, and integrity contracts for self-hosted Research media. |
| [Project showcase](content/PROJECT_SHOWCASE.md) | Workbook import handoff, preview provenance, and interaction contract for the Projects gallery. |

## Design and user experience

| Document | Purpose |
| --- | --- |
| [Design system](design/DESIGN_SYSTEM.md) | Themes, tokens, solid surface primitives, layout, cards, interactions, and contribution rules. |
| [Accessibility](design/ACCESSIBILITY.md) | Accessibility practices, interaction contracts, known limits, and verification steps. |
| [Animation guidelines](design/ANIMATION_GUIDELINES.md) | Approved motion behavior, timing, reduced-motion handling, and interaction constraints. |
| [Skeleton loading guidelines](design/SKELETON_LOADING_GUIDELINES.md) | Route loading states, static-first constraints, layout matching, and accessibility behavior. |

## Development and quality

| Document | Purpose |
| --- | --- |
| [Local development](development/LOCAL_DEVELOPMENT.md) | Supported Node.js version, setup commands, development servers, local content, and Pages Function testing. |
| [Agent ownership map](development/AGENT_MAP.md) | Task routing and maintained ownership boundaries. |
| [CI input and evidence contracts](quality/CI_CONTRACTS.md) | Candidate, snapshot, receipt, rerun, and deployment contracts. |
| [Agent workflow](development/AGENT_WORKFLOW.md) | Portable repository-local guidance, focused skills, durable decisions, and model routing. |
| [Testing](quality/TESTING.md) | Test layers, focused commands, Playwright navigation, recommendation, and footer coverage, the full quality gate, CI behavior, and test-extension guidance. |
| [CircleCI validation](quality/CIRCLECI.md) | Change-aware PR testing, verification by the required GitHub check, and the production release boundary. |
| [Engineering standards](development/ENGINEERING_STANDARDS.md) | Concise architecture, component, styling, test, and dependency rules. |
| [Interaction usability audit](quality/INTERACTION_USABILITY_AUDIT.md) | Findings and visual evidence for keyboard focus, navigation motion, and Contact recovery. |
| [Quality checklist](quality/QUALITY_CHECKLIST.md) | General pre-merge verification checklist. |
| [Repository reachability audit](quality/UNUSED_CODE_AUDIT.md) | Evidence, retention decisions, and the removal standard for unused-code reviews. |
| [Performance budget](quality/PERFORMANCE_BUDGET.md) | Runtime, JavaScript, asset, surface, motion, and build constraints. |
| [Performance checklist](quality/PERFORMANCE_CHECKLIST.md) | Focused pre-merge performance review. |

## Deployment and operations

| Document | Purpose |
| --- | --- |
| [Deployment](operations/DEPLOYMENT.md) | GitHub and Cloudflare setup, environment separation, release governance, and first deployment. |
| [Search indexing](operations/SEARCH_INDEXING.md) | Canonical identity, route classification, search files, and operator checks. |
| [Runtime posture](operations/RUNTIME_POSTURE.md) | Daily public checks, weekly DMARC review, Contact diagnostics and private operator verification. |
| [Operations](operations/OPERATIONS.md) | Event behavior, candidate selection, exact-artifact deployment, manifests, smoke tests, retries, and rollback considerations. |
| [Terraform ownership preparation](infrastructure/TERRAFORM_OWNERSHIP.md) | Inactive Terraform source boundary, saved-plan review, and adoption prerequisites. |
| [Troubleshooting](development/TROUBLESHOOTING.md) | Symptoms, likely causes, diagnostics, safe corrections, and actions to avoid. |

## Security and data handling

| Document | Purpose |
| --- | --- |
| [Security](security/SECURITY.md) | Threat model, trust boundaries, public and private data, headers, URL rules, contact security, and publication review. |
| [Contact system](security/CONTACT_SYSTEM.md) | Client workflow, verification ticket, request validation, Turnstile, Resend, configuration, and abuse controls. |
| [Scanner governance](security/SCANNER_GOVERNANCE.md) | Independent security jobs, private report handling, and scoped exception review. |
| [Security checklist](security/SECURITY_CHECKLIST.md) | Concise operational security review linked to the deeper guides. |

## Maintenance

| Document | Purpose |
| --- | --- |
| [Maintenance](development/MAINTENANCE.md) | Safe extension patterns for content fields, routes, UI, themes, Functions, CI, and deployment. |

## Sources of truth

Use the narrowest authoritative implementation source when documentation and code differ.

| Topic | Authoritative implementation |
| --- | --- |
| Dependencies, Node.js version, and commands | `package.json`, `package-lock.json`, and `.nvmrc` |
| Static export and route implementation | `next.config.mjs` and `src/app/` |
| Content types and runtime validation | `src/content/types.ts` and `src/lib/content/` |
| Workbook download and structure | `scripts/fetchPortfolioContent.ts` and `scripts/lib/portfolioContentGeneration.ts` |
| Home selection and section order | `src/features/home/content/selectHomeContent.ts` and `src/features/home/components/HomeOverview.tsx` |
| Themes, layout, motion, and styling | `src/components/`, `src/lib/theme/`, and `src/styles/` |
| Contact request boundary | `functions/api/`, `functions/_shared/contact.ts`, and `src/features/contact/` |
| Function routing and static headers | `public/_routes.json` and `public/_headers` |
| Cloudflare configuration | `wrangler.jsonc` |
| Verification and deployment behavior | `.github/workflows/ci.yml` and `scripts/` |
| License | `LICENSE` |

## Keeping documentation synchronized

1. Change implementation and tests together.
2. Update the guide that owns the affected behavior.
3. Update the concise checklist that verifies it, if one exists.
4. Replace duplicated detail elsewhere with a descriptive link.
5. Run `npm run docs:check` and the relevant focused tests.
6. Run `npm run verify` before delivery.

When adding a document, give it one clear purpose, add it to the appropriate table above, and link it from the guide that introduces the concept. Do not publish secret values, the workbook URL, private recipient configuration, or machine-specific paths.
