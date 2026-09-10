import fs from "node:fs";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/prisma";

type SqliteStatement = {
  all(...params: unknown[]): Record<string, unknown>[];
};

type SqliteDatabase = {
  prepare(sql: string): SqliteStatement;
  close?(): void;
};

type SqliteBuiltin = {
  DatabaseSync?: new (filename: string, options?: { readOnly?: boolean }) => SqliteDatabase;
};

const TABLES = [
  "projects",
  "calculation_cases",
  "calculation_inputs",
  "calculation_runs",
  "calculation_results",
  "workflow_events",
  "uploaded_files",
  "report_exports",
  "audit_logs",
] as const;

function usage(): never {
  throw new Error("Usage: tsx scripts/import-calculation-sqlite-to-prisma.ts <old-calculations.db> [report-path]");
}

function openReadOnlySqlite(filePath: string) {
  const getBuiltinModule = (process as { getBuiltinModule?: (id: string) => SqliteBuiltin }).getBuiltinModule;
  const builtin = getBuiltinModule?.("node:sqlite");
  if (!builtin?.DatabaseSync) {
    throw new Error("This import requires a Node runtime with the node:sqlite DatabaseSync API.");
  }
  return new builtin.DatabaseSync(filePath, { readOnly: true });
}

function text(value: unknown) {
  return value == null ? null : String(value);
}

function requiredText(value: unknown, fallback = "") {
  return text(value) ?? fallback;
}

