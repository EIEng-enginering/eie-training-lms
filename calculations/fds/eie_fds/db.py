from __future__ import annotations

from dataclasses import dataclass
import json
from typing import Any
from urllib.parse import parse_qs, urlencode, urlsplit, urlunsplit
from uuid import uuid4

import psycopg
from psycopg.rows import dict_row


def _psycopg_url(database_url: str) -> str:
    """Prisma's DATABASE_URL commonly carries a `schema=` query parameter
    (e.g. `?schema=public`) that psycopg's URI parser rejects outright
    (`invalid URI query parameter: "schema"`). Translate it to the
    equivalent `options=-csearch_path=<schema>` psycopg understands, and
    drop any other Prisma-only parameters psycopg would also reject.
    """
    parts = urlsplit(database_url)
    query = parse_qs(parts.query, keep_blank_values=True)
    schema = query.pop("schema", None)
    passthrough = {k: v[0] for k, v in query.items()}
    if schema:
        existing_options = passthrough.get("options", "")
        passthrough["options"] = f"{existing_options} -csearch_path={schema[0]}".strip()
    new_query = urlencode(passthrough)
    return urlunsplit((parts.scheme, parts.netloc, parts.path, new_query, parts.fragment))


@dataclass(frozen=True)
class ClaimedJob:
    id: str
    scenario_json: dict[str, Any]
    scenario_canonical_json: str
    scenario_hash: str
    approved_scenario_hash: str
    simulation_time_s: float
    attempt_count: int


