import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CalcPrincipal } from "@/lib/calculations/access";
import { canAccessCalculationModuleForRole, canUseCalculationRole } from "@/lib/calculations/roles";
import { portalCatalogueCards } from "@/lib/calculations/portal-catalogue";

const trainerA: CalcPrincipal = {
  userId: "trainer-a",
  email: "trainer-a@example.test",
  name: "Trainer A",
  role: "TRAINER",
};

const trainerB: CalcPrincipal = {
  userId: "trainer-b",
  email: "trainer-b@example.test",
  name: "Trainer B",
  role: "TRAINER",
};

const admin: CalcPrincipal = {
  userId: "admin",
  email: "admin@example.test",
  name: "Admin",
  role: "ADMIN",
};

const student: CalcPrincipal = {
  userId: "student",
  email: "student@example.test",
  name: "Student",
  role: "STUDENT",
};

const runInput = {
  moduleKey: "jet_fire",
  moduleSlug: "jet-fire",
  moduleName: "Jet Fire",
  moduleVersion: "test",
  inputs: { release_rate_kg_s: 1 },
  output: { heat_flux_kw_m2: 5, chart: { series: [] }, log: ["ok"] },
  status: "completed",
};

let tempDir = "";

async function loadCaseDb() {
  return import("@/lib/calculations/case-db");
}

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "eie-calc-auth-"));
  process.env.CALCULATION_STORE_DIR = tempDir;
  process.env.CALCULATION_STORE_BACKEND = "test-memory";
  const db = await loadCaseDb();
  db.resetCalculationDbForTests();
});

afterEach(async () => {
  const db = await loadCaseDb();
  db.resetCalculationDbForTests();
  delete process.env.CALCULATION_STORE_DIR;
  delete process.env.CALCULATION_STORE_BACKEND;
  if (tempDir) {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

describe("calculation case database authorization", () => {
  it("allows students into calculations but only grants Jet Fire module access", () => {
    expect(canUseCalculationRole(student.role)).toBe(true);
    expect(canAccessCalculationModuleForRole(student.role, { slug: "jet-fire", key: "jet-fire-radiation" })).toBe(true);
    expect(canAccessCalculationModuleForRole(student.role, { slug: "pool-fire", key: "pool-fire-thermal-radiation" })).toBe(false);
    expect(canAccessCalculationModuleForRole(trainerA.role, { slug: "pool-fire", key: "pool-fire-thermal-radiation" })).toBe(true);
    expect(canAccessCalculationModuleForRole(admin.role, { slug: "qra", key: "qra" })).toBe(true);
  });

  it("shows students every catalogue card while only Jet Fire is openable", () => {
    const cards = portalCatalogueCards(student.role);

    expect(cards.length).toBeGreaterThan(1);
    expect(cards.map((item) => item.slug)).toContain("pool-fire");
    expect(cards.filter((item) => item.canOpen).map((item) => item.slug)).toEqual(["jet-fire"]);
  });

  it("hides Trainer B projects, cases, files, runs, and history from Trainer A while admin retains access", async () => {
    const db = await loadCaseDb();
    const projectA = await db.createProject(trainerA, { name: "Trainer A project" });
    const projectB = await db.createProject(trainerB, { name: "Trainer B project" });

    const savedA = await db.saveCalculationCaseRun({
      principal: trainerA,
      projectId: projectA.id,
      title: "Trainer A case",
      ...runInput,
    });
    const savedB = await db.saveCalculationCaseRun({
      principal: trainerB,
      projectId: projectB.id,
      title: "Trainer B case",
      ...runInput,
    });
    const upload = await db.addCaseUpload(trainerB, savedB.caseId, {
      originalName: "trainer-b.txt",
      contentType: "text/plain",
      bytes: Buffer.from("private"),
    });
    const caseB = await db.getCaseDetail(trainerB, savedB.caseId);
    expect(caseB).not.toBeNull();
    const exportId = caseB?.exports[0]?.id;
    expect(exportId).toBeTypeOf("number");

    expect((await db.listProjects(trainerA)).map((project) => project.id)).toEqual([projectA.id]);
    expect(await db.getProject(trainerA, projectB.id)).toBeNull();
    expect(await db.getCaseDetail(trainerA, savedB.caseId)).toBeNull();
    expect(await db.getSavedRun(trainerA, savedB.publicId)).toBeNull();
    expect(await db.getUploadFile(trainerA, upload.uploadId)).toBeNull();
    expect(await db.getExportFile(trainerA, exportId ?? 0)).toBeNull();
    expect((await db.listModuleHistory(trainerA, "jet-fire")).map((item) => item.id)).toEqual([savedA.caseId]);

    await expect(db.updateCaseDetails(trainerA, savedB.caseId, { title: "stolen" })).rejects.toThrow(db.CalculationNotFoundError);
    await expect(db.changeCaseStatus(trainerA, savedB.caseId, "Checked")).rejects.toThrow(db.CalculationNotFoundError);
    await expect(db.cloneCase(trainerA, savedB.caseId)).rejects.toThrow(db.CalculationNotFoundError);
    await expect(db.addCaseUpload(trainerA, savedB.caseId, {
      originalName: "stolen.txt",
      bytes: Buffer.from("nope"),
    })).rejects.toThrow(db.CalculationNotFoundError);
    await expect(db.saveCalculationCaseRun({
      principal: trainerA,
      caseId: savedB.caseId,
      projectId: projectB.id,
      title: "stolen run",
      ...runInput,
    })).rejects.toThrow(db.CalculationNotFoundError);

    expect((await db.listProjects(admin)).map((project) => project.id).sort((left, right) => left - right)).toEqual([projectA.id, projectB.id]);
    expect((await db.getProject(admin, projectB.id))?.id).toBe(projectB.id);
    expect((await db.getCaseDetail(admin, savedB.caseId))?.id).toBe(savedB.caseId);
    expect((await db.getSavedRun(admin, savedB.publicId))?.caseId).toBe(savedB.caseId);
    expect((await db.getUploadFile(admin, upload.uploadId))?.caseId).toBe(savedB.caseId);
    expect((await db.getExportFile(admin, exportId ?? 0))?.caseId).toBe(savedB.caseId);
    expect((await db.listModuleHistory(admin, "jet-fire")).map((item) => item.id).sort((left, right) => left - right)).toEqual([
      savedA.caseId,
      savedB.caseId,
    ]);
  });

  it("rejects a supplied project id that does not match the authorized case", async () => {
    const db = await loadCaseDb();
    const project = await db.createProject(trainerA, { name: "Trainer A project" });
    const otherProject = await db.createProject(trainerA, { name: "Trainer A other project" });
    const saved = await db.saveCalculationCaseRun({
      principal: trainerA,
      projectId: project.id,
      title: "Trainer A case",
      ...runInput,
    });

    await expect(db.saveCalculationCaseRun({
      principal: trainerA,
      projectId: otherProject.id,
      caseId: saved.caseId,
      title: "bad project override",
      ...runInput,
    })).rejects.toThrow("Case does not belong to the supplied project.");
  });
});
