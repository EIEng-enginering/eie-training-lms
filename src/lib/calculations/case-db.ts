import fs from "node:fs";
import path from "node:path";
import { Prisma } from "@prisma/client";
import type { CalcPrincipal } from "@/lib/calculations/access";
import { getCalculationStoreDir } from "@/lib/calculations/store";
import { prisma } from "@/lib/prisma";

export const WORKFLOW_STATUSES = ["Draft", "Checked", "Approved", "Issued"] as const;
export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number];

const EXPORT_NOTE = "PDF and XLSX are not yet wired. JSON and CSV are saved from the calculation result.";

export type CalcActor = CalcPrincipal;

export class CalculationNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CalculationNotFoundError";
  }
}

export type ProjectRecord = {
  id: number;
  name: string;
  reference: string | null;
  description: string | null;
  ownerUserId: string;
  ownerEmail: string | null;
  ownerName: string | null;
  createdAt: string;
  updatedAt: string;
  caseCount: number;
};

export type CaseListItem = {
  id: number;
  projectId: number;
  projectName: string;
  moduleKey: string;
  moduleSlug: string;
  moduleName: string;
  title: string;
  workflowStatus: string;
  latestInputVersion: number;
  runCount: number;
  createdByEmail: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ModuleHistoryRun = {
  id: number;
  publicId: string;
  executedAt: string;
  status: string;
  href: string;
};

export type ModuleHistoryCase = {
  id: number;
  title: string;
  projectId: number;
  projectName: string;
  moduleSlug: string;
  workflowStatus: string;
  updatedAt: string;
  runCount: number;
  runs: ModuleHistoryRun[];
};

type JsonRecord = Record<string, unknown>;
type Queryable = Pick<typeof prisma, "$queryRaw" | "$executeRaw">;

type CaseDetailRecord = CaseListItem & {
  notes: string | null;
  assumptions: string | null;
  clonedFromCaseId: number | null;
  createdByUserId: string;
  createdByName: string | null;
  inputs: {
    id: number;
    version: number;
    savedByEmail: string | null;
    createdAt: string;
    payload: JsonRecord;
  }[];
  runs: {
    id: number;
    publicId: string;
    status: string;
    moduleVersion: string;
    executedAt: string;
    triggeredByName: string | null;
    triggeredByEmail: string | null;
    inputVersion: number | null;
    href: string;
  }[];
  exports: {
    id: number;
    runId: number | null;
    exportType: string;
    fileName: string;
    note: string | null;
    createdAt: string;
  }[];
  uploads: {
    id: number;
    originalName: string;
    contentType: string | null;
    createdAt: string;
  }[];
  workflowEvents: {
    id: number;
    fromStatus: string;
    toStatus: string;
    note: string | null;
    actorEmail: string | null;
    createdAt: string;
  }[];
  audit: {
    id: number;
    actionType: string;
    message: string | null;
    actorEmail: string | null;
    createdAt: string;
  }[];
};

export type CaseDetail = CaseDetailRecord;

type SaveRunInput = {
  principal: CalcPrincipal;
  projectId?: number | null;
  caseId?: number | null;
  title?: string | null;
  moduleKey: string;
  moduleSlug: string;
  moduleName: string;
  moduleVersion: string;
  inputs: JsonRecord;
  output: JsonRecord;
  logText?: string;
  status?: string;
};

type ProjectRow = {
  id: number;
  name: string;
  reference: string | null;
  description: string | null;
  ownerUserId: string;
  ownerEmail: string | null;
  ownerName: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  caseCount?: number | bigint;
};

type CaseRow = {
  id: number;
  projectId: number;
  projectName?: string;
  moduleKey: string;
  moduleSlug: string;
  moduleName: string;
  createdByUserId: string;
  createdByEmail: string | null;
  createdByName: string | null;
  clonedFromCaseId: number | null;
  title: string;
  workflowStatus: string;
  notes: string | null;
  assumptions: string | null;
  latestInputVersion: number;
  createdAt: Date | string;
  updatedAt: Date | string;
  runCount?: number | bigint;
};

type InputRow = {
  id: number;
  caseId: number;
  version: number;
  savedByEmail: string | null;
  payload: unknown;
  createdAt: Date | string;
};

type RunRow = {
  id: number;
  publicId: string;
  caseId: number;
  status: string;
  moduleVersion: string;
  executedAt: Date | string;
  triggeredByName: string | null;
  triggeredByEmail: string | null;
  inputVersion: number | null;
  requestPayload?: unknown;
  outputPayload?: unknown;
  logText?: string;
};

type ExportRow = {
  id: number;
  caseId: number;
  runId: number | null;
  resultId?: number | null;
  exportType: string;
  fileName: string;
  storageKey?: string;
  note: string | null;
  createdAt: Date | string;
};

type UploadRow = {
  id: number;
  caseId: number;
  originalName: string;
  storedName?: string;
  contentType: string | null;
  storageKey?: string;
  createdAt: Date | string;
};

type WorkflowRow = {
  id: number;
  caseId: number;
  fromStatus: string;
  toStatus: string;
  note: string | null;
  actorEmail: string | null;
  createdAt: Date | string;
};

type AuditRow = {
  id: number;
  caseId?: number | null;
  actionType: string;
  objectType: string;
  objectId: string | null;
  message: string | null;
  actorEmail: string | null;
  createdAt: Date | string;
};

type SavedRunRow = RunRow &
  Partial<CaseRow> & {
    projectName?: string;
    requestPayload: unknown;
    outputPayload: unknown;
    logText: string;
    createdAt?: Date | string;
  };

type MemoryStore = {
  projectId: number;
  caseId: number;
  inputId: number;
  runId: number;
  resultId: number;
  uploadId: number;
  exportId: number;
  auditId: number;
  workflowId: number;
  projects: ProjectRow[];
  cases: CaseRow[];
  inputs: InputRow[];
  runs: (RunRow & { requestPayload: unknown; outputPayload: unknown; logText: string })[];
  uploads: UploadRow[];
  exports: ExportRow[];
  workflowEvents: WorkflowRow[];
  audit: AuditRow[];
};

function createMemoryStore(): MemoryStore {
  return {
    projectId: 1,
    caseId: 1,
    inputId: 1,
    runId: 1,
    resultId: 1,
    uploadId: 1,
    exportId: 1,
    auditId: 1,
    workflowId: 1,
    projects: [],
    cases: [],
    inputs: [],
    runs: [],
    uploads: [],
    exports: [],
    workflowEvents: [],
    audit: [],
  };
}

let memoryStore = createMemoryStore();

function isMemoryStoreEnabled() {
  return process.env.NODE_ENV === "test" && process.env.CALCULATION_STORE_BACKEND === "test-memory";
}

function isAdmin(principal: CalcPrincipal) {
  return principal.role === "ADMIN" || principal.role === "SUPER_ADMIN";
}

function canReadProject(principal: CalcPrincipal, projectId: number) {
  if (isAdmin(principal)) {
    return true;
  }
  return memoryStore.projects.some((project) => project.id === projectId && project.ownerUserId === principal.userId);
}

function nowDate() {
  return new Date();
}

function toIso(value: Date | string | null | undefined) {
  if (!value) {
    return "";
  }
  return value instanceof Date ? value.toISOString() : String(value);
}

function asNumber(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function jsonObject(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : {};
}

function prismaJson(value: unknown) {
  return JSON.stringify(value ?? {});
}

function projectOwnerSql(principal: CalcPrincipal, alias = "p") {
  if (isAdmin(principal)) {
    return Prisma.empty;
  }
  return Prisma.sql`AND ${Prisma.raw(`"${alias}"."ownerUserId"`)} = ${principal.userId}`;
}

function calculationExportsDir() {
  return path.join(getCalculationStoreDir(), "exports");
}

function calculationUploadsDir() {
  return path.join(getCalculationStoreDir(), "uploads");
}

function csvEscape(value: unknown) {
  const text =
    value == null
      ? ""
      : typeof value === "string"
        ? value
        : typeof value === "number" || typeof value === "boolean"
          ? String(value)
          : JSON.stringify(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function resultToCsv(result: JsonRecord) {
  const lines = ["section,key,value"];
  for (const [key, value] of Object.entries(result)) {
    if (value == null || ["string", "number", "boolean"].includes(typeof value)) {
      lines.push(["summary", key, value].map(csvEscape).join(","));
    }
  }
  if (result.chart && typeof result.chart === "object") {
    lines.push(["chart", "payload", result.chart].map(csvEscape).join(","));
  }
  if (result.risk_matrix && typeof result.risk_matrix === "object") {
    lines.push(["risk_matrix", "payload", result.risk_matrix].map(csvEscape).join(","));
  }
  lines.push(["note", "pdf_xlsx", EXPORT_NOTE].map(csvEscape).join(","));
  return `${lines.join("\n")}\n`;
}

function writeExportFiles(caseId: number, publicId: string, payload: JsonRecord) {
  const dir = path.join(calculationExportsDir(), String(caseId));
  fs.mkdirSync(dir, { recursive: true });
  const baseName = `case-${caseId}-run-${publicId}`;
  const jsonPath = path.join(dir, `${baseName}.json`);
  const csvPath = path.join(dir, `${baseName}.csv`);
  fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2), "utf8");
  fs.writeFileSync(csvPath, resultToCsv(jsonObject(payload.result)), "utf8");
  return [
    { exportType: "json", fileName: `${baseName}.json`, storageKey: jsonPath },
    { exportType: "csv", fileName: `${baseName}.csv`, storageKey: csvPath },
  ];
}

function logTextFromOutput(output: JsonRecord, fallback: string) {
  if (Array.isArray(output.log)) {
    return output.log.map((item) => String(item)).join("\n");
  }
  return fallback;
}

function mapProject(row: ProjectRow): ProjectRecord {
  return {
    id: asNumber(row.id),
    name: row.name,
    reference: row.reference,
    description: row.description,
    ownerUserId: row.ownerUserId,
    ownerEmail: row.ownerEmail,
    ownerName: row.ownerName,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
    caseCount: asNumber(row.caseCount),
  };
}

function mapCaseList(row: CaseRow): CaseListItem {
  return {
    id: asNumber(row.id),
    projectId: asNumber(row.projectId),
    projectName: row.projectName ?? "",
    moduleKey: row.moduleKey,
    moduleSlug: row.moduleSlug,
    moduleName: row.moduleName,
    title: row.title,
    workflowStatus: row.workflowStatus ?? "Draft",
    latestInputVersion: asNumber(row.latestInputVersion),
    runCount: asNumber(row.runCount),
    createdByEmail: row.createdByEmail,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

async function writeAudit(
  tx: Queryable,
  actor: CalcActor,
  entry: {
    caseId?: number | null;
    actionType: string;
    objectType: string;
    objectId: string;
    message: string;
    previous?: unknown;
    next?: unknown;
  },
) {
  await tx.$executeRaw`
    INSERT INTO "CalculationAuditEvent"
      ("caseId", "actorUserId", "actorEmail", "actionType", "objectType", "objectId", "message", "previous", "next", "createdAt")
    VALUES (
      ${entry.caseId ?? null},
      ${actor.userId},
      ${actor.email},
      ${entry.actionType},
      ${entry.objectType},
      ${entry.objectId},
      ${entry.message},
      ${entry.previous == null ? null : Prisma.sql`${prismaJson(entry.previous)}::jsonb`},
      ${entry.next == null ? null : Prisma.sql`${prismaJson(entry.next)}::jsonb`},
      ${nowDate()}
    )
  `;
}

async function latestInputPayload(tx: Queryable, caseId: number) {
  const rows = await tx.$queryRaw<InputRow[]>`
    SELECT "version", "payload"
    FROM "CalculationInput"
    WHERE "caseId" = ${caseId}
    ORDER BY "version" DESC
    LIMIT 1
  `;
  const row = rows[0];
  return row ? { version: asNumber(row.version), payload: jsonObject(row.payload) } : null;
}

async function loadCaseRow(tx: Queryable, principal: CalcPrincipal, caseId: number) {
  const rows = await tx.$queryRaw<CaseRow[]>`
    SELECT c.*, p."name" AS "projectName"
    FROM "CalculationCase" c
    JOIN "CalculationProject" p ON p."id" = c."projectId"
    WHERE c."id" = ${caseId} ${projectOwnerSql(principal)}
  `;
  return rows[0] ?? null;
}

async function listProjectsPrisma(principal: CalcPrincipal) {
  const rows = await prisma.$queryRaw<ProjectRow[]>`
    SELECT p.*, COUNT(c."id") AS "caseCount"
    FROM "CalculationProject" p
    LEFT JOIN "CalculationCase" c ON c."projectId" = p."id"
    WHERE 1 = 1 ${projectOwnerSql(principal)}
    GROUP BY p."id"
    ORDER BY p."updatedAt" DESC, p."id" DESC
  `;
  return rows.map(mapProject);
}

function listProjectsMemory(principal: CalcPrincipal) {
  return memoryStore.projects
    .filter((project) => isAdmin(principal) || project.ownerUserId === principal.userId)
    .sort((left, right) => `${right.updatedAt}`.localeCompare(`${left.updatedAt}`) || right.id - left.id)
    .map((project) =>
      mapProject({
        ...project,
        caseCount: memoryStore.cases.filter((item) => item.projectId === project.id).length,
      }),
    );
}

export async function listProjects(principal: CalcPrincipal) {
  return isMemoryStoreEnabled() ? listProjectsMemory(principal) : listProjectsPrisma(principal);
}

async function getProjectPrisma(principal: CalcPrincipal, projectId: number) {
  const rows = await prisma.$queryRaw<ProjectRow[]>`
    SELECT p.*, COUNT(c."id") AS "caseCount"
    FROM "CalculationProject" p
    LEFT JOIN "CalculationCase" c ON c."projectId" = p."id"
    WHERE p."id" = ${projectId} ${projectOwnerSql(principal)}
    GROUP BY p."id"
  `;
  return rows[0] ? mapProject(rows[0]) : null;
}

function getProjectMemory(principal: CalcPrincipal, projectId: number) {
  const row = memoryStore.projects.find((project) => project.id === projectId);
  if (!row || (!isAdmin(principal) && row.ownerUserId !== principal.userId)) {
    return null;
  }
  return mapProject({ ...row, caseCount: memoryStore.cases.filter((item) => item.projectId === projectId).length });
}

export async function getProject(principal: CalcPrincipal, projectId: number) {
  return isMemoryStoreEnabled() ? getProjectMemory(principal, projectId) : getProjectPrisma(principal, projectId);
}

async function createProjectPrisma(
  actor: CalcActor,
  input: { name: string; reference?: string | null; description?: string | null },
) {
  const name = input.name.trim();
  if (!name) {
    throw new Error("Project name is required.");
  }
  const stamp = nowDate();
  const id = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: number }[]>`
      INSERT INTO "CalculationProject"
        ("name", "reference", "description", "ownerUserId", "ownerEmail", "ownerName", "createdAt", "updatedAt")
      VALUES (
        ${name}, ${input.reference?.trim() || null}, ${input.description?.trim() || null},
        ${actor.userId}, ${actor.email}, ${actor.name}, ${stamp}, ${stamp}
      )
      RETURNING "id"
    `;
    const projectId = rows[0]?.id;
    if (!projectId) {
      throw new Error("Project was not saved.");
    }
    await writeAudit(tx, actor, {
      actionType: "project_created",
      objectType: "project",
      objectId: String(projectId),
      message: `Project '${name}' created.`,
      next: { name, reference: input.reference ?? null },
    });
    return projectId;
  });
  const project = await getProjectPrisma(actor, id);
  if (!project) {
    throw new Error("Project was not saved.");
  }
  return project;
}

function createProjectMemory(actor: CalcActor, input: { name: string; reference?: string | null; description?: string | null }) {
  const name = input.name.trim();
  if (!name) {
    throw new Error("Project name is required.");
  }
  const stamp = nowDate().toISOString();
  const project: ProjectRow = {
    id: memoryStore.projectId++,
    name,
    reference: input.reference?.trim() || null,
    description: input.description?.trim() || null,
    ownerUserId: actor.userId,
    ownerEmail: actor.email,
    ownerName: actor.name,
    createdAt: stamp,
    updatedAt: stamp,
  };
  memoryStore.projects.push(project);
  return mapProject(project);
}

export async function createProject(
  actor: CalcActor,
  input: { name: string; reference?: string | null; description?: string | null },
) {
  return isMemoryStoreEnabled() ? createProjectMemory(actor, input) : createProjectPrisma(actor, input);
}

async function ensureDefaultProjectPrisma(actor: CalcActor) {
  const rows = await prisma.$queryRaw<{ id: number }[]>`
    SELECT "id"
    FROM "CalculationProject"
    WHERE "ownerUserId" = ${actor.userId} AND "name" = 'Default project'
    ORDER BY "id" ASC
    LIMIT 1
  `;
  if (rows[0]) {
    const project = await getProjectPrisma(actor, rows[0].id);
    if (project) {
      return project;
    }
  }
  return createProjectPrisma(actor, {
    name: "Default project",
    reference: null,
    description: "Created automatically when a calculation is run without a chosen project.",
  });
}

function ensureDefaultProjectMemory(actor: CalcActor) {
  const existing = memoryStore.projects.find((project) => project.ownerUserId === actor.userId && project.name === "Default project");
  if (existing) {
    return mapProject(existing);
  }
  return createProjectMemory(actor, {
    name: "Default project",
    reference: null,
    description: "Created automatically when a calculation is run without a chosen project.",
  });
}

export async function ensureDefaultProject(actor: CalcActor) {
  return isMemoryStoreEnabled() ? ensureDefaultProjectMemory(actor) : ensureDefaultProjectPrisma(actor);
}

async function listCasesPrisma(principal: CalcPrincipal, projectId?: number) {
  const projectFilter = projectId ? Prisma.sql`AND c."projectId" = ${projectId}` : Prisma.empty;
  const rows = await prisma.$queryRaw<CaseRow[]>`
    SELECT c.*, p."name" AS "projectName", COUNT(r."id") AS "runCount"
    FROM "CalculationCase" c
    JOIN "CalculationProject" p ON p."id" = c."projectId"
    LEFT JOIN "CalculationRun" r ON r."caseId" = c."id"
    WHERE 1 = 1 ${projectFilter} ${projectOwnerSql(principal)}
    GROUP BY c."id", p."name"
    ORDER BY c."updatedAt" DESC, c."id" DESC
  `;
  return rows.map(mapCaseList);
}

function listCasesMemory(principal: CalcPrincipal, projectId?: number) {
  return memoryStore.cases
    .filter((item) => (!projectId || item.projectId === projectId) && canReadProject(principal, item.projectId))
    .sort((left, right) => `${right.updatedAt}`.localeCompare(`${left.updatedAt}`) || right.id - left.id)
    .map((item) =>
      mapCaseList({
        ...item,
        projectName: memoryStore.projects.find((project) => project.id === item.projectId)?.name ?? "",
        runCount: memoryStore.runs.filter((run) => run.caseId === item.id).length,
      }),
    );
}

export async function listCases(principal: CalcPrincipal, projectId?: number) {
  return isMemoryStoreEnabled() ? listCasesMemory(principal, projectId) : listCasesPrisma(principal, projectId);
}

function caseDetailFromRows(row: CaseRow, data: {
  inputs: InputRow[];
  runs: RunRow[];
  exports: ExportRow[];
  uploads: UploadRow[];
  workflowEvents: WorkflowRow[];
  audit: AuditRow[];
}): CaseDetail {
  return {
    ...mapCaseList({ ...row, runCount: data.runs.length }),
    notes: row.notes,
    assumptions: row.assumptions,
    clonedFromCaseId: row.clonedFromCaseId,
    createdByUserId: row.createdByUserId,
    createdByName: row.createdByName,
    inputs: data.inputs.map((item) => ({
      id: item.id,
      version: item.version,
      savedByEmail: item.savedByEmail,
      createdAt: toIso(item.createdAt),
      payload: jsonObject(item.payload),
    })),
    runs: data.runs.map((item) => ({
      id: item.id,
      publicId: item.publicId,
      status: item.status ?? "completed",
      moduleVersion: item.moduleVersion,
      executedAt: toIso(item.executedAt),
      triggeredByName: item.triggeredByName,
      triggeredByEmail: item.triggeredByEmail,
      inputVersion: item.inputVersion,
      href: `/calculations/${row.moduleSlug}/results/${item.publicId}`,
    })),
    exports: data.exports.map((item) => ({
      id: item.id,
      runId: item.runId,
      exportType: item.exportType,
      fileName: item.fileName,
      note: item.note,
      createdAt: toIso(item.createdAt),
    })),
    uploads: data.uploads.map((item) => ({
      id: item.id,
      originalName: item.originalName,
      contentType: item.contentType,
      createdAt: toIso(item.createdAt),
    })),
    workflowEvents: data.workflowEvents.map((item) => ({
      id: item.id,
      fromStatus: item.fromStatus,
      toStatus: item.toStatus,
      note: item.note,
      actorEmail: item.actorEmail,
      createdAt: toIso(item.createdAt),
    })),
    audit: data.audit.map((item) => ({
      id: item.id,
      actionType: item.actionType,
      message: item.message,
      actorEmail: item.actorEmail,
      createdAt: toIso(item.createdAt),
    })),
  };
}

async function getCaseDetailPrisma(principal: CalcPrincipal, caseId: number) {
  const row = await loadCaseRow(prisma, principal, caseId);
  if (!row) {
    return null;
  }
  const [inputs, runs, exports, uploads, workflowEvents, audit] = await Promise.all([
    prisma.$queryRaw<InputRow[]>`SELECT "id", "caseId", "version", "savedByEmail", "payload", "createdAt" FROM "CalculationInput" WHERE "caseId" = ${caseId} ORDER BY "version" DESC`,
    prisma.$queryRaw<RunRow[]>`SELECT "id", "publicId", "caseId", "status", "moduleVersion", "executedAt", "triggeredByName", "triggeredByEmail", "inputVersion" FROM "CalculationRun" WHERE "caseId" = ${caseId} ORDER BY "id" DESC`,
    prisma.$queryRaw<ExportRow[]>`SELECT "id", "caseId", "runId", "exportType", "fileName", "note", "createdAt" FROM "CalculationExport" WHERE "caseId" = ${caseId} ORDER BY "id" DESC`,
    prisma.$queryRaw<UploadRow[]>`SELECT "id", "caseId", "originalName", "contentType", "createdAt" FROM "CalculationUpload" WHERE "caseId" = ${caseId} ORDER BY "id" DESC`,
    prisma.$queryRaw<WorkflowRow[]>`SELECT "id", "caseId", "fromStatus", "toStatus", "note", "actorEmail", "createdAt" FROM "CalculationWorkflowEvent" WHERE "caseId" = ${caseId} ORDER BY "id" DESC`,
    prisma.$queryRaw<AuditRow[]>`SELECT "id", "caseId", "actionType", "objectType", "objectId", "message", "actorEmail", "createdAt" FROM "CalculationAuditEvent" WHERE "objectType" = 'case' AND "objectId" = ${String(caseId)} ORDER BY "id" DESC LIMIT 40`,
  ]);
  return caseDetailFromRows(row, { inputs, runs, exports, uploads, workflowEvents, audit });
}

function getCaseDetailMemory(principal: CalcPrincipal, caseId: number) {
  const row = memoryStore.cases.find((item) => item.id === caseId);
  if (!row || !canReadProject(principal, row.projectId)) {
    return null;
  }
  return caseDetailFromRows(
    { ...row, projectName: memoryStore.projects.find((project) => project.id === row.projectId)?.name ?? "" },
    {
      inputs: memoryStore.inputs.filter((item) => item.caseId === caseId).sort((left, right) => right.version - left.version),
      runs: memoryStore.runs.filter((item) => item.caseId === caseId).sort((left, right) => right.id - left.id),
      exports: memoryStore.exports.filter((item) => item.caseId === caseId).sort((left, right) => right.id - left.id),
      uploads: memoryStore.uploads.filter((item) => item.caseId === caseId).sort((left, right) => right.id - left.id),
      workflowEvents: memoryStore.workflowEvents.filter((item) => item.caseId === caseId).sort((left, right) => right.id - left.id),
      audit: memoryStore.audit.filter((item) => item.objectType === "case" && item.objectId === String(caseId)).sort((left, right) => right.id - left.id),
    },
  );
}

export async function getCaseDetail(principal: CalcPrincipal, caseId: number) {
  return isMemoryStoreEnabled() ? getCaseDetailMemory(principal, caseId) : getCaseDetailPrisma(principal, caseId);
}

async function saveCalculationCaseRunPrisma(input: SaveRunInput) {
  const actor = input.principal;
  const stamp = nowDate();
  const title = input.title?.trim() || input.moduleName || input.moduleSlug;
  return prisma.$transaction(async (tx) => {
    let caseId = input.caseId ?? null;
    const caseRow = caseId ? await loadCaseRow(tx, actor, caseId) : null;
    let project = input.projectId ? await getProjectPrisma(actor, input.projectId) : null;
    let createdCase = false;

    if (caseId) {
      if (!caseRow) {
        throw new CalculationNotFoundError("Case was not found.");
      }
      if (caseRow.moduleSlug !== input.moduleSlug) {
        throw new Error("This case belongs to a different calculation module.");
      }
      if (input.projectId && input.projectId !== caseRow.projectId) {
        throw new Error("Case does not belong to the supplied project.");
      }
      project = await getProjectPrisma(actor, caseRow.projectId);
      if (!project) {
        throw new CalculationNotFoundError("Project was not found.");
      }
      if (caseRow.workflowStatus === "Issued") {
        throw new Error("Issued cases must be cloned before another run.");
      }
      await tx.$executeRaw`UPDATE "CalculationCase" SET "title" = ${title}, "updatedAt" = ${stamp} WHERE "id" = ${caseId}`;
    } else {
      if (input.projectId && !project) {
        throw new CalculationNotFoundError("Project was not found.");
      }
      if (!project) {
        const existingDefault = await tx.$queryRaw<ProjectRow[]>`
          SELECT p.*, COUNT(c."id") AS "caseCount"
          FROM "CalculationProject" p
          LEFT JOIN "CalculationCase" c ON c."projectId" = p."id"
          WHERE p."ownerUserId" = ${actor.userId} AND p."name" = 'Default project'
          GROUP BY p."id"
          ORDER BY p."id" ASC
          LIMIT 1
        `;
        if (existingDefault[0]) {
          project = mapProject(existingDefault[0]);
        } else {
          const createdDefault = await tx.$queryRaw<ProjectRow[]>`
            INSERT INTO "CalculationProject"
              ("name", "reference", "description", "ownerUserId", "ownerEmail", "ownerName", "createdAt", "updatedAt")
            VALUES (
              'Default project',
              NULL,
              'Created automatically when a calculation is run without a chosen project.',
              ${actor.userId},
              ${actor.email},
              ${actor.name},
              ${stamp},
              ${stamp}
            )
            RETURNING *, 0 AS "caseCount"
          `;
          project = mapProject(createdDefault[0]);
          await writeAudit(tx, actor, {
            actionType: "project_created",
            objectType: "project",
            objectId: String(project.id),
            message: "Project 'Default project' created.",
            next: { name: project.name, reference: null },
          });
        }
      }
      const rows = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "CalculationCase"
          ("projectId", "moduleKey", "moduleSlug", "moduleName", "createdByUserId", "createdByEmail", "createdByName",
           "title", "workflowStatus", "latestInputVersion", "createdAt", "updatedAt")
        VALUES (${project.id}, ${input.moduleKey}, ${input.moduleSlug}, ${input.moduleName}, ${actor.userId}, ${actor.email}, ${actor.name}, ${title}, 'Draft', 0, ${stamp}, ${stamp})
        RETURNING "id"
      `;
      caseId = rows[0]?.id ?? null;
      if (!caseId) {
        throw new Error("Case was not saved.");
      }
      createdCase = true;
      await writeAudit(tx, actor, {
        caseId,
        actionType: "case_created",
        objectType: "case",
        objectId: String(caseId),
        message: `Case '${title}' created.`,
        next: { title, moduleKey: input.moduleKey, projectId: project.id },
      });
    }

    const currentInput = await latestInputPayload(tx, caseId);
    const samePayload = currentInput && JSON.stringify(currentInput.payload) === JSON.stringify(input.inputs);
    const inputVersion = samePayload && currentInput ? currentInput.version : (currentInput?.version ?? 0) + 1;
    if (!samePayload) {
      await tx.$executeRaw`
        INSERT INTO "CalculationInput" ("caseId", "savedByUserId", "savedByEmail", "version", "inputMethod", "payload", "createdAt")
        VALUES (${caseId}, ${actor.userId}, ${actor.email}, ${inputVersion}, 'manual', ${prismaJson(input.inputs)}::jsonb, ${stamp})
      `;
      await tx.$executeRaw`UPDATE "CalculationCase" SET "latestInputVersion" = ${inputVersion}, "updatedAt" = ${stamp} WHERE "id" = ${caseId}`;
      await writeAudit(tx, actor, {
        caseId,
        actionType: "case_saved",
        objectType: "case",
        objectId: String(caseId),
        message: `Input version ${inputVersion} saved for case '${title}'.`,
        next: { inputVersion },
      });
    }

    const logText = logTextFromOutput(input.output, input.logText ?? "");
    const runRows = await tx.$queryRaw<{ id: number }[]>`
      INSERT INTO "CalculationRun"
        ("publicId", "caseId", "moduleVersion", "triggeredByUserId", "triggeredByEmail", "triggeredByName",
         "status", "requestPayload", "outputPayload", "logText", "inputVersion", "executedAt")
      VALUES (${`pending-${Date.now()}`}, ${caseId}, ${input.moduleVersion}, ${actor.userId}, ${actor.email}, ${actor.name},
              ${input.status || "completed"}, ${prismaJson(input.inputs)}::jsonb, ${prismaJson(input.output)}::jsonb, ${logText}, ${inputVersion}, ${stamp})
      RETURNING "id"
    `;
    const runId = runRows[0]?.id;
    if (!runId) {
      throw new Error("Calculation run was not saved.");
    }
    const publicId = String(runId);
    await tx.$executeRaw`UPDATE "CalculationRun" SET "publicId" = ${publicId} WHERE "id" = ${runId}`;

    const chart = input.output.chart && typeof input.output.chart === "object" ? input.output.chart : { series: [] };
    const riskMatrix = input.output.risk_matrix && typeof input.output.risk_matrix === "object" ? input.output.risk_matrix : null;
    const resultRows = await tx.$queryRaw<{ id: number }[]>`
      INSERT INTO "CalculationResult" ("caseId", "runId", "summary", "chart", "riskMatrix", "createdAt")
      VALUES (${caseId}, ${runId}, ${prismaJson(input.output)}::jsonb, ${prismaJson(chart)}::jsonb, ${riskMatrix == null ? null : Prisma.sql`${prismaJson(riskMatrix)}::jsonb`}, ${stamp})
      RETURNING "id"
    `;
    const resultId = resultRows[0]?.id;
    if (!resultId) {
      throw new Error("Calculation result was not saved.");
    }

    const files = writeExportFiles(caseId, publicId, {
      caseId,
      runId,
      publicId,
      moduleKey: input.moduleKey,
      moduleSlug: input.moduleSlug,
      moduleVersion: input.moduleVersion,
      title,
      executedAt: stamp.toISOString(),
      inputs: input.inputs,
      result: input.output,
      note: EXPORT_NOTE,
    });
    for (const file of files) {
      await tx.$executeRaw`
        INSERT INTO "CalculationExport"
          ("caseId", "runId", "resultId", "exportedByUserId", "exportType", "fileName", "storageKey", "note", "createdAt")
        VALUES (${caseId}, ${runId}, ${resultId}, ${actor.userId}, ${file.exportType}, ${file.fileName}, ${file.storageKey}, ${EXPORT_NOTE}, ${stamp})
      `;
    }

    await writeAudit(tx, actor, {
      caseId,
      actionType: "calculation_run",
      objectType: "case",
      objectId: String(caseId),
      message: `Calculation executed for case '${title}'.`,
      next: { runId, publicId, resultId, moduleVersion: input.moduleVersion, inputVersion },
    });
    await tx.$executeRaw`UPDATE "CalculationCase" SET "updatedAt" = ${stamp} WHERE "id" = ${caseId}`;
    await tx.$executeRaw`UPDATE "CalculationProject" SET "updatedAt" = ${stamp} WHERE "id" = ${project.id}`;

    return {
      projectId: project.id,
      caseId,
      runId,
      publicId,
      inputVersion,
      createdCase,
      href: `/calculations/${input.moduleSlug}/results/${publicId}`,
    };
  });
}

function saveCalculationCaseRunMemory(input: SaveRunInput) {
  const actor = input.principal;
  const stamp = nowDate().toISOString();
  const title = input.title?.trim() || input.moduleName || input.moduleSlug;
  let caseId = input.caseId ?? null;
  let caseRow = caseId ? memoryStore.cases.find((item) => item.id === caseId && canReadProject(actor, item.projectId)) ?? null : null;
  let project = input.projectId ? getProjectMemory(actor, input.projectId) : null;
  let createdCase = false;

  if (caseId) {
    if (!caseRow) {
      throw new CalculationNotFoundError("Case was not found.");
    }
    if (caseRow.moduleSlug !== input.moduleSlug) {
      throw new Error("This case belongs to a different calculation module.");
    }
    if (input.projectId && input.projectId !== caseRow.projectId) {
      throw new Error("Case does not belong to the supplied project.");
    }
    project = getProjectMemory(actor, caseRow.projectId);
    if (!project) {
      throw new CalculationNotFoundError("Project was not found.");
    }
    if (caseRow.workflowStatus === "Issued") {
      throw new Error("Issued cases must be cloned before another run.");
    }
    caseRow.title = title;
    caseRow.updatedAt = stamp;
  } else {
    if (input.projectId && !project) {
      throw new CalculationNotFoundError("Project was not found.");
    }
    project = project ?? ensureDefaultProjectMemory(actor);
    caseId = memoryStore.caseId++;
    caseRow = {
      id: caseId,
      projectId: project.id,
      moduleKey: input.moduleKey,
      moduleSlug: input.moduleSlug,
      moduleName: input.moduleName,
      createdByUserId: actor.userId,
      createdByEmail: actor.email,
      createdByName: actor.name,
      clonedFromCaseId: null,
      title,
      workflowStatus: "Draft",
      notes: null,
      assumptions: null,
      latestInputVersion: 0,
      createdAt: stamp,
      updatedAt: stamp,
    };
    memoryStore.cases.push(caseRow);
    createdCase = true;
  }

  const latest = memoryStore.inputs.filter((item) => item.caseId === caseId).sort((left, right) => right.version - left.version)[0];
  const samePayload = latest && JSON.stringify(latest.payload) === JSON.stringify(input.inputs);
  const inputVersion = samePayload ? latest.version : (latest?.version ?? 0) + 1;
  if (!samePayload) {
    memoryStore.inputs.push({
      id: memoryStore.inputId++,
      caseId,
      version: inputVersion,
      savedByEmail: actor.email,
      payload: input.inputs,
      createdAt: stamp,
    });
    caseRow.latestInputVersion = inputVersion;
  }

  const runId = memoryStore.runId++;
  const publicId = String(runId);
  memoryStore.runs.push({
    id: runId,
    publicId,
    caseId,
    status: input.status || "completed",
    moduleVersion: input.moduleVersion,
    executedAt: stamp,
    triggeredByName: actor.name,
    triggeredByEmail: actor.email,
    inputVersion,
    requestPayload: input.inputs,
    outputPayload: input.output,
    logText: logTextFromOutput(input.output, input.logText ?? ""),
  });
  const resultId = memoryStore.resultId++;
  const files = writeExportFiles(caseId, publicId, {
    caseId,
    runId,
    publicId,
    moduleKey: input.moduleKey,
    moduleSlug: input.moduleSlug,
    moduleVersion: input.moduleVersion,
    title,
    executedAt: stamp,
    inputs: input.inputs,
    result: input.output,
    note: EXPORT_NOTE,
  });
  for (const file of files) {
    memoryStore.exports.push({
      id: memoryStore.exportId++,
      caseId,
      runId,
      resultId,
      exportType: file.exportType,
      fileName: file.fileName,
      storageKey: file.storageKey,
      note: EXPORT_NOTE,
      createdAt: stamp,
    });
  }
  caseRow.updatedAt = stamp;
  const projectRow = memoryStore.projects.find((item) => item.id === project.id);
  if (projectRow) {
    projectRow.updatedAt = stamp;
  }
  return {
    projectId: project.id,
    caseId,
    runId,
    publicId,
    inputVersion,
    createdCase,
    href: `/calculations/${input.moduleSlug}/results/${publicId}`,
  };
}

export async function saveCalculationCaseRun(input: SaveRunInput) {
  return isMemoryStoreEnabled() ? saveCalculationCaseRunMemory(input) : saveCalculationCaseRunPrisma(input);
}

export async function updateCaseDetails(
  actor: CalcActor,
  caseId: number,
  input: { title?: string | null; notes?: string | null; assumptions?: string | null },
) {
  if (isMemoryStoreEnabled()) {
    const existing = memoryStore.cases.find((item) => item.id === caseId && canReadProject(actor, item.projectId));
    if (!existing) {
      throw new CalculationNotFoundError("Case was not found.");
    }
    if (existing.workflowStatus === "Issued") {
      throw new Error("Issued cases must be cloned before revision.");
    }
    const title = input.title == null ? existing.title : input.title.trim();
    if (!title) {
      throw new Error("Case title is required.");
    }
    existing.title = title;
    existing.notes = input.notes === undefined ? existing.notes : input.notes;
    existing.assumptions = input.assumptions === undefined ? existing.assumptions : input.assumptions;
    existing.updatedAt = nowDate().toISOString();
    return getCaseDetailMemory(actor, caseId);
  }

  const existing = await loadCaseRow(prisma, actor, caseId);
  if (!existing) {
    throw new CalculationNotFoundError("Case was not found.");
  }
  if (existing.workflowStatus === "Issued") {
    throw new Error("Issued cases must be cloned before revision.");
  }
  const title = input.title == null ? existing.title : input.title.trim();
  if (!title) {
    throw new Error("Case title is required.");
  }
  const notes = input.notes === undefined ? existing.notes : input.notes;
  const assumptions = input.assumptions === undefined ? existing.assumptions : input.assumptions;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE "CalculationCase" SET "title" = ${title}, "notes" = ${notes}, "assumptions" = ${assumptions}, "updatedAt" = ${nowDate()} WHERE "id" = ${caseId}`;
    await writeAudit(tx, actor, {
      caseId,
      actionType: "case_updated",
      objectType: "case",
      objectId: String(caseId),
      message: `Case '${title}' updated.`,
      previous: { title: existing.title, notes: existing.notes, assumptions: existing.assumptions },
      next: { title, notes, assumptions },
    });
  });
  return getCaseDetailPrisma(actor, caseId);
}

export async function changeCaseStatus(actor: CalcActor, caseId: number, toStatus: string, note?: string | null) {
  if (!WORKFLOW_STATUSES.includes(toStatus as WorkflowStatus)) {
    throw new Error("Invalid workflow status.");
  }
  if (isMemoryStoreEnabled()) {
    const existing = memoryStore.cases.find((item) => item.id === caseId && canReadProject(actor, item.projectId));
    if (!existing) {
      throw new CalculationNotFoundError("Case was not found.");
    }
    if (existing.workflowStatus === toStatus) {
      return getCaseDetailMemory(actor, caseId);
    }
    const stamp = nowDate().toISOString();
    memoryStore.workflowEvents.push({
      id: memoryStore.workflowId++,
      caseId,
      fromStatus: existing.workflowStatus,
      toStatus,
      note: note?.trim() || null,
      actorEmail: actor.email,
      createdAt: stamp,
    });
    existing.workflowStatus = toStatus;
    existing.updatedAt = stamp;
    return getCaseDetailMemory(actor, caseId);
  }

  const existing = await loadCaseRow(prisma, actor, caseId);
  if (!existing) {
    throw new CalculationNotFoundError("Case was not found.");
  }
  const fromStatus = existing.workflowStatus ?? "Draft";
  if (fromStatus === toStatus) {
    return getCaseDetailPrisma(actor, caseId);
  }
  const stamp = nowDate();
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE "CalculationCase" SET "workflowStatus" = ${toStatus}, "updatedAt" = ${stamp} WHERE "id" = ${caseId}`;
    await tx.$executeRaw`
      INSERT INTO "CalculationWorkflowEvent" ("caseId", "actorUserId", "actorEmail", "fromStatus", "toStatus", "note", "createdAt")
      VALUES (${caseId}, ${actor.userId}, ${actor.email}, ${fromStatus}, ${toStatus}, ${note?.trim() || null}, ${stamp})
    `;
    await writeAudit(tx, actor, {
      caseId,
      actionType: "workflow_transition",
      objectType: "case",
      objectId: String(caseId),
      message: `Workflow changed from ${fromStatus} to ${toStatus}.`,
      previous: { status: fromStatus },
      next: { status: toStatus, note: note ?? null },
    });
  });
  return getCaseDetailPrisma(actor, caseId);
}

export async function cloneCase(actor: CalcActor, caseId: number) {
  const source = await getCaseDetail(actor, caseId);
  if (!source) {
    throw new CalculationNotFoundError("Case was not found.");
  }
  if (isMemoryStoreEnabled()) {
    const stamp = nowDate().toISOString();
    const title = `${source.title} - Revision ${memoryStore.cases.filter((item) => item.projectId === source.projectId).length + 1}`;
    const newId = memoryStore.caseId++;
    memoryStore.cases.push({
      id: newId,
      projectId: source.projectId,
      moduleKey: source.moduleKey,
      moduleSlug: source.moduleSlug,
      moduleName: source.moduleName,
      createdByUserId: actor.userId,
      createdByEmail: actor.email,
      createdByName: actor.name,
      clonedFromCaseId: source.id,
      title,
      workflowStatus: "Draft",
      notes: source.notes,
      assumptions: source.assumptions,
      latestInputVersion: source.inputs[0] ? 1 : 0,
      createdAt: stamp,
      updatedAt: stamp,
    });
    if (source.inputs[0]) {
      memoryStore.inputs.push({
        id: memoryStore.inputId++,
        caseId: newId,
        version: 1,
        savedByEmail: actor.email,
        payload: source.inputs[0].payload,
        createdAt: stamp,
      });
    }
    return getCaseDetailMemory(actor, newId);
  }

  const stamp = nowDate();
  const newId = await prisma.$transaction(async (tx) => {
    const countRows = await tx.$queryRaw<{ count: number | bigint }[]>`SELECT COUNT(*) AS "count" FROM "CalculationCase" WHERE "projectId" = ${source.projectId}`;
    const title = `${source.title} - Revision ${asNumber(countRows[0]?.count) + 1}`;
    const rows = await tx.$queryRaw<{ id: number }[]>`
      INSERT INTO "CalculationCase"
        ("projectId", "moduleKey", "moduleSlug", "moduleName", "createdByUserId", "createdByEmail", "createdByName",
         "clonedFromCaseId", "title", "workflowStatus", "notes", "assumptions", "latestInputVersion", "createdAt", "updatedAt")
      VALUES (${source.projectId}, ${source.moduleKey}, ${source.moduleSlug}, ${source.moduleName}, ${actor.userId}, ${actor.email}, ${actor.name},
              ${source.id}, ${title}, 'Draft', ${source.notes}, ${source.assumptions}, 0, ${stamp}, ${stamp})
      RETURNING "id"
    `;
    const clonedId = rows[0]?.id;
    if (!clonedId) {
      throw new Error("Case was not cloned.");
    }
    if (source.inputs[0]) {
      await tx.$executeRaw`
        INSERT INTO "CalculationInput" ("caseId", "savedByUserId", "savedByEmail", "version", "inputMethod", "payload", "createdAt")
        VALUES (${clonedId}, ${actor.userId}, ${actor.email}, 1, 'manual', ${prismaJson(source.inputs[0].payload)}::jsonb, ${stamp})
      `;
      await tx.$executeRaw`UPDATE "CalculationCase" SET "latestInputVersion" = 1 WHERE "id" = ${clonedId}`;
    }
    await writeAudit(tx, actor, {
      caseId: clonedId,
      actionType: "case_cloned",
      objectType: "case",
      objectId: String(clonedId),
      message: `Case cloned from ${source.id}.`,
      previous: { sourceCaseId: source.id },
      next: { newCaseId: clonedId },
    });
    await tx.$executeRaw`UPDATE "CalculationProject" SET "updatedAt" = ${stamp} WHERE "id" = ${source.projectId}`;
    return clonedId;
  });
  return getCaseDetailPrisma(actor, newId);
}

export async function addCaseUpload(
  actor: CalcActor,
  caseId: number,
  file: { originalName: string; contentType?: string | null; bytes: Buffer },
) {
  const existing = await getCaseDetail(actor, caseId);
  if (!existing) {
    throw new CalculationNotFoundError("Case was not found.");
  }
  const originalName = path.basename(file.originalName || "upload.bin").replace(/[^\w.\- ()]+/g, "_") || "upload.bin";
  const storedName = `${Date.now()}-${originalName}`;
  const dir = path.join(calculationUploadsDir(), String(caseId));
  fs.mkdirSync(dir, { recursive: true });
  const storageKey = path.join(dir, storedName);
  fs.writeFileSync(storageKey, file.bytes);
  const stamp = nowDate();

  if (isMemoryStoreEnabled()) {
    const uploadId = memoryStore.uploadId++;
    memoryStore.uploads.push({
      id: uploadId,
      caseId,
      originalName,
      storedName,
      contentType: file.contentType || null,
      storageKey,
      createdAt: stamp.toISOString(),
    });
    return { uploadId };
  }

  const rows = await prisma.$transaction(async (tx) => {
    const inserted = await tx.$queryRaw<{ id: number }[]>`
      INSERT INTO "CalculationUpload"
        ("caseId", "uploadedByUserId", "uploadedByEmail", "originalName", "storedName", "contentType", "storageKey", "createdAt")
      VALUES (${caseId}, ${actor.userId}, ${actor.email}, ${originalName}, ${storedName}, ${file.contentType || null}, ${storageKey}, ${stamp})
      RETURNING "id"
    `;
    await writeAudit(tx, actor, {
      caseId,
      actionType: "file_uploaded",
      objectType: "case",
      objectId: String(caseId),
      message: `Uploaded ${originalName} to case ${caseId}.`,
      next: { uploadId: inserted[0]?.id, originalName },
    });
    return inserted;
  });
  return { uploadId: rows[0]?.id ?? 0 };
}

export async function getExportFile(principal: CalcPrincipal, exportId: number) {
  const row = isMemoryStoreEnabled()
    ? memoryStore.exports.find((item) => item.id === exportId && canReadProject(principal, memoryStore.cases.find((calcCase) => calcCase.id === item.caseId)?.projectId ?? 0))
    : (
        await prisma.$queryRaw<ExportRow[]>`
          SELECT e."id", e."caseId", e."runId", e."exportType", e."fileName", e."storageKey", e."note", e."createdAt"
          FROM "CalculationExport" e
          JOIN "CalculationCase" c ON c."id" = e."caseId"
          JOIN "CalculationProject" p ON p."id" = c."projectId"
          WHERE e."id" = ${exportId} ${projectOwnerSql(principal)}
        `
      )[0];
  if (!row?.storageKey) {
    return null;
  }
  const storagePath = path.resolve(row.storageKey);
  const root = path.resolve(calculationExportsDir());
  const relative = path.relative(root, storagePath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }
  return {
    id: row.id,
    caseId: row.caseId,
    exportType: row.exportType,
    fileName: row.fileName,
    storagePath,
  };
}

export async function getUploadFile(principal: CalcPrincipal, uploadId: number) {
  const row = isMemoryStoreEnabled()
    ? memoryStore.uploads.find((item) => item.id === uploadId && canReadProject(principal, memoryStore.cases.find((calcCase) => calcCase.id === item.caseId)?.projectId ?? 0))
    : (
        await prisma.$queryRaw<UploadRow[]>`
          SELECT u."id", u."caseId", u."originalName", u."contentType", u."storageKey", u."createdAt"
          FROM "CalculationUpload" u
          JOIN "CalculationCase" c ON c."id" = u."caseId"
          JOIN "CalculationProject" p ON p."id" = c."projectId"
          WHERE u."id" = ${uploadId} ${projectOwnerSql(principal)}
        `
      )[0];
  if (!row?.storageKey) {
    return null;
  }
  const storagePath = path.resolve(row.storageKey);
  const root = path.resolve(calculationUploadsDir());
  const relative = path.relative(root, storagePath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }
  return {
    id: row.id,
    caseId: row.caseId,
    originalName: row.originalName,
    contentType: row.contentType,
    storagePath,
  };
}

export async function getSavedRun(principal: CalcPrincipal, publicId: string) {
  if (!publicId || publicId.length > 40) {
    return null;
  }
  const row: SavedRunRow | undefined = isMemoryStoreEnabled()
    ? (memoryStore.runs.find((run) => run.publicId === publicId && canReadProject(principal, memoryStore.cases.find((item) => item.id === run.caseId)?.projectId ?? 0)) as
        | SavedRunRow
        | undefined)
    : (
        await prisma.$queryRaw<SavedRunRow[]>`
          SELECT r."id", r."publicId", r."caseId", r."status", r."moduleVersion", r."executedAt", r."triggeredByName", r."triggeredByEmail",
                 r."inputVersion", r."requestPayload", r."outputPayload", r."logText",
                 c."title", c."workflowStatus", c."notes", c."assumptions", c."moduleKey", c."moduleSlug", c."moduleName",
                 c."projectId", c."createdAt", p."name" AS "projectName"
          FROM "CalculationRun" r
          JOIN "CalculationCase" c ON c."id" = r."caseId"
          JOIN "CalculationProject" p ON p."id" = c."projectId"
          WHERE r."publicId" = ${publicId} ${projectOwnerSql(principal)}
        `
      )[0];
  if (!row) {
    return null;
  }
  const calcCase = memoryStore.cases.find((item) => item.id === row.caseId);
  const project = calcCase ? memoryStore.projects.find((item) => item.id === calcCase.projectId) : null;
  return {
    publicId: row.publicId,
    runId: row.id,
    caseId: row.caseId,
    projectId: row.projectId ?? calcCase?.projectId ?? 0,
    projectName: row.projectName ?? project?.name ?? "",
    title: row.title ?? calcCase?.title ?? "",
    workflowStatus: row.workflowStatus ?? calcCase?.workflowStatus ?? "Draft",
    notes: row.notes ?? calcCase?.notes ?? null,
    assumptions: row.assumptions ?? calcCase?.assumptions ?? null,
    moduleKey: row.moduleKey ?? calcCase?.moduleKey ?? "",
    moduleSlug: row.moduleSlug ?? calcCase?.moduleSlug ?? "",
    moduleName: row.moduleName ?? calcCase?.moduleName ?? "",
    moduleVersion: row.moduleVersion,
    status: row.status ?? "completed",
    inputs: jsonObject(row.requestPayload),
    output: jsonObject(row.outputPayload),
    logText: row.logText ?? "",
    inputVersion: row.inputVersion,
    executedAt: toIso(row.executedAt),
    createdAt: toIso(row.createdAt ?? calcCase?.createdAt),
  };
}

export async function listModuleHistory(principal: CalcPrincipal, moduleSlug: string): Promise<ModuleHistoryCase[]> {
  const slug = moduleSlug.trim();
  if (!slug) {
    return [];
  }
  if (isMemoryStoreEnabled()) {
    const caseRows = memoryStore.cases
      .filter((item) => item.moduleSlug === slug && canReadProject(principal, item.projectId))
      .sort((left, right) => `${right.updatedAt}`.localeCompare(`${left.updatedAt}`) || right.id - left.id)
      .slice(0, 40);
    return caseRows.map((row) => ({
      id: row.id,
      title: row.title,
      projectId: row.projectId,
      projectName: memoryStore.projects.find((project) => project.id === row.projectId)?.name ?? "",
      moduleSlug: row.moduleSlug,
      workflowStatus: row.workflowStatus,
      updatedAt: toIso(row.updatedAt),
      runCount: memoryStore.runs.filter((run) => run.caseId === row.id).length,
      runs: memoryStore.runs
        .filter((run) => run.caseId === row.id)
        .sort((left, right) => right.id - left.id)
        .map((run) => ({
          id: run.id,
          publicId: run.publicId,
          executedAt: toIso(run.executedAt),
          status: run.status,
          href: `/calculations/${slug}/results/${run.publicId}`,
        })),
    }));
  }

  const caseRows = await prisma.$queryRaw<CaseRow[]>`
    SELECT c."id", c."title", c."projectId", c."moduleSlug", c."workflowStatus", c."updatedAt",
           p."name" AS "projectName", COUNT(r."id") AS "runCount"
    FROM "CalculationCase" c
    JOIN "CalculationProject" p ON p."id" = c."projectId"
    LEFT JOIN "CalculationRun" r ON r."caseId" = c."id"
    WHERE c."moduleSlug" = ${slug} ${projectOwnerSql(principal)}
    GROUP BY c."id", p."name"
    ORDER BY c."updatedAt" DESC, c."id" DESC
    LIMIT 40
  `;
  const runRows = await prisma.$queryRaw<RunRow[]>`
    SELECT r."id", r."publicId", r."caseId", r."status", r."executedAt"
    FROM "CalculationRun" r
    JOIN "CalculationCase" c ON c."id" = r."caseId"
    JOIN "CalculationProject" p ON p."id" = c."projectId"
    WHERE c."moduleSlug" = ${slug} ${projectOwnerSql(principal)}
    ORDER BY r."id" DESC
  `;
  const runsByCase = new Map<number, ModuleHistoryRun[]>();
  for (const row of runRows) {
    const list = runsByCase.get(row.caseId) ?? [];
    list.push({
      id: row.id,
      publicId: row.publicId,
      executedAt: toIso(row.executedAt),
      status: row.status ?? "completed",
      href: `/calculations/${slug}/results/${row.publicId}`,
    });
    runsByCase.set(row.caseId, list);
  }
  return caseRows.map((row) => ({
    id: row.id,
    title: row.title,
    projectId: row.projectId,
    projectName: row.projectName ?? "",
    moduleSlug: row.moduleSlug ?? slug,
    workflowStatus: row.workflowStatus ?? "Draft",
    updatedAt: toIso(row.updatedAt),
    runCount: asNumber(row.runCount),
    runs: runsByCase.get(row.id) ?? [],
  }));
}

export function resetCalculationDbForTests() {
  memoryStore = createMemoryStore();
}
