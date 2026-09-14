from __future__ import annotations

from dataclasses import dataclass
import math
import re

from .models import Bounds3D, Device, Obstruction, Scenario


SAFE_ID_RE = re.compile(r"^[A-Za-z0-9 _.-]{1,80}$")
ALLOWED_FACES = {"XMIN", "XMAX", "YMIN", "YMAX", "ZMIN", "ZMAX"}
ALLOWED_IOR = {-3, -2, -1, 1, 2, 3}
IOR_AXIS = {1: 0, -1: 0, 2: 1, -2: 1, 3: 2, -3: 2}
UNCONFIRMED_STATUS = "AI_SUGGESTED_UNCONFIRMED"

# Species-specific device quantities that legitimately require SPEC_ID.
# GAUGE HEAT FLUX, TEMPERATURE, VELOCITY and VISIBILITY are gas-phase/thermal
# quantities and must not carry a SPEC_ID in the generated .fds (audit item 22.12).
SPECIES_QUANTITIES = {"MASS FRACTION", "VOLUME FRACTION", "MOLE FRACTION", "CONCENTRATION"}


@dataclass(frozen=True)
class RawFdsPolicy:
    """Policy scoped to the RAW_FDS_TEXT scenario mode (raw_validation.py).

    Kept separate from Policy's own allowlists so the structured
    PRESCRIBED_SURFACE_FIRE path's behavior can never regress by way of a
    change made for the raw-text path.
    """

    allowed_namelist_groups: frozenset[str]
    allowed_quantities: frozenset[str]
    max_mesh_blocks: int

    @classmethod
    def from_dict(cls, data: dict) -> "RawFdsPolicy":
        return cls(
            allowed_namelist_groups=frozenset(str(v).upper() for v in data["allowedNamelistGroups"]),
            allowed_quantities=frozenset(str(v).upper() for v in data["allowedQuantities"]),
            max_mesh_blocks=int(data["maxMeshBlocks"]),
        )


@dataclass(frozen=True)
class Policy:
    max_cells: int
    max_simulation_time_s: float
    max_devices: int
    max_slices: int
    max_obstructions: int
    max_openings: int
    max_wall_clock_s: float
    min_cell_size_m: float
    max_cell_size_m: float
    max_hrrpua_kw_m2: float
    max_job_output_bytes: int
    min_device_output_interval_s: float
    min_hrr_output_interval_s: float
    max_queued_jobs_per_user: int
    max_running_jobs_per_user: int
    max_worker_attempts: int
    allowed_fuels: frozenset[str]
    allowed_device_quantities: frozenset[str]
    allowed_slice_quantities: frozenset[str]
    raw_fds: RawFdsPolicy

    @classmethod
    def from_dict(cls, data: dict) -> "Policy":
        return cls(
            max_cells=int(data["maxCells"]),
            max_simulation_time_s=float(data["maxSimulationTimeS"]),
            max_devices=int(data["maxDevices"]),
            max_slices=int(data["maxSlices"]),
            max_obstructions=int(data["maxObstructions"]),
            max_openings=int(data["maxOpenings"]),
            max_wall_clock_s=float(data["maxWallClockS"]),
            min_cell_size_m=float(data["minCellSizeM"]),
            max_cell_size_m=float(data["maxCellSizeM"]),
            max_hrrpua_kw_m2=float(data["maxHrrpuaKwM2"]),
            max_job_output_bytes=int(data["maxJobOutputBytes"]),
            min_device_output_interval_s=float(data["minDeviceOutputIntervalS"]),
            min_hrr_output_interval_s=float(data["minHrrOutputIntervalS"]),
            max_queued_jobs_per_user=int(data["maxQueuedJobsPerUser"]),
            max_running_jobs_per_user=int(data["maxRunningJobsPerUser"]),
            max_worker_attempts=int(data["maxWorkerAttempts"]),
            allowed_fuels=frozenset(str(v).upper() for v in data["allowedFuels"]),
            allowed_device_quantities=frozenset(str(v).upper() for v in data["allowedDeviceQuantities"]),
            allowed_slice_quantities=frozenset(str(v).upper() for v in data["allowedSliceQuantities"]),
            raw_fds=RawFdsPolicy.from_dict(data["rawFds"]),
        )


