import { observeDns } from "../../scripts/observability/dns.mjs";
import { runGuard } from "./control.mjs";
import { changePolicy, readRecord } from "./dns.mjs";
import { reviewReports } from "./review.mjs";
import { sampleSenderAuth } from "./sensor.mjs";

const policies = new Set(["none", "quarantine", "reject"]);
const guardStatuses = new Set([
  "disarmed",
  "invalid",
  "blocked",
  "locked",
  "drift",
  "idle",
  "rolled_back",
  "promoted",
  "error"
]);
const sensorStatuses = new Set(["healthy", "suspect", "unknown", "incident"]);

// Count both D1 executions and network calls, retaining headroom for the
// controller's claim, verified DNS change and final state update.
function budget(db, fetcher) {
  let total = 0,
    sensorFetches = 0,
    sensorQueries = 0,
    reviewFetches = 0;
  const take = (limit = 48) => {
    if (total >= limit) throw Error("budget");
    total++;
  };
  const network =
    (scope = "normal") =>
    (...args) => {
      if (scope === "sensor" && ++sensorFetches > 4) throw Error("budget");
      if (scope === "review" && ++reviewFetches > 30) throw Error("budget");
      take(scope === "review" ? 40 : 48);
      return fetcher(...args);
    };
  function database(scope = "normal") {
    return {
      prepare(sql) {
        const statement = db.prepare(sql);
        const wrap = (prepared) => ({
          bind(...args) {
            return wrap(prepared.bind(...args));
          },
          first(...args) {
            query();
            return prepared.first(...args);
          },
          all(...args) {
            query();
            return prepared.all(...args);
          },
          run(...args) {
            query();
            return prepared.run(...args);
          }
        });
        function query() {
          if (scope === "sensor" && ++sensorQueries > 4) throw Error("budget");
          take();
        }
        return wrap(statement);
      }
    };
  }
  return { network, database };
}

export async function runScheduled(env, { now = Date.now(), fetcher = fetch } = {}) {
  try {
    if (env?.GUARD_ARMED !== "true") {
      const observation = await observeDns({ fetcher });
      const checks = observation.findings.filter(({ status }) => status === "pass").length;
      const status =
        checks === 6 ? "pass" : observation.findings.some(({ status }) => status === "fail") ? "fail" : "unavailable";
      console.log(
        JSON.stringify({
          disarmed: true,
          status,
          policy: policies.has(observation.policy) ? observation.policy : "unknown",
          checks
        })
      );
      return;
    }
    if (!env.GUARD_DB || !Number.isSafeInteger(now) || now <= 0 || typeof fetcher !== "function")
      throw Error("invalid");
    const limit = budget(env.GUARD_DB, fetcher);
    const record = await readRecord(env, limit.network());
    let sensor = "unknown";
    try {
      const result = await sampleSenderAuth({
        db: limit.database("sensor"),
        now,
        record,
        fetcher: limit.network("sensor")
      });
      if (sensorStatuses.has(result)) sensor = result;
    } catch {
      // Unknown sender health blocks promotion, but must not prevent rollback.
    }
    const result = await runGuard({
      db: limit.database(),
      now,
      armed: true,
      record,
      review: () =>
        sensor === "healthy"
          ? reviewReports({ record, token: env.POSTMARK_DMARC_TOKEN, now, fetcher: limit.network("review") })
          : Promise.resolve({ status: "unavailable", cleanWeeks: 0 }),
      change: (previous, next) => changePolicy(env, previous, next, limit.network())
    });
    if (!guardStatuses.has(result?.status) || result.status === "error") throw Error("guard");
    console.log(
      JSON.stringify({ status: result.status, policy: policies.has(result.policy) ? result.policy : "unknown", sensor })
    );
  } catch {
    console.log(JSON.stringify({ status: "error" }));
    throw new Error("DMARC guard failed");
  }
}

export default {
  async scheduled(_event, env) {
    await runScheduled(env);
  }
};
