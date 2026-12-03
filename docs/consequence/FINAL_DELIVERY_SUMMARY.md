# Integrated Consequence, QRA, Risk Mapping and ChatGPT Engineering Assistant Programme — Final Delivery Summary

**Status at delivery: Phases 0–9 complete and verified. Phase 10+ blocked on a genuine external dependency (see §9).**

This document is written to be self-contained: an AI assistant (or a new
engineer) with no prior context on this conversation should be able to
read this file alone and understand what was built, why, how it was
verified, and what is deliberately not done yet. For phase-by-phase
detail (what was built, the actual decision records, and the specific
live-verification evidence for each phase), see
[`INTEGRATED_QRA_PROGRAMME.md`](INTEGRATED_QRA_PROGRAMME.md) in this same
folder — this summary is the roll-up; that document is the full record.

---

## 1. What this programme is

This repository is a Next.js/TypeScript training-portal application with
a Python calculation-engine subsystem (`calculations/`) implementing
~14 independent engineering calculation modules (gas dispersion, jet
fire, pool fire, explosion screening, leak frequency, QRA, etc.), plus a
generic case/project/run persistence layer shared by every module.

Before this programme, the repository already had (from prior work, not
part of this delivery): the 14 calculation modules themselves, a
`consequence` orchestrator module that chains them into a DAG
(release → dispersion → jet fire / pool fire), a generic calculation
case-management UI (create a case, run it, save results, change
workflow status, export CSV/JSON), and a generic FDS (Fire Dynamics
Simulator / CFD) module with an already-working AI-assistant pattern
(`src/lib/fds/`) that this programme deliberately imitated rather than
re-inventing.

**This programme's job** was to take a supplied specification package
(`EIE_Integrated_Consequence_QRA_AI_Development_Spec_Rev_A_20260915.zip`,
20+ documents covering event-tree/frequency, receptors/vulnerability,
geospatial risk mapping, two ChatGPT assistants, reporting, security,
database/provenance, and a phased implementation plan) and implement it
against the real, running application — end to end, with real tests and
real live verification through the actual app, not just code review —
one phase at a time, each phase completed, tested, live-verified, and
documented before the next began.

## 2. The one architectural rule that governs everything here

> *"The integrated EIE Consequence Engine is an orchestration layer over
> independently usable engineering calculation engines. Standalone and
> orchestrated workflows must call the same authoritative physical-model
> implementation."*

Concretely: every calculation module's `execute()` is called through
`calculations/app/calculations/engine.py::run_engine()` — the **one**
authoritative execution path, used by the standalone CLI, the
consequence orchestrator, and QRA's own internal consequence evaluation
alike. Nothing in this programme ever built a second, parallel physics
implementation. Every new shared piece of logic (frequency ledgers,
vulnerability methods, receptors, risk-point attribution) was built once,
in a shared `calculations/app/calculations/consequence/` package, and
reused everywhere it applied — never duplicated per caller.

## 3. What was actually implemented — phase by phase

Each phase below was completed, tested (both automated tests and a real
run through the live application), documented with a decision record for
every non-trivial choice, and committed separately. Full detail —
exact code, exact decision reasoning, exact verification numbers — is in
[`INTEGRATED_QRA_PROGRAMME.md`](INTEGRATED_QRA_PROGRAMME.md).

