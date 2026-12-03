from pathlib import Path
import unittest

from eie_fds.slice_reader import (
    SliceFormatError,
    downsample_to_grid_json,
    read_slice_file,
)

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "sample_slice_temperature.sf"


class SliceReaderTests(unittest.TestCase):
    """Validated against a real FDS 6.11.1-generated .sf file (trimmed to
    its first 10 frames), not just the documented format -- see the header
    comment in slice_reader.py for how the byte layout and data ordering
    were confirmed (spatial location of the max value in an early frame had
    to land at the known fire location, not an arbitrary one)."""

    def test_reads_real_header_correctly(self):
        meta, frames = read_slice_file(FIXTURE)
        self.assertEqual(meta.quantity, "TEMPERATURE")
        self.assertEqual(meta.units, "C")
        # PBY=3 slice of a 30x30x40 (IJK) mesh over domain Y 0-6 (dy=0.2):
        # Y=3 falls exactly on grid line j=15.
        self.assertEqual((meta.bounds.i1, meta.bounds.i2), (0, 30))
        self.assertEqual((meta.bounds.j1, meta.bounds.j2), (15, 15))
        self.assertEqual((meta.bounds.k1, meta.bounds.k2), (0, 40))
        self.assertEqual(meta.bounds.constant_axis, "J")

    def test_reads_expected_frame_count_and_times(self):
        _, frames = read_slice_file(FIXTURE)
        self.assertEqual(len(frames), 10)
        times = [t for t, _ in frames]
        self.assertEqual(times[0], 0.0)
        self.assertTrue(all(b >= a for a, b in zip(times, times[1:])), "times must be non-decreasing")

    def test_first_frame_is_uniform_ambient_temperature(self):
        # Before the fire has had any thermal effect, the whole slice should
        # read the FDS default ambient temperature (20 C).
        _, frames = read_slice_file(FIXTURE)
        _, values = frames[0]
        self.assertEqual(len(values), 31 * 41)  # ni=31 (i2-i1+1), nk=41 (k2-k1+1)
        self.assertTrue(all(abs(v - 20.0) < 0.5 for v in values))

    def test_downsample_produces_correctly_shaped_grid(self):
        meta, frames = read_slice_file(FIXTURE)
        result = downsample_to_grid_json(
            meta, frames,
            domain_origin=(0.0, 0.0, 0.0),
            cell_size=(0.2, 0.2, 0.2),
            max_frames=5,
        )
        self.assertEqual(result["quantity"], "TEMPERATURE")
        self.assertEqual(result["constantAxis"], "J")
        self.assertEqual(result["colAxis"], "X")
        self.assertEqual(result["rowAxis"], "Z")
        self.assertEqual(len(result["colCoordsM"]), 31)
        self.assertEqual(len(result["rowCoordsM"]), 41)
        self.assertLessEqual(result["frameCount"], 5)
        self.assertEqual(result["totalFramesInFile"], 10)
        first_frame = result["frames"][0]
        self.assertEqual(len(first_frame["values"]), 41)  # rows = Z
        self.assertEqual(len(first_frame["values"][0]), 31)  # cols = X
        # Ambient temperature everywhere in the first frame.
        self.assertTrue(all(abs(v - 20.0) < 0.5 for row in first_frame["values"] for v in row))

    def test_downsample_keeps_all_frames_when_under_max(self):
        meta, frames = read_slice_file(FIXTURE)
        result = downsample_to_grid_json(
            meta, frames, domain_origin=(0, 0, 0), cell_size=(0.2, 0.2, 0.2), max_frames=120,
        )
        self.assertEqual(result["frameCount"], 10)

    def test_rejects_truncated_file(self):
        truncated = FIXTURE.read_bytes()[:100]
        tmp = FIXTURE.parent / "_truncated_slice.sf"
        tmp.write_bytes(truncated)
        try:
            with self.assertRaises(SliceFormatError):
                read_slice_file(tmp)
        finally:
            tmp.unlink()

    def test_rejects_corrupted_record_trailer(self):
        data = bytearray(FIXTURE.read_bytes())
        # Corrupt the trailer of the very first record (quantity, 30 bytes:
        # header at [0:4], content at [4:34], trailer at [34:38]).
        data[34:38] = (999).to_bytes(4, "little")
        tmp = FIXTURE.parent / "_corrupted_slice.sf"
        tmp.write_bytes(bytes(data))
        try:
            with self.assertRaises(SliceFormatError):
                read_slice_file(tmp)
        finally:
            tmp.unlink()


if __name__ == "__main__":
    unittest.main()
