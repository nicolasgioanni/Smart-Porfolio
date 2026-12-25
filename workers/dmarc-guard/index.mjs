import { observeDns } from "../../scripts/observability/dns.mjs";
import { runGuard } from "./control.mjs";
import { changePolicy, readRecord } from "./dns.mjs";
import { reviewReports } from "./review.mjs";
import { publishWeekly, weeklyDue } from "./weekly.mjs";
import { collectHistory } from "./history.mjs";
import { examine, publishStatus } from "./evidence.mjs";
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
  function database(scope = "normal", source = db) {
    return {
      prepare(sql) {
        const statement = source.prepare(sql);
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

const collectionCron = "7,22,37,52 * * * *";
const unavailable = { status: "unavailable", cleanWeeks: 0 };
async function report(guard, fields) {
  if (!guard) return;
  try {
    await publishStatus({ guard, ...fields });
  } catch {
    console.warn("Guard status unavailable");
  }
}

export async function runScheduled(env, { now = Date.now(), fetcher = fetch, cron = "" } = {}) {
  const armed = env?.GUARD_ARMED === "true";
  const collect = env?.GUARD_COLLECT === "true";
  const limit = budget(env?.GUARD_DB, fetcher);
  const guard = env?.GUARD_DB && limit.database();
  try {
    if (!Number.isSafeInteger(now) || now <= 0 || typeof fetcher !== "function") throw Error();
    // Separate invocations keep an unavailable report provider and its
    // subrequest budget off the rollback path.
    if (cron === collectionCron) {
      if (!collect) return;
      const record = await readRecord(env, limit.network());
      let weekly = false;
      try {
        weekly = await weeklyDue(guard, now);
      } catch {
        // A reporting outage must not stop the regular collection or rollback.
        console.warn("Weekly summary unavailable");
      }
      const status = await collectHistory({
        weekly,
        db: guard,
        record,
        now,
        token: env.POSTMARK_DMARC_TOKEN,
        fetcher: limit.network()
      });
      console.log(JSON.stringify({ collection: status }));
      if (status === "unavailable") throw Error();
      if (weekly && status === "complete") {
        const publication = await publishWeekly({ db: guard, record, now });
        console.log(JSON.stringify({ weekly: publication }));
      }
      return;
    }
    if (!armed && !collect) {
      const observation = await observeDns({ fetcher: limit.network() });
      const checks = observation.findings.filter(({ status }) => status === "pass").length;
      const status =
        checks === 6 ? "pass" : observation.findings.some(({ status }) => status === "fail") ? "fail" : "unavailable";
      await report(guard, { now, armed, observation });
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
    if (!guard) throw Error();
    const record = await readRecord(env, limit.network());
    let sensor = "unknown",
      evidence = null,
      observation;
    if (armed) {
      try {
        const health = await sampleSenderAuth({
          db: limit.database("sensor"),
          now,
          record,
          fetcher: limit.network("sensor")
        });
        if (sensorStatuses.has(health)) sensor = health;
      } catch {
        /* Unknown sender health blocks promotion, never rollback. */
      }
    }
    if (env.EVIDENCE_DB) {
      try {
        evidence = await examine({ guard, db: limit.database("evidence", env.EVIDENCE_DB), now, record });
      } catch {
        /* Unavailable delivery evidence also leaves DNS-loss rollback operational. */
      }
    }
    // These are private deployment attestations after the operator has checked
    // the real sender inventory and rehearsed both rollbacks for this release.
    const verified = env.GUARD_ROLLBACK_VERIFIED === "v2" && env.GUARD_SENDERS_VERIFIED === "true";
    const result = armed
      ? await runGuard({
          db: guard,
          now,
          armed,
          record,
          review: async () => {
            if (!verified || !collect || sensor !== "healthy" || !evidence?.eligible) return unavailable;
            return reviewReports({
              record,
              now,
              token: env.POSTMARK_DMARC_TOKEN,
              fetcher: limit.network("review"),
              history: evidence.history,
              onObservation: (value) => {
                observation = value;
              }
            });
          },
          change: (previous, next, restore) => changePolicy(env, previous, next, limit.network(), restore)
        })
      : { status: "disarmed", policy: record.policy };
    if (!guardStatuses.has(result?.status) || result.status === "error") throw Error();
    // Diagnostics are best effort *after* processing incidents and DNS changes.
    if (!observation) {
      try {
        observation = await observeDns({ fetcher: limit.network() });
      } catch {
        /* unavailable */
      }
    }
    await report(guard, {
      now,
      armed,
      observation,
      result,
      evidence,
      rollbackReady: verified && evidence?.failures !== null && evidence?.fresh === true && sensor === "healthy"
    });
    console.log(
      JSON.stringify({ status: result.status, policy: policies.has(result.policy) ? result.policy : "unknown", sensor })
    );
  } catch {
    if (cron !== collectionCron) await report(guard, { now, armed, result: { status: "error" } });
    console.log(JSON.stringify({ status: "error" }));
    throw new Error("DMARC guard failed");
  }
}

export default {
  async scheduled(event, env) {
    let cron = event.cron;
    if (cron === "0,7,15,22,30,37,45,52 * * * *") {
      const time = event.scheduledTime;
      const minute = new Date(time).getUTCMinutes() % 15;
      if (!Number.isSafeInteger(time) || time <= 0 || (minute !== 0 && minute !== 7)) {
        throw Error("Invalid guard schedule");
      }
      cron = minute === 7 ? collectionCron : "*/15 * * * *";
    }
    await runScheduled(env, { cron });
  }
};
