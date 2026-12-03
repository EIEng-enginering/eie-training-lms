"""Hand-written parser/serializer for FDS's namelist input syntax.

FDS input files use a constrained subset of Fortran namelist:
`&GROUP KEY=value, KEY2=value2, .../` blocks, with quoted strings escaping an
embedded quote by doubling it (`''`), `.TRUE.`/`.FALSE.` booleans, and plain
or Fortran-`D`-exponent numbers. Content between/outside `&...  /` blocks
(comments, prose) is ignored.

Deliberately not a dependency on a third-party Fortran-namelist library:
calculations/fds/eie_fds is stdlib-only today (see src/lib/fds/pythonPreview.ts),
and FDS's own dialect is small enough to hand-roll -- consistent with how
this project already reverse-engineered the .sf binary slice format and
Smokeview .ssf scripting from scratch rather than trusting an external
library against a solver-specific format.

This module only tokenizes/serializes syntax. It has no concept of which
groups/keys/values are *allowed* -- see raw_validation.py for the policy and
safety layer built on top of it.
"""
from __future__ import annotations

from dataclasses import dataclass
import re


NamelistScalar = str | float | bool
NamelistValue = NamelistScalar | tuple[NamelistScalar, ...]


@dataclass(frozen=True)
class NamelistGroup:
    name: str
    params: tuple[tuple[str, NamelistValue], ...]

    def get(self, key: str) -> NamelistValue | None:
        upper = key.upper()
        for k, v in self.params:
            if k == upper:
                return v
        return None


class NamelistSyntaxError(ValueError):
    def __init__(self, message: str, *, line: int, column: int):
        super().__init__(f"line {line}, column {column}: {message}")
        self.line = line
        self.column = column


def _line_col(text: str, pos: int) -> tuple[int, int]:
    line = text.count("\n", 0, pos) + 1
    last_nl = text.rfind("\n", 0, pos)
    col = pos - last_nl
    return line, col


_BOOL_RE = re.compile(r"\.(TRUE|FALSE|T|F)\.", re.IGNORECASE)
_NUMBER_RE = re.compile(r"[+-]?(\d+\.\d*|\.\d+|\d+)([eEdD][+-]?\d+)?")


def _parse_number(raw: str) -> float:
    return float(raw.replace("d", "e").replace("D", "E"))


@dataclass(frozen=True)
class _Token:
    kind: str  # "ident" | "eq" | "comma" | "number" | "string" | "bool"
    raw: str
    pos: int
    value: object = None


def parse_namelist_text(text: str) -> list[NamelistGroup]:
    """Parse every `&GROUP ... /` block in `text`. Everything else is ignored."""
    groups: list[NamelistGroup] = []
    i = 0
    n = len(text)
    while i < n:
        amp = text.find("&", i)
        if amp == -1:
            break
        j = amp + 1
        name_start = j
        while j < n and (text[j].isalnum() or text[j] == "_"):
            j += 1
        if j == name_start:
            line, col = _line_col(text, amp)
            raise NamelistSyntaxError("'&' is not followed by a namelist group name", line=line, column=col)
        name = text[name_start:j].upper()

        body_start = j
        k = j
        in_quote = False
        while k < n:
            ch = text[k]
            if in_quote:
                if ch == "'":
                    if k + 1 < n and text[k + 1] == "'":
                        k += 2
                        continue
                    in_quote = False
                k += 1
                continue
            if ch == "'":
                in_quote = True
                k += 1
                continue
            if ch == "/":
                break
            k += 1
        if k >= n:
            line, col = _line_col(text, amp)
            raise NamelistSyntaxError(f"&{name} group is not terminated with '/'", line=line, column=col)

        body = text[body_start:k]
        params = _parse_params(body, text, body_start)
        groups.append(NamelistGroup(name=name, params=tuple(params)))
        i = k + 1
    return groups