class FdsJobDb:
    """PostgreSQL adapter for the FdsJob/FdsJobEvent tables defined in
    prisma/schema.prisma. Column names here must be kept in sync with that
    schema -- there is a TypeScript/Python parity test in
    calculations/fds/tests/test_db_parity.py that checks the two agree on the
    set of FdsJob columns this module writes.

    This is the one place in the repository where Python talks to PostgreSQL
    directly (every other calculation module is DB-agnostic; only Next.js/
    Prisma touches the database). That is a deliberate, documented deviation
    -- see docs/ARCHITECTURE.md -- made so the worker can claim/heartbeat/
    lease jobs without round-tripping through the web tier. It does mean
    DATABASE_URL must be provisioned to the worker process/environment.
    """

    def __init__(self, database_url: str, worker_id: str, lease_seconds: float):
        self.database_url = _psycopg_url(database_url)
        self.worker_id = worker_id
        self.lease_seconds = lease_seconds

    def claim_next(self) -> ClaimedJob | None:
        with psycopg.connect(self.database_url, row_factory=dict_row) as conn:
            with conn.transaction():
                row = conn.execute(
                    '''
                    WITH candidate AS (
                        SELECT "id" FROM "FdsJob"
                        WHERE (
                                "status" = 'QUEUED'
                                AND "approvedScenarioHash" IS NOT NULL
                                AND "cancellationRequestedAt" IS NULL
                              )
                           OR (
                                "status" IN ('VALIDATING', 'RUNNING', 'POSTPROCESSING')
                                AND "leaseExpiresAt" IS NOT NULL
                                AND "leaseExpiresAt" < NOW()
                              )
                        ORDER BY "queuedAt" ASC NULLS LAST, "createdAt" ASC
                        FOR UPDATE SKIP LOCKED
                        LIMIT 1
                    )
                    UPDATE "FdsJob" j
                    SET "status" = 'VALIDATING',
                        "workerId" = %(worker_id)s,
                        "attemptCount" = j."attemptCount" + 1,
                        "leaseAcquiredAt" = NOW(),
                        "leaseExpiresAt" = NOW() + make_interval(secs => %(lease_seconds)s),
                        "lastHeartbeatAt" = NOW(),
                        "startedAt" = COALESCE(j."startedAt", NOW()),
                        "errorCode" = NULL,
                        "errorMessage" = NULL
                    FROM candidate
                    WHERE j."id" = candidate."id"
                    RETURNING j."id", j."scenarioJson", j."scenarioCanonicalJson",
                              j."scenarioHash", j."approvedScenarioHash", j."simulationTimeS",
                              j."attemptCount"
                    ''',
                    {"worker_id": self.worker_id, "lease_seconds": self.lease_seconds},
                ).fetchone()
                if row is None:
                    return None

                self._insert_event(conn, row["id"], "CLAIMED", f"Claimed by {self.worker_id} (attempt {row['attemptCount']})")
                return ClaimedJob(
                    id=row["id"],
                    scenario_json=_ensure_dict(row["scenarioJson"]),
                    scenario_canonical_json=row["scenarioCanonicalJson"],
                    scenario_hash=row["scenarioHash"],
                    approved_scenario_hash=row["approvedScenarioHash"],
                    simulation_time_s=float(row["simulationTimeS"]),
                    attempt_count=int(row["attemptCount"]),
                )

    def set_running(
        self, job_id: str, *, generator_version: str, fds_version: str, fds_executable_sha256: str, input_sha256: str
    ) -> None:
        with psycopg.connect(self.database_url) as conn:
            conn.execute(
                '''
                UPDATE "FdsJob"
                SET "status"='RUNNING', "generatorVersion"=%s, "fdsVersion"=%s,
                    "fdsExecutableSha256"=%s, "fdsInputSha256"=%s, "lastHeartbeatAt"=NOW(),
                    "leaseExpiresAt"=NOW() + make_interval(secs => %s)
                WHERE "id"=%s AND "workerId"=%s
                ''',
                (generator_version, fds_version, fds_executable_sha256, input_sha256, self.lease_seconds, job_id, self.worker_id),
            )
            self._insert_event(conn, job_id, "EXECUTION_STARTED", "FDS execution started")
            conn.commit()

    def heartbeat(self, job_id: str) -> None:
        with psycopg.connect(self.database_url) as conn:
            conn.execute(
                '''
                UPDATE "FdsJob"
                SET "lastHeartbeatAt"=NOW(), "leaseExpiresAt"=NOW() + make_interval(secs => %s)
                WHERE "id"=%s AND "workerId"=%s
                ''',
                (self.lease_seconds, job_id, self.worker_id),
            )
            conn.commit()

    def set_progress(self, job_id: str, simulation_time_s: float, fraction: float) -> None:
        with psycopg.connect(self.database_url) as conn:
            conn.execute(
                '''
                UPDATE "FdsJob"
                SET "progressSimulationS"=%s, "progressFraction"=%s, "lastHeartbeatAt"=NOW()
                WHERE "id"=%s AND "workerId"=%s
                ''',
                (simulation_time_s, fraction, job_id, self.worker_id),
            )
            conn.commit()

    def cancellation_requested(self, job_id: str) -> bool:
        with psycopg.connect(self.database_url, row_factory=dict_row) as conn:
            row = conn.execute(
                'SELECT "cancellationRequestedAt" FROM "FdsJob" WHERE "id"=%s',
                (job_id,),
            ).fetchone()
            return bool(row and row["cancellationRequestedAt"] is not None)

    def set_postprocessing(self, job_id: str, exit_code: int, elapsed: float) -> None:
        with psycopg.connect(self.database_url) as conn:
            conn.execute(
                '''
                UPDATE "FdsJob"
                SET "status"='POSTPROCESSING', "exitCode"=%s, "elapsedWallSeconds"=%s,
                    "lastHeartbeatAt"=NOW(), "leaseExpiresAt"=NOW() + make_interval(secs => %s)
                WHERE "id"=%s AND "workerId"=%s
                ''',
                (exit_code, elapsed, self.lease_seconds, job_id, self.worker_id),
            )
            self._insert_event(conn, job_id, "POSTPROCESSING_STARTED", "Post-processing started")
            conn.commit()

    def complete(self, job_id: str, *, result_summary: dict, artifact_manifest: dict, postprocessor_version: str) -> None:
        with psycopg.connect(self.database_url) as conn:
            conn.execute(
                '''
                UPDATE "FdsJob"
                SET "status"='COMPLETE', "progressFraction"=1.0,
                    "resultSummary"=%s::jsonb, "artifactManifest"=%s::jsonb,
                    "postprocessorVersion"=%s, "completedAt"=NOW(), "lastHeartbeatAt"=NOW(),
                    "workerId"=NULL, "leaseExpiresAt"=NULL
                WHERE "id"=%s AND "workerId"=%s
                ''',
                (json.dumps(result_summary), json.dumps(artifact_manifest), postprocessor_version, job_id, self.worker_id),
            )
            self._insert_event(conn, job_id, "COMPLETED", "FDS job completed")
            conn.commit()

    def fail(
        self,
        job_id: str,
        *,
        status: str,
        error_code: str,
        message: str,
        exit_code: int | None = None,
        elapsed: float | None = None,
        artifact_manifest: dict | None = None,
    ) -> None:
        allowed = {"FAILED_VALIDATION", "FAILED_EXECUTION", "FAILED_POSTPROCESSING", "CANCELLED", "TIMED_OUT"}
        if status not in allowed:
            raise ValueError(f"Unsupported failure status: {status}")
        event_map = {
            "FAILED_VALIDATION": "VALIDATION_FAILED",
            "FAILED_EXECUTION": "EXECUTION_FAILED",
            "FAILED_POSTPROCESSING": "POSTPROCESSING_FAILED",
            "CANCELLED": "CANCELLED",
            "TIMED_OUT": "TIMED_OUT",
        }
        with psycopg.connect(self.database_url) as conn:
            # artifact_manifest is populated whenever FDS actually started
            # (whatever partial output/.out/.smv/log files it wrote before
            # failing) so a failed job's artifacts and the AI-assisted
            # diagnose flow (POST /api/fds/jobs/[id]/diagnose) have something
            # to read; None for failures before execution (e.g. validation).
            conn.execute(
                '''
                UPDATE "FdsJob"
                SET "status"=%s, "errorCode"=%s, "errorMessage"=%s,
                    "exitCode"=%s, "elapsedWallSeconds"=%s, "completedAt"=NOW(), "lastHeartbeatAt"=NOW(),
                    "artifactManifest"=COALESCE(%s::jsonb, "artifactManifest"),
                    "workerId"=NULL, "leaseExpiresAt"=NULL
                WHERE "id"=%s AND "workerId"=%s
                ''',
                (
                    status, error_code, message[:4000], exit_code, elapsed,
                    json.dumps(artifact_manifest) if artifact_manifest is not None else None,
                    job_id, self.worker_id,
                ),
            )
            self._insert_event(conn, job_id, event_map[status], message[:1000])
            conn.commit()

    @staticmethod
    def _insert_event(conn: psycopg.Connection, job_id: str, event_type: str, message: str) -> None:
        conn.execute(
            '''
            INSERT INTO "FdsJobEvent" ("id", "jobId", "type", "message", "createdAt")
            VALUES (%s, %s, %s::"FdsJobEventType", %s, NOW())
            ''',
            (str(uuid4()), job_id, event_type, message),
        )


def _ensure_dict(value: Any) -> dict[str, Any]:
    if isinstance(value, dict):
        return value
    if isinstance(value, str):
        parsed = json.loads(value)
        if isinstance(parsed, dict):
            return parsed
    raise TypeError("scenarioJson is not a JSON object")
