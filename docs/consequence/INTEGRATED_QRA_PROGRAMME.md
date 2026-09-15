# Integrated Consequence, QRA, Risk Mapping and ChatGPT Engineering Assistant Programme

Status: **in progress. Phase 0 and Phase 1 complete and verified. Phases
2-10+ not started.** This is a living document — update it in the same
commit as the code it describes, matching the discipline established in
`KNOWN_LIMITATIONS_AND_TODOS.md` for the prior consequence-engine work.

## Source of this programme

This work is driven by a development specification package supplied by
the user: `EIE_Integrated_Consequence_QRA_AI_Development_Spec_Rev_A_20260915.zip`
(20+ documents: `MASTER_CODING_PROMPT.md`, `CURRENT_STATE_AND_GAPS.md`,
`TARGET_ARCHITECTURE.md`, `PHASED_IMPLEMENTATION_PLAN.md`, subsystem specs
for QRA, model orchestration/DAG, event-tree/frequency, receptors/
vulnerability, geospatial risk mapping, the two ChatGPT assistants,
API/service, database, provenance, materials/units, UI/UX, reporting,
security/OpenAI integration, plus JSON schemas and non-authoritative
starter contracts). That package was itself built from this repository's
own `docs/consequence/` handoff, read and reconciled against the live
repository before any code was written — no divergence was found; the
package's assumed baseline matched the real repository exactly at commit
`1c2c28b`.

The package's own `PHASED_IMPLEMENTATION_PLAN.md` states its governing
rule for how this work must proceed, and this document follows it:

> The coding AI must not implement all phases in one uncontrolled change.
> Complete, verify and document each phase before the next.

Read `docs/consequence/ARCHITECTURE.md`, `EXISTING_MODULE_AUDIT.md`, and
`KNOWN_LIMITATIONS_AND_TODOS.md` first — they cover everything built
before this programme started (Phase 1 of the original 60-section
consequence-engine prompt, plus nine follow-up passes). This document
covers only what this *new*, larger programme adds on top of that
foundation.

## Phase 0 — Repository audit and baseline (done)

- Branch `feature/fds-ai-cfd-rev-b`, working tree clean at the time this
  programme began.
- Baseline: 78 Python tests green (`python -m unittest discover -s
  tests` from `calculations/`), `preflight.py` green (14 registered
  modules), `tsc --noEmit` clean.
- `AGENTS.md` read: strict TypeScript, server-side permission checks,
  Prisma migrations for DB changes, prefer small tested changes.
- `OPENAI_API_KEY` confirmed present in the environment (name checked
  only, not the value) — Phases 6/7 (ChatGPT assistants) are not blocked
  on missing credentials when reached.
- No divergence found between the supplied spec package's assumed
  baseline and the real repository.

## Phase 1 — Shared consequence-scenario service (done)

### What was built

New module: `calculations/app/calculations/consequence/scenario_service.py`.

Before this phase, `qra_module.py`'s `_evaluate_scenario_modes()` and
`fire_explosion_study_module.py`'s `_consequence_results_for_scenario()`
each independently called `consequence/screening_kernels.py`'s
`run_dispersion_screening()`/`run_jet_fire_screening()`/
`run_explosion_screening()`/`run_pool_fire_screening()` and each
re-implemented the same call-and-error-handling logic around them —
confirmed identical apart from cosmetic naming by direct line-by-line
comparison of both functions before refactoring (this was the actual,
verified duplication, not an assumed one). `scenario_service.py` extracts
that shared logic into four functions —
`evaluate_dispersion_outcome()`, `evaluate_jet_fire_outcome()`,
`evaluate_explosion_outcome()`, `evaluate_pool_fire_outcome()` — each
returning a uniform `OutcomeOutput(status, result, reason)` with
`status` in `{"COMPLETE", "FAILED", "NOT_APPLICABLE"}`. Both `qra_module.py`
and `fire_explosion_study_module.py` now call these instead of the raw
kernel functions directly; each keeps its own pre-existing external
result-dict shape (`mode_results["dispersion"]` vs
`dispersion_result`, etc. — deliberately NOT unified, see Decision 1
below) by doing its own thin field mapping from the shared function's
uniform output.

**No physics changed.** `scenario_service.py`'s functions are thin
wrappers that call the exact same `screening_kernels.py` functions that
were already being called directly — which themselves call
`run_engine()`, the one authoritative execution path. Nothing bypasses
that.