| Phase | What it delivered | Key new files |
|---|---|---|
| **0 — Baseline audit** | Confirmed the repo matched the spec package's assumed baseline exactly (commit `1c2c28b`); 78 tests green, 14 modules registered. | — |
| **1 — Shared consequence-scenario service** | Extracted QRA's and Fire-and-Explosion-Study's duplicated dispersion/jet-fire/explosion/pool-fire evaluation logic into one shared, tested service. Fixed a real inconsistency along the way: a kernel failure in dispersion/jet-fire/explosion now degrades gracefully (like pool-fire already did) instead of crashing the whole run. | `consequence/scenario_service.py` |
| **2 — Canonical contracts, units, applicability** | A 34-variable canonical-units registry (pressure, temperature, flows, geometry, etc.) with real, tested unit-conversion functions pinned against six existing modules' own inline arithmetic; a formal `Applicability` (VALID/NOT_APPLICABLE/NOT_IMPLEMENTED/…) vocabulary; a `SpatialGeometry`/`CoordinateSpace` contract ahead of the future geospatial subsystem. | `consequence/canonical_variables.py`, `applicability.py`, `spatial.py` |
| **3 — Event-tree / frequency ledger** | A real, auditable `FrequencyLedger` contract (`base × factors = outcome frequency`, with source/provenance per factor) as a pure adapter over QRA's already-correct frequency arithmetic — confirmed by reading the code first that occupancy-exclusion and double-counting prevention were already correct, not newly invented. Plus a non-blocking branch-probability reconciliation check. | `consequence/frequency_ledger.py` |
| **4 — Receptor / vulnerability modernization** | A shared `Receptor` contract (12 classes) and a `VulnerabilityOutcome` contract. QRA's existing generic radius-based vulnerability was extracted verbatim and explicitly labelled `SCREENING_LEGACY` (not silently reinterpreted). Real, tested interfaces for thermal/blast/toxic vulnerability exist but honestly return `NOT_IMPLEMENTED` — no approved probit correlation has been supplied (a genuine external blocker, not a shortcut). | `consequence/receptors.py`, `vulnerability.py` |
| **5 — Geospatial risk-map subsystem, first slice** | Baseline regression tests for the pre-existing marching-squares contour algorithm (none existed before). Fixed a real, previously-invisible bug: the default contour-level set was missing `1e-7`, so the demo project's risk-contour map was silently producing **zero** segments. Built real risk-point attribution (`risk_point_breakdown`) — traces exactly which scenarios/hazards/equipment/weather contribute risk at a point, from stored data, not visual inference. | `consequence/risk_point_breakdown.py` |
| **6 — ChatGPT Input Assistant, first slice** | A real, working AI-assisted material-drafting feature for QRA, modelled on the app's existing FDS AI-assistant pattern: propose material properties from a plain-language description, always `AI_SUGGESTED_UNCONFIRMED`, always human-reviewed before it touches the project, allowlisted field copy (never a raw spread of the AI's response). | `src/lib/calculations/qraAiProvider.ts`, `qraAiPrompts.ts`, `qraMaterialProposal.ts` |
| **7 — ChatGPT Output Analyst, first slice** | A grounded, advisory-only interpretation of a completed QRA run, built from a bounded, data-minimized summary of the run's own stored results (never the raw per-cell grid or per-point population data). Directly reuses Phase 5's risk-point breakdown so the AI's explanation of the peak-risk point is grounded in real stored attribution. | `src/lib/calculations/qraRunSummary.ts` |
| **8 — Batch QRA / performance** | Profiled the real demo project first rather than guessing: found QRA's `execute()` took 8.67s, dominated by 703,248 redundant calls to a sigma-calculation function inside the gas-dispersion module. Fixed it (proven bit-for-bit identical output three independent ways); `execute()` dropped to 4.60s (~47% faster). Also added a reusable deterministic-fingerprint utility. | `canonical.ts`, fix in `gas_dispersion_screening.py` |
| **9 — Reporting / review workflow, first slice** | Found and closed a real, pre-existing gap: QRA's own output has always declared that `checked_by`/`approved_by` are required before final issue, but nothing ever checked that. Built a real integrated-report assembler with a working Draft/Final gate, and a model/version register. | `src/lib/calculations/qraReport.ts` |

## 4. Complete file manifest

Every file this programme created or changed, relative to the baseline
commit `1c2c28b` (the commit immediately before Phase 1 began). Nothing
outside this list was touched by this programme.

### Python — new shared consequence-engine modules (`calculations/app/calculations/consequence/`)
- `applicability.py` — Phase 2
- `canonical_variables.py` — Phase 2
- `frequency_ledger.py` — Phase 3
- `receptors.py` — Phase 4
- `risk_point_breakdown.py` — Phase 5
- `scenario_service.py` — Phase 1
- `spatial.py` — Phase 2
- `vulnerability.py` — Phase 4

### Python — modified existing modules
- `calculations/app/calculations/qra_module.py` — Phases 1, 3, 4, 5 (wired onto the new shared services; zero physics change, proven live each time)
- `calculations/app/calculations/fire_explosion_study_module.py` — Phase 1 (wired onto the new shared service)
- `calculations/app/calculations/gas_dispersion_screening.py` — Phase 8 (performance fix, proven bit-for-bit identical output)

