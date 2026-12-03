import type { DomainBounds, MeshEstimate } from "./contracts";

export type FdsPolicy = {
  maxCells: number;
  maxSimulationTimeS: number;
  maxDevices: number;
  maxSlices: number;
  maxObstructions: number;
  maxOpenings: number;
  maxWallClockS: number;
  minCellSizeM: number;
  maxCellSizeM: number;
  maxHrrpuaKwM2: number;
  maxJobOutputBytes: number;
  minDeviceOutputIntervalS: number;
  minHrrOutputIntervalS: number;
  maxQueuedJobsPerUser: number;
  maxRunningJobsPerUser: number;
  maxWorkerAttempts: number;
  allowedFuels: string[];
  allowedDeviceQuantities: string[];
  allowedSliceQuantities: string[];
  /** Scoped to the RAW_FDS_TEXT scenario mode (calculations/fds/eie_fds/raw_validation.py). */
  rawFds: {
    allowedNamelistGroups: string[];
    allowedQuantities: string[];
    maxMeshBlocks: number;
  };
};

export function calculateMesh(domain: DomainBounds, cellSizeM: number): MeshEstimate {
  if (!Number.isFinite(cellSizeM) || cellSizeM <= 0) throw new Error("Invalid cell size");
  const lx = domain.xMax - domain.xMin;
  const ly = domain.yMax - domain.yMin;
  const lz = domain.zMax - domain.zMin;
  if (![lx, ly, lz].every((v) => Number.isFinite(v) && v > 0)) throw new Error("Invalid domain bounds");
  const i = Math.max(1, Math.ceil(lx / cellSizeM));
  const j = Math.max(1, Math.ceil(ly / cellSizeM));
  const k = Math.max(1, Math.ceil(lz / cellSizeM));
  return {
    i,
    j,
    k,
    totalCells: i * j * k,
    dxM: lx / i,
    dyM: ly / j,
    dzM: lz / k,
  };
}
