# EIE Process & Thermodynamics — V0.1 Architecture

## Purpose

This module provides an AI-guided process-safety process/thermodynamic calculation workspace. It is intentionally **not** presented as a full Aspen HYSYS replacement. V0.1 establishes the portal workflow, deterministic model contract, AI review boundary, report-package contract, and a useful screening calculation set so a later validated thermodynamic backend can be introduced without redesigning the user experience.

## User workflow

1. Engineer describes the process/design problem in natural language.
2. Engineer picks a prompt mode (organize-only, or allow the external AI to suggest typical values) and clicks "Generate prompt for an external AI" -- the app builds a self-contained prompt text, it does **not** call any AI itself at this step (deliberate deviation from every other AI-assisted module in this codebase -- see "AI setup: external round-trip, not an in-app call" below).
3. Engineer copies that prompt into whatever AI tool they already use (ChatGPT, Claude, Copilot, ...), external to this application entirely.
4. Engineer copies that AI's reply back and pastes it into this module, then clicks "Parse response". The app parses the pasted text into structured fields client-side -- again no AI call, just JSON extraction/validation.
5. Proposed fields are visibly `AI_SUGGESTED_UNCONFIRMED`.
6. Engineer selects/accepts fields. Only then does application code write values into the editable case, recording `ASSUMED_USER_APPROVED` with AI origin retained.
7. Engineer can edit any structured input manually.
8. The deterministic Python module validates and calculates.
9. A versioned `eie.process-thermodynamics.report.v1` report package is produced by deterministic code.
10. The results AI (unchanged, still an in-app OpenAI call) receives that package for advisory interpretation/reporting only. It is forbidden to replace or alter numeric results.
11. The package can be downloaded as JSON or embedded into a Markdown prompt for another AI/reporting workflow.

## AI setup: external round-trip, not an in-app call

Every other AI-assisted calculation module in this codebase (QRA, FDS) calls
OpenAI directly, server-side, from a request handler. Process & Thermodynamics'
setup step deliberately does not -- this was an explicit product decision
(not a cost-cutting shortcut), so an engineer can use whatever AI tool/
account/model they already have, and so nothing about the setup step depends
on `OPENAI_API_KEY` being configured at all. Concretely:

- `processThermodynamicsExternalAiPrompt.ts::buildProcessThermoExternalAiPrompt()`
  builds the prompt text as a pure function -- no network call. It embeds the
  full field/enum reference (exact `calculation_mode` values, the one
  `thermodynamic_method`, the 10-component list) and one of two instruction
  blocks depending on the engineer's chosen mode: "organize only" (never
  propose a value the engineer didn't state) or "allow research" (may
  suggest a typical/representative value, but must flag it as an assumption,
  never present it as a stated fact).
- The prompt asks for a reply containing exactly one fenced JSON code block,
  in the same shape `ProcessThermoSetupResponseSchema` already defines
  (`processThermodynamicsAiProvider.ts`) -- so every downstream piece
  (the allowlist in `processThermodynamicsProposal.ts`, the per-field
  review/accept UI) is unchanged by where the JSON came from.
- `processThermodynamicsExternalAiParse.ts::parseExternalAiProcessThermoResponse()`
  extracts and validates that pasted text, entirely client-side. Because we
  do not control an external AI's compliance with the requested format the
  way we control our own OpenAI strict-schema calls, this parser is
  deliberately tolerant of small deviations -- an unrecognised
  `calculation_mode`/component/enum value is dropped with a note rather than
  failing the whole paste, and a numeric field sent as a unit-suffixed
  string (e.g. `"50 bar(a)"`) is coerced. What is never tolerated: every
  `provenance[].provenanceStatus` is force-normalised to
  `AI_SUGGESTED_UNCONFIRMED` regardless of what the pasted text claims -- an
  external AI asserting `CALCULATED`/`CONTROLLED_DATABASE` (or anything
  else) can never survive parsing, matching this codebase's standing rule
  that only real application code may apply those statuses.
- The old direct in-app setup assistant (`draftSetup()` on
  `ProcessThermodynamicsAiProvider`, the `PROCESS_THERMO_SETUP_SYSTEM_RULES`
  prompt, and the `/api/calculations/process-thermodynamics/ai/setup` route)
  has been removed, not merely superseded -- it replaced the in-app call
  rather than sitting alongside it.

## Registered module

- Python key: `process-thermodynamics`
- Portal slug: `process-thermodynamics`
- Class: `ProcessThermodynamicsModule`
- Version: `v0.1.0`
- Default access: trainer/admin/super-admin through the existing calculation-role gate. It is deliberately not added to the student allowlist.