def _tokenize(body: str, full_text: str, offset: int) -> list[_Token]:
    tokens: list[_Token] = []
    i = 0
    n = len(body)
    while i < n:
        ch = body[i]
        if ch.isspace():
            i += 1
            continue
        pos = offset + i
        if ch == "=":
            tokens.append(_Token("eq", "=", pos))
            i += 1
            continue
        if ch == ",":
            tokens.append(_Token("comma", ",", pos))
            i += 1
            continue
        if ch == "'":
            j = i + 1
            chars: list[str] = []
            closed = False
            while j < n:
                if body[j] == "'":
                    if j + 1 < n and body[j + 1] == "'":
                        chars.append("'")
                        j += 2
                        continue
                    closed = True
                    j += 1
                    break
                chars.append(body[j])
                j += 1
            if not closed:
                line, col = _line_col(full_text, pos)
                raise NamelistSyntaxError("unterminated string literal", line=line, column=col)
            tokens.append(_Token("string", body[i:j], pos, value="".join(chars)))
            i = j
            continue
        if ch == ".":
            m = _BOOL_RE.match(body, i)
            if m:
                is_true = m.group(0).upper().startswith(".T")
                tokens.append(_Token("bool", m.group(0), pos, value=is_true))
                i = m.end()
                continue
            line, col = _line_col(full_text, pos)
            raise NamelistSyntaxError(f"unexpected character {ch!r}", line=line, column=col)
        if ch.isalpha() or ch == "_":
            j = i
            while j < n and (body[j].isalnum() or body[j] == "_"):
                j += 1
            tokens.append(_Token("ident", body[i:j], pos))
            i = j
            continue
        if ch.isdigit() or ch in "+-":
            m = _NUMBER_RE.match(body, i)
            if m:
                raw = m.group(0)
                tokens.append(_Token("number", raw, pos, value=_parse_number(raw)))
                i = m.end()
                continue
            line, col = _line_col(full_text, pos)
            raise NamelistSyntaxError(f"unexpected character {ch!r}", line=line, column=col)
        if ch == "(":
            line, col = _line_col(full_text, pos)
            raise NamelistSyntaxError(
                "indexed/array-slice parameters like KEY(1:3)=... are not supported", line=line, column=col
            )
        line, col = _line_col(full_text, pos)
        raise NamelistSyntaxError(f"unexpected character {ch!r}", line=line, column=col)
    return tokens


def _is_new_key(tokens: list[_Token], idx: int) -> bool:
    return idx < len(tokens) and tokens[idx].kind == "ident" and idx + 1 < len(tokens) and tokens[idx + 1].kind == "eq"


def _parse_params(body: str, full_text: str, body_offset: int) -> list[tuple[str, object]]:
    tokens = _tokenize(body, full_text, body_offset)
    params: list[tuple[str, object]] = []
    idx = 0
    n = len(tokens)
    while idx < n:
        tok = tokens[idx]
        if tok.kind != "ident":
            line, col = _line_col(full_text, tok.pos)
            raise NamelistSyntaxError(f"expected a parameter name, found {tok.raw!r}", line=line, column=col)
        key = tok.raw.upper()
        key_pos = tok.pos
        idx += 1
        if idx >= n or tokens[idx].kind != "eq":
            pos = tokens[idx].pos if idx < n else key_pos
            line, col = _line_col(full_text, pos)
            raise NamelistSyntaxError(f"expected '=' after parameter name {key}", line=line, column=col)
        idx += 1

        values: list[object] = []
        while idx < n:
            if tokens[idx].kind == "comma":
                idx += 1
                continue
            if _is_new_key(tokens, idx):
                break
            t = tokens[idx]
            if t.kind in ("number", "string", "bool"):
                values.append(t.value)
            else:
                line, col = _line_col(full_text, t.pos)
                raise NamelistSyntaxError(f"unexpected token {t.raw!r} in value for {key}", line=line, column=col)
            idx += 1
        if not values:
            line, col = _line_col(full_text, key_pos)
            raise NamelistSyntaxError(f"parameter {key} has no value", line=line, column=col)
        params.append((key, values[0] if len(values) == 1 else tuple(values)))
    return params


def fds_string(value: str) -> str:
    """Escape a string for a Fortran character literal (single-quote doubling).

    Does not add the surrounding quotes -- callers wrap the result themselves,
    matching this module's/generator.py's existing convention.
    """
    return str(value).replace("'", "''").replace("\r", " ").replace("\n", " ")


def fmt(value: float) -> str:
    return f"{float(value):.9g}"


def _format_scalar(value) -> str:
    if isinstance(value, bool):
        return ".TRUE." if value else ".FALSE."
    if isinstance(value, str):
        return f"'{fds_string(value)}'"
    if isinstance(value, (int, float)):
        return fmt(value)
    raise TypeError(f"Unsupported namelist value type: {type(value)!r}")


def _format_value(value) -> str:
    if isinstance(value, tuple):
        return ",".join(_format_scalar(v) for v in value)
    return _format_scalar(value)


def write_namelist_text(groups: list[NamelistGroup]) -> str:
    """The trusted writer: every byte written here comes from our own
    formatting of already-parsed/validated values, never from a raw string
    dropped into the file (same discipline as generator.py's fds_string/fmt
    for the structured scenario path)."""
    lines: list[str] = []
    for group in groups:
        if not group.params:
            lines.append(f"&{group.name} /")
            continue
        parts = [f"{key}={_format_value(value)}" for key, value in group.params]
        lines.append(f"&{group.name} " + ", ".join(parts) + " /")
    return "\n".join(lines)
