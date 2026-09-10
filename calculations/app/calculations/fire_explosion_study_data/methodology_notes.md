# Fire and Explosion Study Module v0.1.0

This module assembles a preliminary engineering Fire and Explosion Study from reviewed scenario rows and reuses the website's existing deterministic calculation methods where practicable.

## Implemented basis

- Source-assisted draft scenario generation from uploaded methodology and basis documents.
- Editable reviewed scenario register stored in the case input snapshot.
- Representative source-term support using the shared release-flow logic where pressure, inventory, temperature, and hole-size data are available.
- Gas-dispersion screening through the portal gas dispersion module.
- Jet-fire screening through the portal jet-fire module.
- Preliminary engineering explosion screening through the same engineering screening path already used in the portal QRA workflow.
- Traceable actions, follow-up study tags, warnings, assumptions, and audit trail.

## Not implemented in v0.1.0

- Validated CFD.
- Full transient blowdown or dynamic depressurisation modelling beyond representative source-term support.
- Detailed C-SEMEM orchestration as the default explosion path.
- TR impairment timing, EERA timing, structural response modelling, or final escalation verification.
- Final risk aggregation or risk acceptability determination.

## Governance

- Reviewed scenarios are authoritative.
- Drafted scenarios from uploaded documents remain draft until reviewed in the case input.
- Final issue requires checked-by and approved-by signoff in the saved case input and a reviewed scenario register with no retained draft scenarios.
- Output is suitable for preliminary engineering study assembly and screening only.
