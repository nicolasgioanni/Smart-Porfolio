# contact-ui

Contact form, notifications and browser validation. Trace form validation, Turnstile, request and notifications; preserve recovery and keyboard behavior.

Start at `src/features/contact/components/ContactForm.tsx` and inspect `src/features/contact/components/contactRequest.test.ts`. Read the [portfolio-interface-contracts](../skills/portfolio-interface-contracts/SKILL.md) and [authority](../../docs/security/CONTACT_SYSTEM.md#client-experience) for this contract. Run `npm run test:e2e:contact` as applicable.

Treat HTTP `429` as a rate limit even when the edge returns HTML. Preserve the draft and the original locked payload on delivery retries. Use simulated providers for browser checks.

Consumers: none recorded. Endpoint or validation changes require contact-functions and release-security guidance.
