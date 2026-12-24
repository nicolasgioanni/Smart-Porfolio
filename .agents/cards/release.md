# release

Release artifacts, deployment and security checks. Trace sealed candidate, artifact integrity, static-export adapter, runtime configuration and deployment verification. Keep `next.config.mjs` and `scripts/normalizeNextStaticExport.mjs` together.

Start at `scripts/release.mjs` and inspect `scripts/release/sealedRelease.test.mjs`. Read the [portfolio-release-security](../skills/portfolio-release-security/SKILL.md) and [authority](../../docs/operations/DEPLOYMENT.md#single-snapshot-exact-artifact-pipeline) for this contract. Run `npm run release:verify` as applicable.

For [scheduled health checks](../../docs/operations/RUNTIME_POSTURE.md#scheduled-health-checks), run `npm run test:observability`. Keep the weekly monitor read-only. The [one-time controller provisioning](../../docs/operations/RUNTIME_POSTURE.md#one-time-controller-provisioning) is a separate, temporary owner-authorized deployment. Remove its Worker grant and workflow after use. Monitoring cannot authorize a release or DNS edit. The [private DMARC guard](../../docs/operations/RUNTIME_POSTURE.md#private-dmarc-guard) has separate credentials, storage and activation. Keep it disarmed by default. Never create sender receipts from test fixtures, job summaries or aggregate results. Keep inbound mail and webhooks separate from the policy database. Verify both rollback paths before activation.

Keep the SOC summary step names compatible with the owner dashboard. Preserve failed job outcomes and omit private provider data.

Consumers: none recorded. Changes to endpoints, migrations or infrastructure require those owners and release-security guidance.
