# Process & Thermodynamics — Known Limitations and TODOs

## V0.1 limitations that must remain visible

1. **Not HYSYS-equivalent.** V0.1 is a process-safety screening module and workflow foundation.
2. Component coverage is limited to the existing Release Flow screening component table: methane, ethane, propane, i-/n-butane, n-pentane, n-hexane, CO2, nitrogen and water.
3. Peng-Robinson screening does not include a controlled binary-interaction-parameter database.
4. Wilson K-values and simplified caloric properties are not a rigorous multi-purpose property package.
5. Absolute screening enthalpy uses the module's internal reference basis and must not be compared numerically with another simulator until reference states are reconciled.
6. Gas compression is constant-k/constant-cp screening with entered isentropic efficiency; no vendor maps, polytropic stage model, mechanical losses, recycle or anti-surge model.
7. Gas line calculation assumes uniform P/T/density; no frictional pressure drop, elevation, network solve or transient line pack.
8. Sensible heat duty does not include latent heat, UA, LMTD or exchanger geometry. It warns when a phase change is indicated.
9. No distillation/absorption columns, recycle convergence, reactors, electrolyte/association model, hydrate/wax/solids, assays/pseudocomponents or rigorous three-phase flash.
10. No direct DOCX/PDF report renderer is added in V0.1. Instead the deterministic report package and external-AI Markdown prompt are produced as the stable reporting inputs.

## AI setup is an external prompt/paste round-trip, not an in-app assistant

This module's setup step deliberately does not call OpenAI (or any AI) from
the server -- it generates a prompt for the engineer to run through their
own AI tool, then parses whatever they paste back. This is a deliberate
product decision, not a stopgap: see `docs/process-thermodynamics/ARCHITECTURE.md`'s
"AI setup: external round-trip, not an in-app call" section for the design.
Consequences worth knowing:

- Quality of the proposal depends entirely on which external AI tool the
  engineer used and how well it followed the prompt's formatting
  instructions -- unlike the in-app assistants elsewhere in this codebase,
  there is no strict-schema enforcement on the far side, only a tolerant
  parser on ours.
- The parser drops/nulls fields it cannot make sense of (unrecognised
  `calculation_mode`, an out-of-list component, a non-numeric value) rather
  than rejecting the whole paste, and surfaces what it dropped as a note --
  review those notes, they are not just a display: a silently-dropped field
  is a field the engineer must now fill in manually.
- No `OPENAI_API_KEY` dependency for this step at all -- an unconfigured
  deployment loses nothing here (unlike the results-interpretation
  assistant, which still needs it).
- Nothing about this pattern has been generalised to other calculation
  modules yet; it exists only for Process & Thermodynamics.

## Required integration verification in the real application

The source bundle supplied for this task is only the calculation-program subset. Before declaring production completion, the AI developer must run the changes in the actual full EIE application and verify:

- TypeScript typecheck/lint;
- Vitest tests including the process-thermodynamics test files;
- real authenticated browser access as trainer/admin;
- schema loads correctly;
- prompt generation (both organize-only and allow-research modes) produces a sensible, copyable prompt;
- pasting a real external AI's reply parses correctly, including a case with a deliberately malformed/incomplete reply;
- AI proposal can be reviewed and selectively applied;
- provenance persists when the case is saved;
- deterministic calculation submits via `/api/calculations/run`;
- result persists after page reload;
- result workspace renders readable values;
- JSON report package download works;
- external-AI Markdown prompt download works;
- AI interpretation route works and cannot mutate the saved deterministic result;
- student access remains denied unless deliberately enabled.

## Highest-priority engineering follow-up: rigorous backend

Before marketing the module as a HYSYS-style rigorous process simulator, choose and validate a deployable thermodynamics backend. The decision must explicitly cover:

- licensing and commercial-use rights;
- server/offline deployment requirements;
- supported components and mixture types;
- Peng-Robinson/SRK and activity-coefficient capability;
- binary interaction parameter sources;
- flash types required (PT, PH, PS, VF, bubble/dew, multiphase);
- water/hydrocarbon/sour/cryogenic limitations;
- property derivatives needed for depressuring/compressors;
- numerical convergence/error handling;
- benchmark/validation strategy against approved reference cases;
- deterministic reproducibility/versioning.

Do not let AI choose or invent property constants/correlations at runtime.

## Recommended follow-on calculations

After a rigorous property backend is available, add in small verified increments:

1. rigorous PT/PH/PS flash and phase envelope;
2. standard/actual volumetric flow conversion;
3. pump duty and NPSH screening;
4. valve/control-valve pressure reduction;
5. pipe pressure drop with elevation/fittings;
6. line-pack/transient pressure screening;
7. multi-stage compression/intercooling;
8. heater/cooler/heat-exchanger duty with enthalpy difference;
9. separator sizing support;
10. process-safety design-case templates (blocked outlet, cooling failure, settle-out, fire/depressuring initial conditions);
11. controlled mappings to Release Flow and downstream consequence/QRA modules.

## Architecture TODO

The V0.1 backend delegates to `release_flow_rates.ScreeningThermo` to avoid duplicating physics and avoid changing a mature module in this delivery. A later refactor may move that kernel to a neutral shared thermodynamics package **only if** regression tests demonstrate bit-for-bit or tolerance-defined equivalence for Release Flow and Process & Thermodynamics before and after the move.
