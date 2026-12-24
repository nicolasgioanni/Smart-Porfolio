# contact-functions

Contact endpoints, shared browser/server validation, and server security modules. Trace request validation, Turnstile and inbox verification, reservation and delivery; retain server-side enforcement and the offline TLD snapshot.

Start at `functions/api/contact.ts` and inspect `functions/api/contact.test.ts`. Read the [portfolio-release-security](../skills/portfolio-release-security/SKILL.md) and [authority](../../docs/security/CONTACT_SYSTEM.md#endpoint-contract) for this contract. Run `npm run test:contact-functions` as applicable.

For edge limits, compare the [operator profile](../../security/contact-rate-limit.json) with both Function paths and follow the [Free plan procedure](../../docs/security/CONTACT_SYSTEM.md#free-plan-burst-protection). Keep Cloudflare account readback separate from offline checks.

Keep [completion events](../../docs/security/CONTACT_SYSTEM.md#privacy-storage-and-logging) limited to fixed labels and time buckets. Never include message data, identifiers or raw errors. Test early exits, redaction and logger failure.

Consumers: contact-ui. Migrations, endpoint routes or provider configuration require migrations and release-security guidance.
