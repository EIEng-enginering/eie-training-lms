import { z } from "zod";

// Field-for-field mirror of calculations/fds/eie_fds/models.py + validation.py's
// structural checks. Parity between this file and the Python parser is
// exercised by src/lib/fds/__tests__/scenarioSchema.parity.test.ts, which reads
// the same calculations/fds/examples fixture both sides use.
const finite = z.number().finite();
const safeId = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9 _.-]+$/);
const bounds6 = z.tuple([finite, finite, finite, finite, finite, finite]);
const xyz3 = z.tuple([finite, finite, finite]);

const provenanceSchema = z
  .array(
    z
      .object({
        path: z.string().min(1).max(200),
        status: z.enum([
          "USER_SUPPLIED",
          "PROJECT_SOURCE",
          "CONTROLLED_DATABASE",
          "CALCULATED",
          "FDS_DEFAULT",
          "AI_SUGGESTED_UNCONFIRMED",
          "ASSUMED_USER_APPROVED",
        ]),
        requiredForRun: z.boolean(),
        sourceId: z.string().max(200).optional(),
        note: z.string().max(1000).optional(),
      })
      .strict(),
  )
  .max(300);

const PrescribedSurfaceFireScenarioSchema = z
  .object({
    schemaVersion: z.literal("1.0"),
    title: z.string().min(1).max(200),
    scenarioType: z.literal("PRESCRIBED_SURFACE_FIRE"),
    domain: z
      .object({
        xMin: finite,
        xMax: finite,
        yMin: finite,
        yMax: finite,
        zMin: finite,
        zMax: finite,
      })
      .strict(),
    mesh: z.object({ requestedCellSizeM: finite.positive() }).strict(),
    simulation: z
      .object({
        tEndS: finite.positive(),
        dtHrrS: finite.positive(),
        dtDevcS: finite.positive(),
      })
      .strict(),
    reaction: z
      .object({
        fuel: z.string().min(1).max(80),
        sootYield: finite.min(0).max(1).optional(),
        coYield: finite.min(0).max(1).optional(),
        radiativeFraction: finite.min(0).max(1).optional(),
      })
      .strict(),
    fire: z
      .object({
        id: safeId,
        surfaceBounds: bounds6,
        hrrpuaKwM2: finite.positive(),
        ramp: z.array(z.object({ timeS: finite.nonnegative(), fraction: finite.min(0).max(1) }).strict()).max(100),
      })
      .strict(),
    obstructions: z
      .array(z.object({ id: safeId, bounds: bounds6, surfaceId: safeId.optional() }).strict())
      .max(500),
    openings: z
      .array(
        z.discriminatedUnion("type", [
          z
            .object({
              id: safeId,
              type: z.literal("FULL_FACE"),
              face: z.enum(["XMIN", "XMAX", "YMIN", "YMAX", "ZMIN", "ZMAX"]),
            })
            .strict(),
          z.object({ id: safeId, type: z.literal("RECTANGULAR"), bounds: bounds6 }).strict(),
        ]),
      )
      .max(100),
    devices: z
      .array(
        z
          .object({
            id: safeId,
            quantity: z.enum(["TEMPERATURE", "VELOCITY", "VISIBILITY", "GAUGE HEAT FLUX"]),
            xyz: xyz3,
            ior: z.union([z.literal(-3), z.literal(-2), z.literal(-1), z.literal(1), z.literal(2), z.literal(3)]).optional(),
            specId: safeId.optional(),
          })
          .strict(),
      )
      .max(200),
    slices: z
      .array(
        z
          .object({
            id: safeId,
            quantity: z.enum(["TEMPERATURE", "VELOCITY", "VISIBILITY", "HRRPUV"]),
            planeAxis: z.enum(["X", "Y", "Z"]),
            planeValue: finite,
            vector: z.boolean().optional(),
            specId: safeId.optional(),
          })
          .strict(),
      )
      .max(100),
    assumptions: z.array(z.string().max(1000)).max(100),
    provenance: provenanceSchema,
  })
  .strict();

/**
 * AI-authored raw FDS namelist text. See raw_validation.py for what actually
 * gates this before it reaches the solver -- this schema only checks shape
 * and a generous size cap; real enforcement (allowed namelist groups,
 * policy limits, ID safety) happens server-side against the parsed text.
 */
const RawFdsTextScenarioSchema = z
  .object({
    schemaVersion: z.literal("1.0"),
    title: z.string().min(1).max(200),
    scenarioType: z.literal("RAW_FDS_TEXT"),
    rawFdsText: z.string().min(1).max(200_000),
    assumptions: z.array(z.string().max(1000)).max(100),
    provenance: provenanceSchema,
  })
  .strict();

export const FdsScenarioSchema = z.discriminatedUnion("scenarioType", [
  PrescribedSurfaceFireScenarioSchema,
  RawFdsTextScenarioSchema,
]);

export type FdsScenarioInput = z.infer<typeof FdsScenarioSchema>;
