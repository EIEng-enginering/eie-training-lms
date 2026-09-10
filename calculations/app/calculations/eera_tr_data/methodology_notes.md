EERA TR Milestone 1 methodology notes

- Release basis: configuration, validation, scenario screening, required-analysis tagging, and audit-trail assembly.
- Authoritative calculation path: deterministic built-in runner only.
- AI status: not used to generate authoritative engineering outputs in this release.
- Questionnaire basis: 50 governed option-based questions derived from the Rev A methodology specification.
- Configuration rules: required questions, defaulting if blank, traceable default-used flags, mutually exclusive option enforcement, and explicit Q03 enforcement to option B.
- Topology rules: occupied areas must connect to TR or muster, TR/muster must connect to evacuation endpoints unless remain-on-board is the only selected strategy, and connectivity excludes route edges marked `normally_available = false`.
- Consequence basis rules: imported validated data preferred, manual engineering values secondary, simplified internal values allowed only as screening-level with warnings.
- Project-level pass wording: `MILESTONE_1_PASS_CONFIGURATION_ONLY` means configuration and screening readiness only; it is not a final engineering adequacy statement.
- Downstream calculation status: time-to-impairment, escape/muster timing, TR survivability, evacuation/rescue, SCE survivability, and ALARP ranking remain explicitly deferred.