@dataclass(frozen=True)
class MeshMetrics:
    i: int
    j: int
    k: int
    total_cells: int
    dx_m: float
    dy_m: float
    dz_m: float


@dataclass
class ValidationResult:
    errors: list[str]
    warnings: list[str]
    mesh: MeshMetrics | None = None

    @property
    def is_valid(self) -> bool:
        return not self.errors

    def raise_if_invalid(self) -> None:
        if self.errors:
            raise ScenarioValidationError(self.errors, self.warnings)


class ScenarioValidationError(ValueError):
    def __init__(self, errors: list[str], warnings: list[str] | None = None):
        super().__init__("; ".join(errors))
        self.errors = errors
        self.warnings = warnings or []


def calculate_mesh(domain: Bounds3D, requested_cell_size_m: float) -> MeshMetrics:
    if requested_cell_size_m <= 0 or not math.isfinite(requested_cell_size_m):
        raise ValueError("requested cell size must be finite and > 0")
    lx, ly, lz = domain.lengths
    if min(lx, ly, lz) <= 0:
        raise ValueError("domain lengths must be > 0")
    i = max(1, math.ceil(lx / requested_cell_size_m))
    j = max(1, math.ceil(ly / requested_cell_size_m))
    k = max(1, math.ceil(lz / requested_cell_size_m))
    return MeshMetrics(i, j, k, i * j * k, lx / i, ly / j, lz / k)


