"""Validation + serialization for the RAW_FDS_TEXT scenario mode.

The AI-authored raw namelist text is never passed through to the .fds file
verbatim: it is parsed into structured groups (fds_namelist.py), every
group/key/value is checked against an explicit allowlist and the same
policy limits the structured PRESCRIBED_SURFACE_FIRE path enforces, and only
the *validated, parsed* structure is re-serialized into the final text by
our own trusted writer. Only the AI's *choice* of namelist groups/params/
values is open-ended -- the bytes that reach fds.exe are always ones this
module wrote, from data this module validated.

Deliberately does not attempt full parity with every structured-mode
heuristic (e.g. validation.py's GAUGE HEAT FLUX surface-adjacency check) --
see docs/fds/KNOWN_LIMITATIONS_AND_TODOS.md for what is explicitly out of
scope for v1.
"""
from __future__ import annotations

from dataclasses import dataclass
from hashlib import sha256

from .fds_namelist import NamelistGroup, NamelistSyntaxError, parse_namelist_text, write_namelist_text
from .generator import safe_chid
from .models import Bounds3D
from .validation import SAFE_ID_RE, MeshMetrics, Policy, ValidationResult, _validate_bounds

# &HEAD carries CHID/TITLE, which this module always injects itself (every
# downstream consumer -- manifest generation, artifact resolution, HRR/steps
# CSV postprocessing, Smokeview integration -- assumes CHID came from
# safe_chid(job_id)). &TAIL is likewise always appended by this module.
FORBIDDEN_GROUPS = frozenset({"HEAD", "TAIL"})

_OBST_LIMIT_GROUP = "OBST"
_OPENING_LIMIT_GROUP = "VENT"
_DEVICE_LIMIT_GROUP = "DEVC"
_SLICE_LIMIT_GROUP = "SLCF"


@dataclass(frozen=True)
class RawGeneratedFds:
    text: str
    chid: str
    mesh: MeshMetrics
    simulation_time_s: float
    sha256: str


def _is_number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _collect_id_like_errors(groups: list[NamelistGroup]) -> list[str]:
    errors: list[str] = []
    for group in groups:
        for key, value in group.params:
            if key != "ID" and not key.endswith("_ID"):
                continue
            scalars = value if isinstance(value, tuple) else (value,)
            for scalar in scalars:
                if isinstance(scalar, str) and not SAFE_ID_RE.fullmatch(scalar):
                    errors.append(
                        f"&{group.name} {key} contains unsupported characters or is too long: {scalar!r}"
                    )
    return errors


def _validate_mesh_blocks(mesh_groups: list[NamelistGroup], policy: Policy, errors: list[str]) -> MeshMetrics | None:
    if not mesh_groups:
        errors.append("At least one &MESH group is required.")
        return None
    if len(mesh_groups) > policy.raw_fds.max_mesh_blocks:
        errors.append(f"Too many &MESH blocks; limit is {policy.raw_fds.max_mesh_blocks}")
        return None

    total_cells = 0
    total_i = total_j = total_k = 0
    dx = dy = dz = 0.0
    ok = True
    for index, group in enumerate(mesh_groups):
        ijk = group.get("IJK")
        xb = group.get("XB")
        if not isinstance(ijk, tuple) or len(ijk) != 3 or not all(_is_number(v) for v in ijk):
            errors.append(f"&MESH[{index}] IJK must be exactly three numbers")
            ok = False
            continue
        if not isinstance(xb, tuple) or len(xb) != 6 or not all(_is_number(v) for v in xb):
            errors.append(f"&MESH[{index}] XB must be exactly six numbers")
            ok = False
            continue
        bounds = Bounds3D.from_sequence(xb)
        before = len(errors)
        _validate_bounds(f"MESH[{index}].XB", bounds, errors, allow_planar=False)
        if len(errors) != before:
            ok = False
            continue
        i, j, k = (int(v) for v in ijk)
        if i <= 0 or j <= 0 or k <= 0:
            errors.append(f"&MESH[{index}] IJK values must be positive integers")
            ok = False
            continue
        total_cells += i * j * k
        total_i += i
        total_j += j
        total_k += k
        lx, ly, lz = bounds.lengths
        # Representative cell size only (last mesh block wins) -- MeshMetrics
        # models a single mesh; multi-mesh raw scenarios don't have one true
        # dx/dy/dz, so this is a display approximation, not used for policy.
        dx, dy, dz = lx / i, ly / j, lz / k

    if not ok:
        return None
    if total_cells > policy.max_cells:
        errors.append(f"Mesh has {total_cells:,} cells; policy limit is {policy.max_cells:,}")
        return None
    return MeshMetrics(total_i, total_j, total_k, total_cells, dx, dy, dz)