## Deterministic calculation modes

V0.1 implements:

1. PT Flash & Stream Properties
2. PH Flash
3. Bubble / Dew Pressure
4. Vessel Inventory
5. Gas Compression
6. Pressure Reduction (Isenthalpic)
7. Gas Line Inventory & Velocity
8. Sensible Heat Duty

The exact formulas/method summaries are returned in each calculation's `method_basis`.

## Thermodynamics backend boundary

`process_thermodynamics_backends.py` defines the backend boundary. Only one backend is enabled in V0.1:

- `EIE Screening PR/Wilson`

It delegates to the existing `release_flow_rates.py::ScreeningThermo` implementation rather than copying that physics. This preserves exact consistency with the existing Release Flow screening module while avoiding a risky refactor of an already-tested module in this delivery.

A future approved rigorous backend should implement the same `phase_flash()` and `bubble_dew_pressures()` surface (or the interface can be expanded versionedly if additional state operations are required). Do not silently change the existing screening backend into something different under the same name/version.

## Existing screening thermodynamic basis

The reused kernel contains:

- Peng-Robinson cubic EOS for vapour compressibility/density;
- Wilson K-value correlation;
- Rachford-Rice phase split;
- simplified mass-weighted gas/liquid heat capacities, latent heat and liquid density.

This is a screening implementation, not a certified property package or full process simulator.

## AI setup: prompt/paste round-trip

Files:

- `src/lib/calculations/processThermodynamicsExternalAiPrompt.ts` -- builds the copy-paste prompt (pure function, no network call).
- `src/lib/calculations/processThermodynamicsExternalAiParse.ts` -- parses/validates the pasted reply (pure function, no network call, no AI call).
- `src/lib/calculations/processThermodynamicsAiProvider.ts` -- still defines `ProcessThermoSetupResponseSchema` (the shared contract both the prompt and the parser target) and the unchanged `interpretRun()` results assistant.
- `src/lib/calculations/processThermodynamicsProposal.ts` -- unchanged allowlist between a parsed proposal and the editable case.
- `src/components/calculations/ProcessThermodynamicsManualForm.tsx` -- the prompt-generator/paste/parse/review UI.

There is deliberately no `/api/calculations/process-thermodynamics/ai/setup` route -- see "AI setup: external round-trip, not an in-app call" above.

Safety properties:

- strict structured output schema;
- AI cannot invent numeric engineering values;
- AI cannot invent composition;
- AI can choose only an existing controlled calculation mode/method;
- response never writes directly to the case;
- explicit allowlist translates accepted proposal fields;
- accepted provenance preserves AI origin;
- AI cannot self-label values `CALCULATED` or `CONTROLLED_DATABASE`.

## AI result/report assistant

Files:

- `src/app/api/calculations/process-thermodynamics/ai/interpret/route.ts`
- `src/components/calculations/ProcessThermodynamicsResultWorkspace.tsx`

The deterministic Python calculation builds `module_result.report_package` first. The reporting AI is given that package and instructed to:

- treat numeric values as authoritative;
- not recalculate or modify values;
- preserve assumptions/warnings/limitations/provenance;
- separate calculation result from interpretation;
- not invent criteria or certify safety.

## Report package contract

Schema identifier:

`eie.process-thermodynamics.report.v1`

Main sections:

- module identity/version
- problem description
- calculation mode
- thermodynamic method
- method basis
- validated inputs
- deterministic results
- assumptions
- warnings
- limitations
- input provenance
- reporting instructions

This package is intended to become the stable source for DOCX/PDF/HTML/Markdown reporting in later phases.

## Result integration

The module returns the same general result wrapper style as existing calculation modules:

- `warning`
- `warnings`
- `assumptions`
- `metrics`
- `recommendations`
- `chart`
- `risk_matrix`
- `log`
- `module_version`
- `calculation_timestamp`
- `run_by`
- `module_result`

This lets the generic API/persistence path save the run without new database tables.

## Tests completed in this package

The new Python tests cover:

- exact PT-flash equivalence with the existing `ScreeningThermo` kernel;
- execution of all supported V0.1 modes for a supported methane case (except compression is tested separately);
- compression validation and positive duty;
- report-package provenance/guardrail preservation;
- rejection of unknown components;
- execution through the registered shared `run_engine()` path.

The complete extracted Python regression suite was run after integration and passed. Browser/TypeScript execution cannot be claimed from this source-only bundle because the supplied bundle does not contain the full Next.js project package metadata/runtime.