def validate_scenario(scenario: Scenario, policy: Policy) -> ValidationResult:
    errors: list[str] = []
    warnings: list[str] = []

    if scenario.schema_version != "1.0":
        errors.append(f"Unsupported schemaVersion: {scenario.schema_version}")
    if scenario.scenario_type != "PRESCRIBED_SURFACE_FIRE":
        errors.append(f"Unsupported scenarioType: {scenario.scenario_type}")

    _validate_bounds("domain", scenario.domain, errors, allow_planar=False)

    d = scenario.mesh.requested_cell_size_m
    if not math.isfinite(d) or d < policy.min_cell_size_m or d > policy.max_cell_size_m:
        errors.append(
            f"mesh.requestedCellSizeM must be between {policy.min_cell_size_m} and {policy.max_cell_size_m} m"
        )

    mesh: MeshMetrics | None = None
    if not errors:
        try:
            mesh = calculate_mesh(scenario.domain, d)
            if mesh.total_cells > policy.max_cells:
                errors.append(
                    f"Mesh has {mesh.total_cells:,} cells; policy limit is {policy.max_cells:,}"
                )
        except ValueError as exc:
            errors.append(str(exc))

    if scenario.simulation.t_end_s <= 0 or scenario.simulation.t_end_s > policy.max_simulation_time_s:
        errors.append(f"simulation.tEndS must be > 0 and <= {policy.max_simulation_time_s}")
    if scenario.simulation.dt_hrr_s < policy.min_hrr_output_interval_s:
        errors.append(f"simulation.dtHrrS must be >= {policy.min_hrr_output_interval_s} (output-volume policy)")
    if scenario.simulation.dt_devc_s < policy.min_device_output_interval_s:
        errors.append(f"simulation.dtDevcS must be >= {policy.min_device_output_interval_s} (output-volume policy)")

    if scenario.reaction.fuel.upper() not in policy.allowed_fuels:
        errors.append(f"Unsupported fuel: {scenario.reaction.fuel}")
    _validate_unit_interval("reaction.sootYield", scenario.reaction.soot_yield, errors)
    _validate_unit_interval("reaction.coYield", scenario.reaction.co_yield, errors)
    _validate_unit_interval("reaction.radiativeFraction", scenario.reaction.radiative_fraction, errors)

    _validate_id("fire.id", scenario.fire.id, errors)
    if scenario.fire.hrrpua_kw_m2 <= 0 or scenario.fire.hrrpua_kw_m2 > policy.max_hrrpua_kw_m2:
        errors.append(f"fire.hrrpuaKwM2 must be > 0 and <= {policy.max_hrrpua_kw_m2}")
    _validate_bounds("fire.surfaceBounds", scenario.fire.surface_bounds, errors, allow_planar=True)
    fire_on_open_boundary = False
    if not _is_planar(scenario.fire.surface_bounds):
        errors.append("fire.surfaceBounds must be planar for a V1 surface fire")
    elif not _lies_on_domain_boundary(scenario.fire.surface_bounds, scenario.domain):
        errors.append("fire.surfaceBounds must lie on a computational-domain boundary in V1")
    elif not _inside_domain(scenario.fire.surface_bounds, scenario.domain):
        errors.append("fire.surfaceBounds must lie within the domain")

    previous_time = -math.inf
    for index, point in enumerate(scenario.fire.ramp):
        if point.time_s < previous_time:
            errors.append("fire.ramp timeS values must be non-decreasing")
            break
        previous_time = point.time_s
        if not 0.0 <= point.fraction <= 1.0:
            errors.append(f"fire.ramp[{index}].fraction must be between 0 and 1")
        if point.time_s < 0:
            errors.append(f"fire.ramp[{index}].timeS must be >= 0")

    if len(scenario.obstructions) > policy.max_obstructions:
        errors.append(f"Too many obstructions; limit is {policy.max_obstructions}")
    if len(scenario.openings) > policy.max_openings:
        errors.append(f"Too many openings; limit is {policy.max_openings}")
    if len(scenario.devices) > policy.max_devices:
        errors.append(f"Too many devices; limit is {policy.max_devices}")
    if len(scenario.slices) > policy.max_slices:
        errors.append(f"Too many slices; limit is {policy.max_slices}")

    ids: list[str] = [scenario.fire.id]

    for index, obstruction in enumerate(scenario.obstructions):
        _validate_id(f"obstructions[{index}].id", obstruction.id, errors)
        ids.append(obstruction.id)
        _validate_bounds(f"obstructions[{index}].bounds", obstruction.bounds, errors, allow_planar=False)
        if not _inside_domain(obstruction.bounds, scenario.domain):
            errors.append(f"obstructions[{index}] lies outside the domain")
        if obstruction.surface_id and obstruction.surface_id.upper() != "INERT":
            errors.append(f"obstructions[{index}].surfaceId only supports INERT in V1")

    open_full_faces: set[str] = set()
    open_rect_bounds: list[Bounds3D] = []
    for index, opening in enumerate(scenario.openings):
        _validate_id(f"openings[{index}].id", opening.id, errors)
        ids.append(opening.id)
        if opening.type == "FULL_FACE":
            if opening.face not in ALLOWED_FACES:
                errors.append(f"openings[{index}].face must be one of {sorted(ALLOWED_FACES)}")
            else:
                open_full_faces.add(opening.face)
            if opening.bounds is not None:
                warnings.append(f"openings[{index}].bounds ignored for FULL_FACE")
        elif opening.type == "RECTANGULAR":
            if opening.bounds is None:
                errors.append(f"openings[{index}].bounds is required for RECTANGULAR")
            else:
                _validate_bounds(f"openings[{index}].bounds", opening.bounds, errors, allow_planar=True)
                if not _is_planar(opening.bounds):
                    errors.append(f"openings[{index}].bounds must be planar")
                elif not _lies_on_domain_boundary(opening.bounds, scenario.domain):
                    errors.append(f"openings[{index}] must lie on a domain boundary")
                elif not _inside_domain(opening.bounds, scenario.domain):
                    errors.append(f"openings[{index}] lies outside the domain")
                else:
                    open_rect_bounds.append(opening.bounds)
        else:
            errors.append(f"Unsupported opening type: {opening.type}")

    # Audit item 22.10: reject a prescribed fire that overlaps an OPEN vent/boundary,
    # including a whole-face FULL_FACE opening that fully contains the fire's face.
    if _is_planar(scenario.fire.surface_bounds):
        fire_face = _face_of(scenario.fire.surface_bounds, scenario.domain)
        if fire_face and fire_face in open_full_faces:
            errors.append(
                f"fire.surfaceBounds lies on face {fire_face}, which is a FULL_FACE OPEN opening"
            )
        for rect in open_rect_bounds:
            if _bounds_overlap(scenario.fire.surface_bounds, rect):
                errors.append("fire.surfaceBounds overlaps a RECTANGULAR OPEN opening")

    for index, device in enumerate(scenario.devices):
        _validate_id(f"devices[{index}].id", device.id, errors)
        ids.append(device.id)
        quantity = device.quantity.upper()
        if quantity not in policy.allowed_device_quantities:
            errors.append(f"Unsupported device quantity: {device.quantity}")
        if not _point_inside(device.xyz, scenario.domain):
            errors.append(f"devices[{index}] lies outside the domain")
        if device.spec_id and quantity not in SPECIES_QUANTITIES:
            errors.append(
                f"devices[{index}].specId is only supported for species-specific quantities, not {device.quantity}"
            )
        if quantity == "GAUGE HEAT FLUX":
            if device.ior not in ALLOWED_IOR:
                errors.append(f"devices[{index}] GAUGE HEAT FLUX requires IOR in {sorted(ALLOWED_IOR)}")
            elif not _near_a_surface(device, scenario.domain, scenario.obstructions):
                errors.append(
                    f"devices[{index}] GAUGE HEAT FLUX must be located on a domain boundary or "
                    "obstruction surface consistent with its IOR direction"
                )

    for index, slc in enumerate(scenario.slices):
        _validate_id(f"slices[{index}].id", slc.id, errors)
        ids.append(slc.id)
        if slc.quantity.upper() not in policy.allowed_slice_quantities:
            errors.append(f"Unsupported slice quantity: {slc.quantity}")
        limits = {
            "X": (scenario.domain.x_min, scenario.domain.x_max),
            "Y": (scenario.domain.y_min, scenario.domain.y_max),
            "Z": (scenario.domain.z_min, scenario.domain.z_max),
        }
        if slc.plane_axis not in limits:
            errors.append(f"slices[{index}].planeAxis must be X, Y or Z")
        else:
            low, high = limits[slc.plane_axis]
            if not low <= slc.plane_value <= high:
                errors.append(f"slices[{index}].planeValue lies outside the domain")

    duplicates = sorted({v for v in ids if ids.count(v) > 1})
    if duplicates:
        errors.append(f"Duplicate ids are not allowed: {duplicates}")

    for p in scenario.provenance:
        if p.required_for_run and p.status == UNCONFIRMED_STATUS:
            errors.append(f"Required field {p.path} is still AI-suggested and unconfirmed")

    return ValidationResult(errors=errors, warnings=warnings, mesh=mesh)