**A real, tested improvement was bundled in, documented not hidden**:
`evaluate_dispersion_outcome()`, `evaluate_jet_fire_outcome()`, and
`evaluate_explosion_outcome()` now catch `ValueError` and return a
`FAILED` outcome instead of letting the exception propagate — before this
pass, only pool-fire had this handling in either module (confirmed by
reading both functions' source before changing them); a dispersion,
jet-fire, or explosion engine failure inside a QRA or Fire and Explosion
Study run would previously crash the whole scenario evaluation instead of
degrading gracefully with a warning, unlike the orchestrator
(`ConsequenceScenarioModule`), which has always treated a failed node as
`FAILED`-with-warning, never a crash. This closes that inconsistency.
Verified by `test_consequence_outcome_failure_handling.py`, which mocks a
kernel failure and confirms the sibling outcome (e.g. `jet_fire` when
`dispersion` fails) still completes — the scenario degrades gracefully,
exactly matching the "one failed node must not corrupt the whole
scenario" principle already established elsewhere in this codebase.

### Decision 1 — `ConsequenceScenarioModule` is NOT migrated onto this service (yet)

Per the master prompt's own instruction (§24 of `MASTER_CODING_PROMPT.md`
in the spec package) to write a decision record for exactly this kind of
choice:

**Current behaviour**: `ConsequenceScenarioModule`'s three node methods
(`_run_dispersion_node`, `_run_jet_fire_node`, `_run_pool_fire_node`)
call `run_engine()` directly, building each downstream module's payload
via `_build_node_payload()` + a single typed `VariableMapping` from
`consequence/mappings.py`, with per-field override-and-provenance
handling via `_apply_mapped_value()`. `qra_module.py`/
`fire_explosion_study_module.py` instead call `screening_kernels.py`'s
higher-level functions, which build a *fuller* payload derived from a
real `Material` record (composition rows, fuel selection, thresholds) —
something the orchestrator's scenario schema has no equivalent of at all
(no material/density concept, confirmed in this codebase's own prior
documentation).

**Options considered**:
1. Force the orchestrator to also call `scenario_service.py`'s
   functions, by synthesizing a fake `Material` from the release node's
   own composition.
2. Give the orchestrator's scenario schema a real `Material` field
   (mirroring QRA/FEA), then migrate it onto the shared service.
3. Leave the orchestrator as-is for this phase; only unify QRA and Fire
   and Explosion Study, which had *real*, *provably identical*
   duplication.

**Recommendation**: Option 3, adopted.

**Reason**: The orchestrator's payloads to `gas-dispersion-screening`/
`jet-fire-radiation`/`pool-fire-thermal-radiation` are *deliberately*
different today (no composition/fuel data, since orchestrator scenarios
have no material concept) — Option 1 would silently change the
orchestrator's actual physics payload (adding composition-aware fields
it never sent before), which is exactly the kind of undocumented
behavior change this programme's own rules forbid. Option 2 is a real,
useful piece of future work, but it is a scenario-schema change with its
own migration/test/UI impact — a separate decision, not a safe rider on
a "pure" duplication-removal refactor. Option 3 removes the actual,
verified duplication (QRA and FEA's identical logic) with zero risk to
the orchestrator, and is consistent with this session's established
practice of not bundling an unrelated, riskier change into a
low-risk refactor.

**Migration impact**: None for this phase. The orchestrator is
unaffected — confirmed live (see Verification below).

**Test plan**: Regression suite for QRA/FEA (all pre-existing tests
pass, values numerically unchanged, verified live through the real
app); new unit tests for `scenario_service.py` itself; a new integration
test proving the failure-handling improvement.

**Rollback strategy**: `scenario_service.py` is additive and isolated;
reverting the two `import`/call-site edits in `qra_module.py` and
`fire_explosion_study_module.py` restores the prior direct-kernel-call
behavior exactly, with no schema/migration to undo.

**Revisit condition**: If a future phase gives the orchestrator's
scenario a real material concept (Decision Option 2), re-evaluate
whether it should then also consume `scenario_service.py`.

### Verification

- 93 Python tests pass (was 78; +13 `scenario_service.py` unit tests, +2
  failure-handling integration tests), `preflight.py` green.
- Regression proof, not just "tests pass": the exact same QRA scenario
  (liquid material, bunded pool-fire, jet-fire) run through the real
  running app before and after the refactor produced byte-for-byte
  identical results (`jet_fire.radius_m = 59.792789`,
  `pool_fire.radius_m = 15.356273660679665`,
  `pool_fire.pool_area_m2 = 40`). The exact same Fire and Explosion Study
  scenario (unconfined pool-fire) likewise produced byte-for-byte
  identical results (`radius_m = 24.568456041524534`,
  `pool_area_m2 = 157.14346136193473`).
- The orchestrator, unchanged by this phase, was re-run live and still
  completes its release→dispersion/jetFire/poolFire chain correctly
  (confirmed `COMPLETE`/`NOT_APPLICABLE`/`NOT_IMPLEMENTED` node states as
  expected for a gas-phase scenario).

## Phases 2-10+ — not started

Everything from `PHASED_IMPLEMENTATION_PLAN.md`'s Phase 2 onward
(canonical contracts/units/applicability, event-tree/frequency ledger
integration, receptor/vulnerability modernization, the geospatial
risk-map subsystem, the two ChatGPT assistants, batch/performance,
reporting/review workflow, and new physical models) has not been started.
None of it is claimed complete. This section will be updated, phase by
phase, as work proceeds — each phase gets its own dated entry here with
what was built, what decision records were written, and how it was
verified, matching this document's Phase 1 entry.