### Python — new tests (`calculations/tests/`)
- `test_applicability.py`, `test_canonical_variables.py`, `test_consequence_outcome_failure_handling.py`, `test_frequency_ledger.py`, `test_gas_dispersion_grid_performance.py`, `test_qra_risk_contours.py`, `test_receptors.py`, `test_risk_point_breakdown.py`, `test_scenario_service.py`, `test_spatial.py`, `test_vulnerability.py` (11 files)

### TypeScript — new API routes (`src/app/api/calculations/qra/`)
- `ai/material-draft/route.ts` — Phase 6
- `ai/run-interpretation/route.ts` — Phase 7
- `report/[runId]/route.ts` — Phase 9

### TypeScript — new shared libraries (`src/lib/calculations/`)
- `canonical.ts` (+ `canonical.test.ts`) — Phase 8
- `qraAiPrompts.ts` — Phases 6, 7
- `qraAiProvider.ts` (+ `qraAiProvider.test.ts`) — Phases 6, 7
- `qraMaterialProposal.ts` (+ `qraMaterialProposal.test.ts`) — Phase 6
- `qraReport.ts` (+ `qraReport.test.ts`) — Phase 9
- `qraRunSummary.ts` (+ `qraRunSummary.test.ts`) — Phase 7

### TypeScript — modified UI components (`src/components/calculations/`)
- `QRAManualForm.tsx` — Phase 6 (AI material assistant panel)
- `QRAResultWorkspace.tsx` — Phases 7, 9 (AI interpretation panel; integrated report panel)
- `portal-api.ts` — Phases 7, 9 (client API methods)

### Documentation
- `docs/consequence/INTEGRATED_QRA_PROGRAMME.md` — the full, phase-by-phase living record (what was built, every decision record, every verification result)
- `docs/consequence/FINAL_DELIVERY_SUMMARY.md` — this document

**Total: 40 files touched (34 new, 6 modified). Zero database schema
migrations. Zero files deleted.**

## 5. Commits

All ten commits are on branch `feature/fds-ai-cfd-rev-b`, each scoped to
exactly one phase (or, for Phase 3, one phase plus its own follow-up
self-audit commit):

```
fe243a7  qra-programme: Phase 1 -- shared consequence-scenario outcome service
7803dd8  qra-programme: Phase 2 -- canonical contracts, units and applicability
86150b0  qra: add event-tree/frequency ledger contract (Integrated QRA programme Phase 3)
3eaaaaa  docs: self-audit Phase 3 against spec task list before starting Phase 4
09b63bf  qra: add common receptor/vulnerability contracts (Integrated QRA programme Phase 4)
c3d56e5  qra: add risk-point attribution and contour baseline (Integrated QRA programme Phase 5)
8b93683  qra: add ChatGPT Input Assistant, first slice: material drafting (Integrated QRA programme Phase 6)
b695a13  qra: add ChatGPT Output Analyst, first slice: run interpretation (Integrated QRA programme Phase 7)
0622c0c  perf: fix redundant sigma recomputation in gas-dispersion grid + add fingerprint utility (Integrated QRA programme Phase 8)
4890947  qra: add integrated report with real Checked/Approved/Issued gating (Integrated QRA programme Phase 9)
```

None of these have been pushed to a remote or merged to `main` — they
are local commits on the feature branch, ready for review.

## 6. Architecture

```
                    ┌─────────────────────────────┐
                    │   QRAManualForm.tsx (input)  │──► AI material assistant panel (Phase 6)
                    └───────────────┬──────────────┘
                                    │ values (JSON)
                                    ▼
                    POST /api/calculations/run
                                    │
                                    ▼
            runCalculationPython(["run","qra"], inputs)
                     (spawns calculations/run_module.py)
                                    │
                                    ▼
                  engine.py::run_engine("qra", ...)   ◄── the ONE authoritative
                                    │                      execution path
                                    ▼
                     qra_module.py::execute()
                       │        │         │
                       ▼        ▼         ▼
              leak-freq     scenario     risk grid /
              (parts count) evaluation   contours /
                             (via         risk-point
                       consequence/       breakdown
                       scenario_service,       (Phase 5)
                       vulnerability,
                       frequency_ledger,
                       receptors -- all
                       Phases 1-4)
                                    │
                                    ▼
                saveCalculationCaseRun() → CalculationRun row
                                    │
                                    ▼
                    QRAResultWorkspace.tsx (results)
                       │              │              │
                       ▼              ▼              ▼
              AI-assisted        Integrated       Export Data
              interpretation     QRA report       (CSV/JSON +
              (Phase 7)          (Phase 9)         report JSON)
```