def _validate_unit_interval(name: str, value: float | None, errors: list[str]) -> None:
    if value is not None and (not math.isfinite(value) or value < 0 or value > 1):
        errors.append(f"{name} must be between 0 and 1 when supplied")


def _validate_id(name: str, value: str, errors: list[str]) -> None:
    if not SAFE_ID_RE.fullmatch(value):
        errors.append(f"{name} contains unsupported characters or is too long")


def _validate_bounds(name: str, b: Bounds3D, errors: list[str], allow_planar: bool) -> None:
    values = b.to_fds_tuple()
    if not all(math.isfinite(v) for v in values):
        errors.append(f"{name} contains non-finite values")
        return
    diffs = (b.x_max - b.x_min, b.y_max - b.y_min, b.z_max - b.z_min)
    if any(v < 0 for v in diffs):
        errors.append(f"{name} min values must not exceed max values")
    if allow_planar:
        if sum(1 for v in diffs if abs(v) < 1e-12) != 1:
            errors.append(f"{name} must have exactly one zero-thickness dimension")
    elif any(v <= 0 for v in diffs):
        errors.append(f"{name} must have positive extent in all dimensions")


def _is_planar(b: Bounds3D) -> bool:
    diffs = (b.x_max - b.x_min, b.y_max - b.y_min, b.z_max - b.z_min)
    return sum(1 for v in diffs if abs(v) < 1e-12) == 1


