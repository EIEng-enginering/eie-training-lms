"""Reader for FDS binary slice (.sf) files, plus downsampling to a compact
JSON shape for an animated browser heatmap.

Format, verified against a real FDS 6.11.1-generated .sf file (not just
documentation -- see calculations/fds/tests/fixtures/sample_slice_temperature.sf
and test_slice_reader.py), a sequence of Fortran unformatted sequential
records (each: 4-byte little-endian length prefix, that many content bytes,
then the same 4-byte length again as a trailer):

    1. quantity   (30-byte padded string, e.g. "TEMPERATURE")
    2. short_name (30-byte padded string, e.g. "temp")
    3. units      (30-byte padded string, e.g. "C")
    4. bounds     (6 x int32: i1, i2, j1, j2, k1, k2 -- grid index bounds;
                   exactly one axis has i1==i2/j1==j2/k1==k2 for a planar
                   slice, since V1 only supports axis-aligned PBX/PBY/PBZ
                   slices)
    5. repeating until EOF:
         time  (1 x float32)
         data  ((i2-i1+1)*(j2-j1+1)*(k2-k1+1) x float32)

Data ordering within a frame was confirmed empirically (not assumed from
memory): I is the fastest-varying index, i.e. flat_index = i + k*ni for a
PBY slice (constant J) -- verified by checking that the maximum temperature
in an early frame lands spatially at the known fire location, not somewhere
physically nonsensical.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import struct


class SliceFormatError(ValueError):
    pass


@dataclass(frozen=True)
class SliceBounds:
    i1: int
    i2: int
    j1: int
    j2: int
    k1: int
    k2: int

    @property
    def ni(self) -> int:
        return self.i2 - self.i1 + 1

    @property
    def nj(self) -> int:
        return self.j2 - self.j1 + 1

    @property
    def nk(self) -> int:
        return self.k2 - self.k1 + 1

    @property
    def constant_axis(self) -> str:
        """Which grid axis is fixed (planar slice): 'I', 'J', or 'K'."""
        if self.ni == 1:
            return "I"
        if self.nj == 1:
            return "J"
        if self.nk == 1:
            return "K"
        raise SliceFormatError(f"Slice bounds are not planar: {self}")


@dataclass(frozen=True)
class SliceMeta:
    quantity: str
    short_name: str
    units: str
    bounds: SliceBounds


def _read_record(data: bytes, offset: int) -> tuple[bytes, int]:
    if offset + 4 > len(data):
        raise SliceFormatError(f"Truncated file: cannot read record length at offset {offset}")
    (reclen,) = struct.unpack_from("<i", data, offset)
    if reclen < 0 or offset + 4 + reclen + 4 > len(data):
        raise SliceFormatError(f"Invalid record length {reclen} at offset {offset}")
    content = data[offset + 4 : offset + 4 + reclen]
    (trailer,) = struct.unpack_from("<i", data, offset + 4 + reclen)
    if trailer != reclen:
        raise SliceFormatError(
            f"Fortran record length mismatch at offset {offset}: header={reclen} trailer={trailer}"
        )
    return content, offset + 4 + reclen + 4


def read_slice_header(data: bytes) -> tuple[SliceMeta, int]:
    quantity, offset = _read_record(data, 0)
    short_name, offset = _read_record(data, offset)
    units, offset = _read_record(data, offset)
    bounds_raw, offset = _read_record(data, offset)
    if len(bounds_raw) != 24:
        raise SliceFormatError(f"Expected a 6-int32 bounds record (24 bytes), got {len(bounds_raw)}")
    i1, i2, j1, j2, k1, k2 = struct.unpack("<6i", bounds_raw)
    meta = SliceMeta(
        quantity=quantity.decode("ascii", errors="replace").strip(),
        short_name=short_name.decode("ascii", errors="replace").strip(),
        units=units.decode("ascii", errors="replace").strip(),
        bounds=SliceBounds(i1, i2, j1, j2, k1, k2),
    )
    return meta, offset


def iter_slice_frames(data: bytes, offset: int, expected_count: int):
    """Yield (time, flat_values) for each frame from offset to EOF."""
    while offset < len(data):
        time_raw, next_offset = _read_record(data, offset)
        if len(time_raw) != 4:
            raise SliceFormatError(f"Expected a 1-float32 time record, got {len(time_raw)} bytes")
        (t,) = struct.unpack("<f", time_raw)
        data_raw, next_offset = _read_record(data, next_offset)
        n = len(data_raw) // 4
        if n != expected_count or len(data_raw) % 4 != 0:
            raise SliceFormatError(f"Expected {expected_count} float32 values in data record, got {n}")
        values = struct.unpack(f"<{n}f", data_raw)
        yield t, values
        offset = next_offset


def read_slice_file(path: Path) -> tuple[SliceMeta, list[tuple[float, tuple[float, ...]]]]:
    data = path.read_bytes()
    meta, offset = read_slice_header(data)
    b = meta.bounds
    expected = b.ni * b.nj * b.nk
    frames = list(iter_slice_frames(data, offset, expected))
    return meta, frames


def downsample_to_grid_json(
    meta: SliceMeta,
    frames: list[tuple[float, tuple[float, ...]]],
    *,
    domain_origin: tuple[float, float, float],
    cell_size: tuple[float, float, float],
    max_frames: int = 120,
) -> dict:
    """Convert raw (time, flat_values) frames into a compact, browser-ready
    JSON structure: 2D grids of [row][col] values per frame, with real-world
    axis coordinates, downsampled to at most max_frames evenly spaced frames
    (FDS commonly writes far more slice frames than anyone needs to animate
    through -- ~1000 for a 30s run in the reference case this was built
    against).
    """
    b = meta.bounds
    axis = b.constant_axis
    x0, y0, z0 = domain_origin
    dx, dy, dz = cell_size

    if axis == "I":
        col_axis, col_start, col_step = "Y", y0 + b.j1 * dy, dy
        row_axis, row_start, row_step = "Z", z0 + b.k1 * dz, dz
        ncols, nrows = b.nj, b.nk
    elif axis == "J":
        col_axis, col_start, col_step = "X", x0 + b.i1 * dx, dx
        row_axis, row_start, row_step = "Z", z0 + b.k1 * dz, dz
        ncols, nrows = b.ni, b.nk
    else:
        col_axis, col_start, col_step = "X", x0 + b.i1 * dx, dx
        row_axis, row_start, row_step = "Y", y0 + b.j1 * dy, dy
        ncols, nrows = b.ni, b.nj

    if not frames:
        raise SliceFormatError("Slice file contains no frames")

    if len(frames) <= max_frames:
        selected_indices = range(len(frames))
    else:
        step = (len(frames) - 1) / (max_frames - 1)
        selected_indices = sorted({round(i * step) for i in range(max_frames)})

    out_frames = []
    for idx in selected_indices:
        t, values = frames[idx]
        # Round to 2 decimal places: FDS quantities here (temperature C,
        # velocity m/s, visibility m) don't need float32's full precision in
        # a browser chart, and this roughly triples down the JSON payload
        # size (a real 977-frame/31x41 file went from ~3.0MB to ~1.0MB).
        grid = [
            [round(v, 2) for v in values[r * ncols : (r + 1) * ncols]]
            for r in range(nrows)
        ]
        out_frames.append({"timeS": round(t, 4), "values": grid})

    return {
        "quantity": meta.quantity,
        "units": meta.units,
        "constantAxis": axis,
        "colAxis": col_axis,
        "colCoordsM": [round(col_start + i * col_step, 4) for i in range(ncols)],
        "rowAxis": row_axis,
        "rowCoordsM": [round(row_start + i * row_step, 4) for i in range(nrows)],
        "frameCount": len(out_frames),
        "totalFramesInFile": len(frames),
        "frames": out_frames,
    }
