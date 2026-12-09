import { mkdtemp, mkdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  copyEnvExampleIfMissing,
  createGeneratedContentState,
  createPackageState,
  findAvailablePort,
  findProjectRoot,
  generatedContentRelativePath,
  isDependencyInstallCurrent,
  isGeneratedContentStale,
  isSupportedNodeVersion,
  setupStateRelativePath,
  writeGeneratedContentState,
  writeSetupState
} from "./lib/localAutomation.mjs";

const temporaryDirectories = [];

async function createTemporaryProject() {
  const directory = await mkdtemp(path.join(os.tmpdir(), "portfolio-local-automation-"));
  temporaryDirectories.push(directory);
  await writeFile(path.join(directory, "package.json"), JSON.stringify({ name: "demo", scripts: {} }), "utf8");
  await writeFile(path.join(directory, "package-lock.json"), JSON.stringify({ lockfileVersion: 3 }), "utf8");
  return directory;
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("local automation helpers", () => {
  it("accepts only supported stable Node.js versions", () => {
    for (const version of ["22.22.2", "v22.23.3", "24.15.0", "24.16.1", "26.0.0", "27.1.0"]) {
      expect(isSupportedNodeVersion(version), version).toBe(true);
    }
    for (const version of ["22.22.1", "23.0.0", "24.14.9", "25.0.0", "20.19.0", "26.0.0-rc.1", "invalid"]) {
      expect(isSupportedNodeVersion(version), version).toBe(false);
    }
  });

  it("finds a project root by package.json", async () => {
    const projectRoot = await createTemporaryProject();
    const childDirectory = path.join(projectRoot, "nested", "child");
    await mkdir(childDirectory, { recursive: true });

    expect(findProjectRoot(childDirectory)).toBe(projectRoot);
  });

  it("creates .env from .env.example without overwriting local configuration", async () => {
    const projectRoot = await createTemporaryProject();
    const envPath = path.join(projectRoot, ".env");
    await writeFile(path.join(projectRoot, ".env.example"), "EXAMPLE_VALUE=\n", "utf8");

    expect(await copyEnvExampleIfMissing(projectRoot)).toBe(true);
    expect(await readFile(envPath, "utf8")).toBe("EXAMPLE_VALUE=\n");

    await writeFile(envPath, "EXAMPLE_VALUE=local\n", "utf8");
    expect(await copyEnvExampleIfMissing(projectRoot)).toBe(false);
    expect(await readFile(envPath, "utf8")).toBe("EXAMPLE_VALUE=local\n");
  });

  it("marks dependencies current only when node_modules and setup hashes match", async () => {
    const projectRoot = await createTemporaryProject();
    await mkdir(path.join(projectRoot, "node_modules", "next", "dist", "bin"), { recursive: true });
    await writeFile(path.join(projectRoot, "node_modules", ".package-lock.json"), "{}", "utf8");
    await writeFile(path.join(projectRoot, "node_modules", "next", "package.json"), "{}", "utf8");
    await writeFile(path.join(projectRoot, "node_modules", "next", "dist", "bin", "next"), "", "utf8");
    const state = await createPackageState(projectRoot);
    await writeSetupState(projectRoot, state);

    expect(await isDependencyInstallCurrent(projectRoot)).toBe(true);

    await writeFile(path.join(projectRoot, "package.json"), JSON.stringify({ name: "demo", version: "changed" }), "utf8");
    expect(await isDependencyInstallCurrent(projectRoot)).toBe(false);
    expect(existsSync(path.join(projectRoot, setupStateRelativePath))).toBe(true);
  });

  it("rejects an empty dependency directory and changed runtime identity", async () => {
    const projectRoot = await createTemporaryProject();
    await mkdir(path.join(projectRoot, "node_modules", "next"), { recursive: true });
    await writeSetupState(projectRoot, await createPackageState(projectRoot));
    expect(await isDependencyInstallCurrent(projectRoot)).toBe(false);
  });

  it("detects stale generated content from deterministic input hashes", async () => {
    const projectRoot = await createTemporaryProject();
    const generatedPath = path.join(projectRoot, generatedContentRelativePath);
    const templateDirectory = path.join(projectRoot, "src", "content", "templates");
    await mkdir(path.dirname(generatedPath), { recursive: true });
    await mkdir(templateDirectory, { recursive: true });
    await writeFile(
      generatedPath,
      JSON.stringify({ metadata: { contentHash: "a".repeat(64), generatedAt: "2025-01-01T00:00:00.000Z" } }),
      "utf8"
    );
    const templatePath = path.join(templateDirectory, "profile.csv");
    await writeFile(templatePath, "key,value\nfull_name,Demo\n", "utf8");

    await writeGeneratedContentState(projectRoot, await createGeneratedContentState(projectRoot));
    expect(await isGeneratedContentStale(projectRoot)).toBe(false);

    const fixedDate = new Date("2025-01-01T00:00:00Z");
    await writeFile(templatePath, "key,value\nfull_name,Changed\n", "utf8");
    await utimes(generatedPath, fixedDate, fixedDate);
    await utimes(templatePath, fixedDate, fixedDate);

    expect(await isGeneratedContentStale(projectRoot)).toBe(true);
  });

  it("treats a changed content toolchain as stale even when source files are unchanged", async () => {
    const projectRoot = await createTemporaryProject();
    const generatedPath = path.join(projectRoot, generatedContentRelativePath);
    await mkdir(path.dirname(generatedPath), { recursive: true });
    await writeFile(
      generatedPath,
      JSON.stringify({ metadata: { contentHash: "a".repeat(64), generatedAt: "2025-01-01T00:00:00.000Z" } }),
      "utf8"
    );
    await writeGeneratedContentState(projectRoot, await createGeneratedContentState(projectRoot));

    await writeFile(path.join(projectRoot, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, changed: true }), "utf8");
    expect(await isGeneratedContentStale(projectRoot)).toBe(true);
  });

  it("treats changed generated output as stale", async () => {
    const projectRoot = await createTemporaryProject();
    const generatedPath = path.join(projectRoot, generatedContentRelativePath);
    await mkdir(path.dirname(generatedPath), { recursive: true });
    await writeFile(generatedPath, JSON.stringify({ metadata: { contentHash: "a".repeat(64), generatedAt: "2025-01-01T00:00:00.000Z" } }), "utf8");
    await writeGeneratedContentState(projectRoot, await createGeneratedContentState(projectRoot));
    await writeFile(generatedPath, JSON.stringify({ metadata: { contentHash: "b".repeat(64), generatedAt: "2025-01-01T00:00:00.000Z" } }), "utf8");
    expect(await isGeneratedContentStale(projectRoot)).toBe(true);
  });

  it("finds the next available port", async () => {
    const occupiedServer = net.createServer();
    await new Promise((resolve) => occupiedServer.listen(0, "127.0.0.1", resolve));
    const address = occupiedServer.address();
    const occupiedPort = typeof address === "object" && address ? address.port : 0;

    try {
      expect(await findAvailablePort(occupiedPort, occupiedPort + 1)).toBe(occupiedPort + 1);
    } finally {
      await new Promise((resolve) => occupiedServer.close(resolve));
    }
  });
});
