-- Raw FDS text jobs may have several &MESH blocks with different implied
-- cell sizes, so there's no single "requested" scalar the way the
-- structured PRESCRIBED_SURFACE_FIRE scenario has one.
ALTER TABLE "FdsJob" ALTER COLUMN "requestedCellSizeM" DROP NOT NULL;
