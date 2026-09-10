from urllib.parse import parse_qs, urlsplit
import unittest

from eie_fds.db import _psycopg_url


class PsycopgUrlTests(unittest.TestCase):
    """Prisma's DATABASE_URL commonly carries ?schema=..., which psycopg's
    URI parser rejects outright. Caught by a live-DB smoke test against the
    real dev database (psycopg.ProgrammingError: invalid URI query
    parameter: "schema") -- this is a regression test for that fix."""

    def test_strips_schema_param_and_sets_search_path_option(self):
        url = _psycopg_url("postgresql://user:pass@localhost:5432/db?schema=public")
        self.assertNotIn("schema=", url)
        query = parse_qs(urlsplit(url).query)
        self.assertIn("search_path=public", query["options"][0])

    def test_url_without_schema_param_is_unchanged_in_shape(self):
        url = _psycopg_url("postgresql://user:pass@localhost:5432/db")
        self.assertEqual(url, "postgresql://user:pass@localhost:5432/db")

    def test_preserves_other_query_parameters(self):
        url = _psycopg_url("postgresql://user:pass@localhost:5432/db?schema=public&sslmode=require")
        self.assertIn("sslmode=require", url)
        self.assertNotIn("schema=public", url)


if __name__ == "__main__":
    unittest.main()
