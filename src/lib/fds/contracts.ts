export type ProvenanceStatus =
  | "USER_SUPPLIED"
  | "PROJECT_SOURCE"
  | "CONTROLLED_DATABASE"
  | "CALCULATED"
  | "FDS_DEFAULT"
  | "AI_SUGGESTED_UNCONFIRMED"
  | "ASSUMED_USER_APPROVED";

export type DomainBounds = {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  zMin: number;
  zMax: number;
};

export type Bounds6 = [number, number, number, number, number, number];

export type FdsProvenanceRecord = {
  path: string;
  status: ProvenanceStatus;
  requiredForRun: boolean;
  sourceId?: string;
  note?: string;
};

export type PrescribedSurfaceFireScenario = {
  schemaVersion: "1.0";
  title: string;
  scenarioType: "PRESCRIBED_SURFACE_FIRE";
  domain: DomainBounds;
  mesh: { requestedCellSizeM: number };
  simulation: { tEndS: number; dtHrrS: number; dtDevcS: number };
  reaction: {
    fuel: string;
    sootYield?: number;
    coYield?: number;
    radiativeFraction?: number;
  };
  fire: {
    id: string;
    surfaceBounds: Bounds6;
    hrrpuaKwM2: number;
    ramp: Array<{ timeS: number; fraction: number }>;
  };
  obstructions: Array<{
    id: string;
    bounds: Bounds6;
    surfaceId?: string;
  }>;
  openings: Array<
    | { id: string; type: "FULL_FACE"; face: "XMIN" | "XMAX" | "YMIN" | "YMAX" | "ZMIN" | "ZMAX" }
    | { id: string; type: "RECTANGULAR"; bounds: Bounds6 }
  >;
  devices: Array<{
    id: string;
    quantity: "TEMPERATURE" | "VELOCITY" | "VISIBILITY" | "GAUGE HEAT FLUX";
    xyz: [number, number, number];
    ior?: -3 | -2 | -1 | 1 | 2 | 3;
    specId?: string;
  }>;
  slices: Array<{
    id: string;
    quantity: "TEMPERATURE" | "VELOCITY" | "VISIBILITY" | "HRRPUV";
    planeAxis: "X" | "Y" | "Z";
    planeValue: number;
    vector?: boolean;
    specId?: string;
  }>;
  assumptions: string[];
  provenance: FdsProvenanceRecord[];
};

/**
 * AI-authored raw FDS namelist text, added so the module isn't limited to
 * one fixed prescribed-fire scenario shape. Unlike the structured scenario
 * above, nothing here is passed through to the .fds file verbatim: the
 * server parses `rawFdsText`, validates every namelist group/key/value
 * against an explicit allowlist, and re-serializes the validated structure
 * itself (see calculations/fds/eie_fds/raw_validation.py). `provenance`
 * carries a single coarse-grained record at path "/rawFdsText" rather than
 * per-field entries, since there's no fixed field list to track --
 * validate/queue still requires it to be ASSUMED_USER_APPROVED, not
 * AI_SUGGESTED_UNCONFIRMED, before a human has reviewed the draft.
 */
export type RawFdsTextScenario = {
  schemaVersion: "1.0";
  title: string;
  scenarioType: "RAW_FDS_TEXT";
  rawFdsText: string;
  assumptions: string[];
  provenance: FdsProvenanceRecord[];
};

export type FdsScenario = PrescribedSurfaceFireScenario | RawFdsTextScenario;

export type MeshEstimate = {
  i: number;
  j: number;
  k: number;
  totalCells: number;
  dxM: number;
  dyM: number;
  dzM: number;
};

// Job as returned to the browser: BigInt/Date fields are stringified, and
// internal-only fields (workerId, lease timestamps, raw scenario) are omitted.
// See src/lib/fds/publicJob.ts.
export type FdsJobPublic = {
  id: string;
  caseId: number;
  title: string;
  status: string;
  createdAt: string;
  approvedAt: string | null;
  queuedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  progressSimulationS: number | null;
  progressFraction: number | null;
  simulationTimeS: number;
  totalCells: string;
  mesh: { i: number; j: number; k: number; dxM: number; dyM: number; dzM: number };
  fdsVersion: string | null;
  fdsExecutableSha256: string | null;
  fdsInputSha256: string | null;
  resultSummary?: unknown;
  artifactManifest?: unknown;
  errorCode: string | null;
  errorMessage: string | null;
};
