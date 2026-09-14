import unittest

from eie_fds.fds_namelist import (
    NamelistGroup,
    NamelistSyntaxError,
    fds_string,
    fmt,
    parse_namelist_text,
    write_namelist_text,
)


class FdsNamelistTests(unittest.TestCase):
    def test_parses_multiple_groups_with_arrays_strings_and_booleans(self):
        text = """
        ! a comment line between groups is ignored
        &MESH IJK=10,10,5, XB=0,5,0,5,0,2.5 /
        &REAC FUEL='METHANE' /
        &SLCF PBY=3, QUANTITY='MASS FRACTION', SPEC_ID='METHANE', VECTOR=.TRUE. /
        """
        groups = parse_namelist_text(text)
        self.assertEqual([g.name for g in groups], ["MESH", "REAC", "SLCF"])
        self.assertEqual(groups[0].get("IJK"), (10.0, 10.0, 5.0))
        self.assertEqual(groups[0].get("XB"), (0.0, 5.0, 0.0, 5.0, 0.0, 2.5))
        self.assertEqual(groups[1].get("FUEL"), "METHANE")
        self.assertEqual(groups[2].get("QUANTITY"), "MASS FRACTION")
        self.assertEqual(groups[2].get("VECTOR"), True)

    def test_content_outside_groups_is_ignored(self):
        text = "some free text before\n&TIME T_END=60 /\nand after"
        groups = parse_namelist_text(text)
        self.assertEqual(len(groups), 1)
        self.assertEqual(groups[0].get("T_END"), 60.0)

    def test_doubled_single_quote_is_unescaped_on_parse_and_reescaped_on_write(self):
        groups = parse_namelist_text("&HEAD TITLE='Owner''s warehouse fire' /")
        self.assertEqual(groups[0].get("TITLE"), "Owner's warehouse fire")
        text = write_namelist_text(groups)
        self.assertIn("TITLE='Owner''s warehouse fire'", text)

    def test_unterminated_group_raises_syntax_error(self):
        with self.assertRaises(NamelistSyntaxError):
            parse_namelist_text("&MESH IJK=10,10,5, XB=0,5,0,5,0,2.5")

    def test_array_slice_syntax_is_rejected(self):
        with self.assertRaises(NamelistSyntaxError):
            parse_namelist_text("&OBST SURF_ID(1:6)='INERT' /")

    def test_slash_inside_quoted_string_does_not_terminate_group(self):
        groups = parse_namelist_text("&HEAD TITLE='50/50 mix' /")
        self.assertEqual(groups[0].get("TITLE"), "50/50 mix")

    def test_round_trip_write_then_parse_is_stable(self):
        original = [
            NamelistGroup(name="HEAD", params=(("CHID", "EIE_JOB1"), ("TITLE", "Test case"))),
            NamelistGroup(name="MESH", params=(("IJK", (10.0, 10.0, 5.0)), ("XB", (0.0, 5.0, 0.0, 5.0, 0.0, 2.5)))),
            NamelistGroup(name="TAIL", params=()),
        ]
        text = write_namelist_text(original)
        reparsed = parse_namelist_text(text)
        self.assertEqual([g.name for g in reparsed], ["HEAD", "MESH", "TAIL"])
        self.assertEqual(reparsed[0].get("CHID"), "EIE_JOB1")
        self.assertEqual(reparsed[1].get("IJK"), (10.0, 10.0, 5.0))

    def test_fds_string_doubles_quotes_and_strips_newlines(self):
        self.assertEqual(fds_string("Owner's fire"), "Owner''s fire")
        self.assertEqual(fds_string("line1\nline2\r"), "line1 line2 ")

    def test_fmt_uses_nine_significant_digits(self):
        self.assertEqual(fmt(500), "500")
        self.assertEqual(fmt(0.1), "0.1")


if __name__ == "__main__":
    unittest.main()