function number(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function date(value: unknown) {
  const parsed = new Date(requiredText(value, new Date().toISOString()));
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function jsonText(value: unknown) {
  if (typeof value !== "string" || !value.trim()) {
    return "{}";
  }
  JSON.parse(value);
  return value;
}

function rows(db: SqliteDatabase, table: (typeof TABLES)[number]) {
  return db.prepare(`SELECT * FROM ${table} ORDER BY id ASC`).all();
}

async function resetSequence(table: string) {
  await prisma.$executeRawUnsafe(
    `SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), COALESCE((SELECT MAX("id") FROM "${table}"), 1), (SELECT COUNT(*) FROM "${table}") > 0)`,
  );
}

async function main() {
  const sourcePath = process.argv[2];
  if (!sourcePath) {
    usage();
  }
  const resolvedSource = path.resolve(sourcePath);
  if (!fs.existsSync(resolvedSource)) {
    throw new Error(`SQLite source DB was not found: ${resolvedSource}`);
  }
  const reportPath = path.resolve(
    process.argv[3] ||
      path.join("review-exports", `calculation-sqlite-import-report-${new Date().toISOString().replace(/[:.]/g, "-")}.json`),
  );
  const db = openReadOnlySqlite(resolvedSource);
  const report: Record<string, unknown> = { sourcePath: resolvedSource, importedAt: new Date().toISOString(), counts: {} };

  try {
    const data = Object.fromEntries(TABLES.map((table) => [table, rows(db, table)])) as Record<(typeof TABLES)[number], Record<string, unknown>[]>;
    const missingUsers = new Set<string>();
    for (const project of data.projects) {
      missingUsers.add(requiredText(project.owner_user_id));
    }
    for (const calcCase of data.calculation_cases) {
      missingUsers.add(requiredText(calcCase.created_by_user_id));
    }
    for (const userId of Array.from(missingUsers).filter(Boolean)) {
      const existing = await prisma.$queryRaw<{ id: string }[]>`SELECT "id" FROM "User" WHERE "id" = ${userId} LIMIT 1`;
      if (!existing[0]) {
        throw new Error(`Cannot import calculation data: referenced LMS user is missing (${userId}).`);
      }
    }

    await prisma.$transaction(async (tx) => {
      for (const project of data.projects) {
        await tx.$executeRaw`
          INSERT INTO "CalculationProject" ("id", "name", "reference", "description", "ownerUserId", "ownerEmail", "ownerName", "createdAt", "updatedAt")
          VALUES (${number(project.id)}, ${requiredText(project.name)}, ${text(project.reference)}, ${text(project.description)},
                  ${requiredText(project.owner_user_id)}, ${text(project.owner_email)}, ${text(project.owner_name)}, ${date(project.created_at)}, ${date(project.updated_at)})
          ON CONFLICT ("id") DO NOTHING
        `;
      }
      for (const calcCase of data.calculation_cases) {
        await tx.$executeRaw`
          INSERT INTO "CalculationCase"
            ("id", "projectId", "moduleKey", "moduleSlug", "moduleName", "createdByUserId", "createdByEmail", "createdByName",
             "clonedFromCaseId", "title", "workflowStatus", "notes", "assumptions", "latestInputVersion", "createdAt", "updatedAt")
          VALUES (${number(calcCase.id)}, ${number(calcCase.project_id)}, ${requiredText(calcCase.module_key)}, ${requiredText(calcCase.module_slug)},
                  ${requiredText(calcCase.module_name)}, ${requiredText(calcCase.created_by_user_id)}, ${text(calcCase.created_by_email)},
                  ${text(calcCase.created_by_name)}, ${calcCase.cloned_from_case_id == null ? null : number(calcCase.cloned_from_case_id)},
                  ${requiredText(calcCase.title)}, ${requiredText(calcCase.workflow_status, "Draft")}, ${text(calcCase.notes)}, ${text(calcCase.assumptions)},
                  ${number(calcCase.latest_input_version)}, ${date(calcCase.created_at)}, ${date(calcCase.updated_at)})
          ON CONFLICT ("id") DO NOTHING
        `;
      }
      for (const input of data.calculation_inputs) {
        await tx.$executeRaw`
          INSERT INTO "CalculationInput" ("id", "caseId", "savedByUserId", "savedByEmail", "version", "inputMethod", "payload", "createdAt")
          VALUES (${number(input.id)}, ${number(input.case_id)}, ${requiredText(input.saved_by_user_id)}, ${text(input.saved_by_email)},
                  ${number(input.version)}, ${requiredText(input.input_method, "manual")}, ${jsonText(input.payload_json)}::jsonb, ${date(input.created_at)})
          ON CONFLICT ("id") DO NOTHING
        `;
      }
      for (const run of data.calculation_runs) {
        await tx.$executeRaw`
          INSERT INTO "CalculationRun"
            ("id", "publicId", "caseId", "moduleVersion", "triggeredByUserId", "triggeredByEmail", "triggeredByName",
             "status", "requestPayload", "outputPayload", "logText", "inputVersion", "executedAt")
          VALUES (${number(run.id)}, ${requiredText(run.public_id)}, ${number(run.case_id)}, ${requiredText(run.module_version)},
                  ${requiredText(run.triggered_by_user_id)}, ${text(run.triggered_by_email)}, ${text(run.triggered_by_name)},
                  ${requiredText(run.status, "completed")}, ${jsonText(run.request_payload_json)}::jsonb,
                  ${jsonText(run.output_payload_json)}::jsonb, ${requiredText(run.log_text)}, ${run.input_version == null ? null : number(run.input_version)},
                  ${date(run.executed_at)})
          ON CONFLICT ("id") DO NOTHING
        `;
      }
      for (const result of data.calculation_results) {
        await tx.$executeRaw`
          INSERT INTO "CalculationResult" ("id", "caseId", "runId", "summary", "chart", "riskMatrix", "createdAt")
          VALUES (${number(result.id)}, ${number(result.case_id)}, ${number(result.calculation_run_id)},
                  ${jsonText(result.result_summary_json)}::jsonb,
                  ${result.chart_payload_json == null ? null : Prisma.sql`${jsonText(result.chart_payload_json)}::jsonb`},
                  ${result.risk_matrix_payload_json == null ? null : Prisma.sql`${jsonText(result.risk_matrix_payload_json)}::jsonb`},
                  ${date(result.created_at)})
          ON CONFLICT ("id") DO NOTHING
        `;
      }
      for (const event of data.workflow_events) {
        await tx.$executeRaw`
          INSERT INTO "CalculationWorkflowEvent" ("id", "caseId", "actorUserId", "actorEmail", "fromStatus", "toStatus", "note", "createdAt")
          VALUES (${number(event.id)}, ${number(event.case_id)}, ${requiredText(event.actor_user_id)}, ${text(event.actor_email)},
                  ${requiredText(event.from_status)}, ${requiredText(event.to_status)}, ${text(event.note)}, ${date(event.created_at)})
          ON CONFLICT ("id") DO NOTHING
        `;
      }
      for (const upload of data.uploaded_files) {
        await tx.$executeRaw`
          INSERT INTO "CalculationUpload" ("id", "caseId", "uploadedByUserId", "uploadedByEmail", "originalName", "storedName", "contentType", "storageKey", "createdAt")
          VALUES (${number(upload.id)}, ${number(upload.case_id)}, ${requiredText(upload.uploaded_by_user_id)}, ${text(upload.uploaded_by_email)},
                  ${requiredText(upload.original_name)}, ${requiredText(upload.stored_name)}, ${text(upload.content_type)}, ${requiredText(upload.storage_path)}, ${date(upload.created_at)})
          ON CONFLICT ("id") DO NOTHING
        `;
      }
      for (const exportRow of data.report_exports) {
        await tx.$executeRaw`
          INSERT INTO "CalculationExport" ("id", "caseId", "runId", "resultId", "exportedByUserId", "exportType", "fileName", "storageKey", "note", "createdAt")
          VALUES (${number(exportRow.id)}, ${number(exportRow.case_id)}, ${exportRow.calculation_run_id == null ? null : number(exportRow.calculation_run_id)},
                  ${exportRow.calculation_result_id == null ? null : number(exportRow.calculation_result_id)}, ${requiredText(exportRow.exported_by_user_id)},
                  ${requiredText(exportRow.export_type)}, ${requiredText(exportRow.file_name)}, ${requiredText(exportRow.storage_path)}, ${text(exportRow.note)},
                  ${date(exportRow.created_at)})
          ON CONFLICT ("id") DO NOTHING
        `;
      }
      for (const audit of data.audit_logs) {
        await tx.$executeRaw`
          INSERT INTO "CalculationAuditEvent" ("id", "caseId", "actorUserId", "actorEmail", "actionType", "objectType", "objectId", "message", "previous", "next", "createdAt")
          VALUES (${number(audit.id)}, NULL, ${text(audit.user_id)}, ${text(audit.user_email)}, ${requiredText(audit.action_type)},
                  ${requiredText(audit.object_type)}, ${text(audit.object_id)}, ${text(audit.message)},
                  ${audit.previous_value_json == null ? null : Prisma.sql`${jsonText(audit.previous_value_json)}::jsonb`},
                  ${audit.new_value_json == null ? null : Prisma.sql`${jsonText(audit.new_value_json)}::jsonb`},
                  ${date(audit.created_at)})
          ON CONFLICT ("id") DO NOTHING
        `;
      }
    });

    for (const table of [
      "CalculationProject",
      "CalculationCase",
      "CalculationInput",
      "CalculationRun",
      "CalculationResult",
      "CalculationWorkflowEvent",
      "CalculationUpload",
      "CalculationExport",
      "CalculationAuditEvent",
    ]) {
      await resetSequence(table);
    }

    for (const table of TABLES) {
      (report.counts as Record<string, number>)[table] = data[table].length;
    }
    const runIds = await prisma.$queryRaw<{ publicId: string }[]>`SELECT "publicId" FROM "CalculationRun" ORDER BY "id" ASC`;
    report.publicIds = runIds.map((row) => row.publicId);
    report.status = "imported";
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf8");
    console.log(`Calculation SQLite import complete. Report: ${reportPath}`);
  } finally {
    db.close?.();
    await prisma.$disconnect();
  }
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await prisma.$disconnect();
  process.exitCode = 1;
});