The `consequence/` package (Phases 1–5) is the shared layer: it has no
knowledge of QRA specifically and could be — and in some cases already
is — used by the standalone consequence orchestrator too. The `qraAi*`/
`qraReport`/`qraRunSummary` TypeScript modules (Phases 6, 7, 9) are
QRA-specific, modelled on the FDS module's already-proven equivalents so
the two AI-assistant features in this app follow one consistent pattern.

## 7. Tests and how to run them

**Python** (from `calculations/`):
```bash
"C:\Code\Website(cal)\.test-venv\Scripts\python.exe" -m unittest discover -s tests
"C:\Code\Website(cal)\.test-venv\Scripts\python.exe" preflight.py
```
187 tests pass (was 78 at Phase 0 baseline; +109 from this programme).
`preflight.py` confirms all 14 registered modules still execute cleanly.

**TypeScript** (from the repo root):
```bash
npx tsc --noEmit
npx eslint .
npx vitest run
```
201 tests pass across 37 files (0 at Phase 0 baseline for this
programme's own new files — the 201 includes this programme's ~85 new
tests plus the pre-existing suite for FDS and other modules).

Every phase's changes were also verified **live**, through the real
running application (a production build, `next build --webpack` +
`next start`), not just against unit tests — see
`INTEGRATED_QRA_PROGRAMME.md`'s Verification section for each phase for
the exact numbers reproduced.

## 8. What is genuinely new capability, end to end

- **AI Input Assistant** (Phase 6): an engineer can describe a hazardous
  material in plain English on the QRA case-editing page and get back a
  reviewed, structured proposal (name, phase, hazard class, molecular
  weight, density, heating value, flammable/toxic endpoints) that only
  ever enters the project when explicitly accepted.
- **AI Output Analyst** (Phase 7): an engineer can ask for a plain-English
  interpretation of a completed QRA run's results, grounded entirely in
  that run's own stored numbers — never a recalculation, never a
  fabricated figure.
- **Integrated QRA report** (Phase 9): a structured, downloadable report
  document assembling project basis, methodology, sources, frequency/
  event-tree/weather/population basis, consequence/vulnerability basis,
  risk results, PLL, F-N curve, sensitivity results, assumptions,
  warnings, limitations, and a model/version register — with a real
  Draft/Final gate tied to the case's actual review-approval state.
- **Real performance improvement** (Phase 8): every QRA run involving gas
  dispersion is now materially faster, with zero change to any numeric
  result.
- **A closed, previously-open safety gap** (Phase 9): "final" QRA reports
  can no longer be silently generated for a case that hasn't actually
  been checked and approved by name.

## 9. Known limitations and what remains `NOT_IMPLEMENTED`, and why

