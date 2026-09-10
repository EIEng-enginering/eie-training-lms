from __future__ import annotations


MANDATORY_LIMITATION_TEXT = (
    "This calculation uses semi-empirical vapour-cloud explosion methods. It does not solve combustion, turbulence, "
    "dispersion, or three-dimensional blast propagation directly. Results are sensitive to gas cloud volume, congestion, "
    "confinement, ignition location, selected severity category, and calibration data. Calibration factors are only valid "
    "within the range of the calibration dataset. This tool is not a substitute for validated CFD or specialist explosion "
    "assessment where required by the project, regulator, duty holder, certifier, or competent engineer."
)


GLOBAL_WARNINGS = [
    "Semi-empirical preliminary engineering tool only - not a validated CFD replacement.",
    "Not a substitute for a certified offshore fire and explosion assessment.",
    "Do not use demonstration datasets for design.",
]