def _inside_domain(inner: Bounds3D, outer: Bounds3D, tol: float = 1e-9) -> bool:
    return (
        inner.x_min >= outer.x_min - tol and inner.x_max <= outer.x_max + tol and
        inner.y_min >= outer.y_min - tol and inner.y_max <= outer.y_max + tol and
        inner.z_min >= outer.z_min - tol and inner.z_max <= outer.z_max + tol
    )


def _lies_on_domain_boundary(surface: Bounds3D, domain: Bounds3D, tol: float = 1e-9) -> bool:
    pairs = [
        (surface.x_min, surface.x_max, domain.x_min, domain.x_max),
        (surface.y_min, surface.y_max, domain.y_min, domain.y_max),
        (surface.z_min, surface.z_max, domain.z_min, domain.z_max),
    ]
    for low, high, d_low, d_high in pairs:
        if abs(high - low) < tol and (abs(low - d_low) < tol or abs(low - d_high) < tol):
            return True
    return False


def _point_inside(point: tuple[float, float, float], domain: Bounds3D, tol: float = 1e-9) -> bool:
    x, y, z = point
    return (
        domain.x_min - tol <= x <= domain.x_max + tol and
        domain.y_min - tol <= y <= domain.y_max + tol and
        domain.z_min - tol <= z <= domain.z_max + tol
    )


def _face_of(surface: Bounds3D, domain: Bounds3D, tol: float = 1e-9) -> str | None:
    """Return the domain face (XMIN/XMAX/...) a planar, boundary-aligned surface lies on."""
    checks = [
        ("XMIN", surface.x_min, domain.x_min, surface.x_max - surface.x_min),
        ("XMAX", surface.x_max, domain.x_max, surface.x_max - surface.x_min),
        ("YMIN", surface.y_min, domain.y_min, surface.y_max - surface.y_min),
        ("YMAX", surface.y_max, domain.y_max, surface.y_max - surface.y_min),
        ("ZMIN", surface.z_min, domain.z_min, surface.z_max - surface.z_min),
        ("ZMAX", surface.z_max, domain.z_max, surface.z_max - surface.z_min),
    ]
    for face, value, domain_value, thickness in checks:
        if abs(thickness) < tol and abs(value - domain_value) < tol:
            return face
    return None


def _bounds_overlap(a: Bounds3D, b: Bounds3D, tol: float = 1e-9) -> bool:
    return (
        a.x_min < b.x_max + tol and a.x_max > b.x_min - tol and
        a.y_min < b.y_max + tol and a.y_max > b.y_min - tol and
        a.z_min < b.z_max + tol and a.z_max > b.z_min - tol
    )


def _near_a_surface(device: Device, domain: Bounds3D, obstructions: tuple[Obstruction, ...]) -> bool:
    """Heuristic surface-adjacency check for GAUGE HEAT FLUX devices (audit item 22.11).

    This checks that the device's coordinate along its IOR axis coincides with
    either a domain boundary or an obstruction face, and that the device's
    other two coordinates fall within that obstruction's extent. It does NOT
    replicate FDS's exact IOR sign convention for interior vs exterior gas
    cells -- that has not been verified against the real FDS 6.11.1 solver.
    Treat this as a conservative geometric sanity check, not a substitute for
    manual Smokeview verification (see docs/TEST_AND_ACCEPTANCE_PLAN.md, WP39).
    """
    axis = IOR_AXIS[device.ior]  # type: ignore[index]
    tol = 1e-6
    domain_low = (domain.x_min, domain.y_min, domain.z_min)[axis]
    domain_high = (domain.x_max, domain.y_max, domain.z_max)[axis]
    coord = device.xyz[axis]
    if abs(coord - domain_low) < tol or abs(coord - domain_high) < tol:
        return True

    other_axes = [i for i in range(3) if i != axis]
    for obstruction in obstructions:
        b = obstruction.bounds
        lows = (b.x_min, b.y_min, b.z_min)
        highs = (b.x_max, b.y_max, b.z_max)
        if abs(coord - lows[axis]) < tol or abs(coord - highs[axis]) < tol:
            if all(lows[i] - tol <= device.xyz[i] <= highs[i] + tol for i in other_axes):
                return True
    return False
