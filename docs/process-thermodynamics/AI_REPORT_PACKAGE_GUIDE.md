# Process & Thermodynamics — AI Report Package Guide

Every successful deterministic run includes `module_result.report_package`.

The package is intended to be safe input to a reporting AI because it separates authoritative calculation data from generated narrative.

## Required reporting behavior

Any reporting AI must:

- preserve calculated numeric values;
- never substitute its own calculations;
- distinguish deterministic results from interpretation;
- preserve assumptions, warnings, limitations and provenance;
- state when required acceptance criteria are missing;
- avoid claiming validation/certification simply because a calculation ran;
- keep the calculation module/version and method basis visible.

## Suggested comprehensive report structure

1. Executive Summary
2. Purpose and Scope
3. System / Process Description
4. Problem Definition
5. Design Basis and Input Data
6. Fluid Definition and Composition
7. Thermodynamic Method and Calculation Basis
8. Assumptions and Input Provenance
9. Calculation Methodology
10. Deterministic Results
11. Engineering Interpretation
12. Process-Safety Implications
13. Warnings and Limitations
14. Recommended Follow-up Checks
15. Conclusions
16. References supplied/verified by the engineer
17. Appendices — full structured input/output tables

## External-AI handoff

The result workspace provides a Markdown download that contains the fixed reporting guardrails followed by the JSON report package. The engineer can append a request such as:

> Produce a detailed engineering calculation note suitable for issue to an EPC contractor. Do not alter the deterministic values. Use SI units and include all assumptions and limitations.

or:

> Produce a concise HAZOP supporting-calculation appendix from this package.

The external AI remains a report writer/interpreter, not the source of authoritative calculations.