def _validate_time(time_groups: list[NamelistGroup], policy: Policy, errors: list[str]) -> float:
    if len(time_groups) != 1:
        errors.append("Exactly one &TIME group is required.")
        return 0.0
    t_end = time_groups[0].get("T_END")
    if not _is_number(t_end):
        errors.append("&TIME T_END must be a number.")
        return 0.0
    t_end_s = float(t_end)  # type: ignore[arg-type]
    if t_end_s <= 0 or t_end_s > policy.max_simulation_time_s:
        errors.append(f"&TIME T_END must be > 0 and <= {policy.max_simulation_time_s}")
    return t_end_s


def validate_raw_fds_text(
    raw_text: str,
    policy: Policy,
    *,
    title: str,
    job_id: str,
) -> tuple[ValidationResult, RawGeneratedFds | None]:
    errors: list[str] = []
    warnings: list[str] = []

    try:
        groups = parse_namelist_text(raw_text)
    except NamelistSyntaxError as exc:
        return ValidationResult(errors=[str(exc)], warnings=[]), None

    if not groups:
        return ValidationResult(errors=["No FDS namelist groups were found in the input."], warnings=[]), None

    for group in groups:
        if group.name in FORBIDDEN_GROUPS:
            errors.append(
                f"&{group.name} is added automatically (CHID/TITLE and file framing) and must not be included."
            )
        elif group.name not in policy.raw_fds.allowed_namelist_groups:
            errors.append(f"Namelist group &{group.name} is not permitted.")

    errors.extend(_collect_id_like_errors(groups))

    mesh_groups = [g for g in groups if g.name == "MESH"]
    mesh = _validate_mesh_blocks(mesh_groups, policy, errors)

    time_groups = [g for g in groups if g.name == "TIME"]
    simulation_time_s = _validate_time(time_groups, policy, errors)

    for group in groups:
        if group.name == "REAC":
            fuel = group.get("FUEL")
            if isinstance(fuel, str) and fuel.upper() not in policy.allowed_fuels:
                errors.append(f"Unsupported &REAC FUEL: {fuel}")
        elif group.name == "SURF":
            hrrpua = group.get("HRRPUA")
            if hrrpua is not None:
                if not _is_number(hrrpua):
                    errors.append("&SURF HRRPUA must be a number")
                elif hrrpua <= 0 or hrrpua > policy.max_hrrpua_kw_m2:
                    errors.append(f"&SURF HRRPUA must be > 0 and <= {policy.max_hrrpua_kw_m2}")
        elif group.name in ("DEVC", "SLCF", "BNDF"):
            quantity = group.get("QUANTITY")
            if isinstance(quantity, str) and quantity.upper() not in policy.raw_fds.allowed_quantities:
                errors.append(f"&{group.name} QUANTITY not permitted: {quantity}")

    counts = {
        _OBST_LIMIT_GROUP: policy.max_obstructions,
        _OPENING_LIMIT_GROUP: policy.max_openings,
        _DEVICE_LIMIT_GROUP: policy.max_devices,
        _SLICE_LIMIT_GROUP: policy.max_slices,
    }
    for name, limit in counts.items():
        count = sum(1 for g in groups if g.name == name)
        if count > limit:
            errors.append(f"Too many &{name} groups; limit is {limit}")

    if errors or mesh is None:
        return ValidationResult(errors=errors, warnings=warnings, mesh=mesh), None

    chid = safe_chid(job_id)
    head = NamelistGroup(name="HEAD", params=(("CHID", chid), ("TITLE", title)))
    tail = NamelistGroup(name="TAIL", params=())
    text = write_namelist_text([head, *groups, tail])
    digest = sha256(text.encode("utf-8")).hexdigest()

    generated = RawGeneratedFds(text=text, chid=chid, mesh=mesh, simulation_time_s=simulation_time_s, sha256=digest)
    return ValidationResult(errors=[], warnings=warnings, mesh=mesh), generated