These are not oversights — each is a deliberate, documented decision
with a stated reason and a revisit condition (full detail in
`INTEGRATED_QRA_PROGRAMME.md`'s per-phase decision records):

| Limitation | Why | Revisit condition |
|---|---|---|
| Thermal/blast/toxic hazard-specific vulnerability methods are `NOT_IMPLEMENTED` | No approved probit/fatality correlation (e.g. TNO Green Book) has been supplied to this programme; inventing one would fabricate an engineering basis. | Supply an approved correlation/reference. |
| No document/PDF/Excel/P&ID extraction for the AI Input Assistant | Needs a real file-ingestion pipeline that does not exist for QRA today; a genuinely separate, larger subsystem. | Build as its own phase once material-drafting's pattern is proven in production. |
| No multi-source conflict register / completeness dashboard | Meaningful only once there are multiple competing input sources; only one drafting source (plain language) exists today. | Build once document extraction (above) exists. |
| No interactive map-click risk interrogation | No map-rendering UI exists in this codebase; `risk_point_breakdown` (the underlying capability) is real and already reused by the Output Analyst for one point per run. | Build once a map UI exists. |
| No rendered map figures / PDF / DOCX / XLSX report output | Document-rendering subsystem, separate from report **content** assembly (which is done). | Build as its own phase. |
| No per-run sub-module version capture (model/version register uses the static catalogue version for sub-modules, not what that specific run actually used) | Would require threading version info through shared physics-adjacent return contracts (`screening_kernels.py`) used by every caller — a real change, not undertaken without stronger justification than a labelling improvement. | Revisit if this labelling gap becomes a real audit issue. |
| No result-caching short-circuit (only the fingerprint primitive was built) | The shared run-persistence path (`case-db.ts::saveCalculationCaseRun`) is transactional and used by every calculation module in the portal, not QRA alone; wiring a cache-hit path into it carries cross-cutting risk disproportionate to a QRA-scoped phase. | Build as its own carefully-scoped, carefully-tested phase once there is real demand. |
| No batch execution service, no parallel execution, no resume/partial state | Substantial, independent product surface (new UI, persistence, orchestration); parallel execution specifically needs investigation into whether concurrent Python subprocess runs share any mutable state before it can be assumed safe. | Build once there is a concrete batch/sensitivity workflow need. |
| Phase 10+ (new physical models: pool evaporation/rainout, flashing/two-phase detail, flash fire, general VCE) not started | The programme's own phased plan states these require "separate engineering specifications and validation packages" — none were supplied. This is a genuine external blocker, not a scope choice. | Supply the engineering specification and validation package for the specific model needed. |

## 10. Recommended next steps

1. **If you want the AI capabilities extended**: the Input Assistant's
   material-drafting pattern (schema, prompt, allowlist, review UI) is
   directly reusable for systems, inventories, population, or event-tree
   branches — each would be its own small, well-scoped phase following
   the same pattern as Phase 6.
2. **If you want the geospatial/reporting work to go further**: a map UI
   is the single trigger that unblocks the most deferred work at once
   (interactive point interrogation, rendered contour figures, PDF
   report export) — worth prioritizing if visual risk maps matter to
   your users.
3. **If you want new physics**: supply the engineering specification and
   validation package for the specific model (thermal/blast/toxic probit
   correlations would also unblock Phase 4's deferred vulnerability
   methods, independent of Phase 10+).
4. **Before any of this reaches production**: review the branch
   (`feature/fds-ai-cfd-rev-b`, 10 commits, not yet pushed or merged),
   run both test suites and `preflight.py` yourself, and read
   `INTEGRATED_QRA_PROGRAMME.md`'s decision records for anything you want
   to challenge or revise before merging.

## 11. Where to look for more detail

- **`docs/consequence/INTEGRATED_QRA_PROGRAMME.md`** — the full record:
  every phase's exact "what was built," every decision record (current
  behaviour / options considered / recommendation / reason / migration
  impact / test plan / rollback strategy), and every live-verification
  result with real numbers.
- **`docs/consequence/ARCHITECTURE.md`, `EXISTING_MODULE_AUDIT.md`,
  `KNOWN_LIMITATIONS_AND_TODOS.md`** — pre-existing documentation from
  before this programme, covering the original consequence-engine work
  this programme built on top of.
- **The spec package** this programme implemented against
  (`EIE_Integrated_Consequence_QRA_AI_Development_Spec_Rev_A_20260915.zip`,
  supplied by the user) — 20+ documents including
  `PHASED_IMPLEMENTATION_PLAN.md` (the phase task lists this summary
  references), `AI_INPUT_ASSISTANT_SPEC.md`, `AI_OUTPUT_ANALYST_SPEC.md`,
  `RECEPTOR_VULNERABILITY_SPEC.md`, `EVENT_TREE_FREQUENCY_SPEC.md`,
  `GEOSPATIAL_RISK_MAPPING_SPEC.md`, `REPORTING_AND_EXPORT_SPEC.md`,
  `SECURITY_AND_OPENAI_INTEGRATION.md`, and six JSON schemas the new
  contracts were checked against field-for-field.
