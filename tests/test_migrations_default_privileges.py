"""Acceptance tests for task 275 (file side): no default write privileges for the clients.

The migration ``supabase/migrations/<version>_default_privileges.sql`` is read as text; the
database is never touched. What needs a database is checked on a local Postgres by
``tests/test_task275_default_privileges_postgres.py`` and, after ``apply_migration``, by the
validator with ``supabase/checks/default_privileges_live_check.sql``.

Pinned by the spec (and the live catalog of 2026-12-29, ``tests/fixtures/task275/``):

- ``alter default privileges [for role postgres] in schema public revoke ... on tables from
  anon, authenticated`` removing at least insert, update, delete, truncate (criterion 1, 2)
  and references, trigger (the write list of criterion 5, applied to future tables too);
- the same for sequences, removing update (``w``): the live default ACL for sequences gives
  anon ``rwU``, and criterion 1 covers every ``a/w/d/D`` in schema public;
- postgres is not a superuser and not a member of supabase_admin, so ``alter default
  privileges for role supabase_admin`` fails live (42501) and would abort the whole
  migration. It may appear only inside a ``do`` block that checks it is allowed; what
  postgres cannot change is reported by the live check, not faked;
- every public view: insert, update, delete, truncate, references, trigger revoked from
  anon and authenticated, select kept (criterion 5);
- ``revoke execute on function trace_cafe(bigint, text) from public, anon, authenticated``,
  service_role keeps execute (criterion 6);
- nothing taken from service_role or postgres, nothing granted to the clients but select
  (tables, views) or usage/select (sequences); no row changes, no transaction control, no
  object created or dropped.

The checker ``default_privileges_problems`` is exercised on mutated SQL as well, so each rule
is shown to catch the mistake it exists for.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from tests.test_migrations import FILENAME_RE, MIGRATIONS_DIR, migration_problems, normalise

ROOT = Path(__file__).resolve().parents[1]
MIGRATION_NAME = "default_privileges"
# Newest migration before this task: task 272's viewer_select_policies (applied 2026-12-28).
PREVIOUS_VERSION = "20261228231046"
LIVE = json.loads(
    (ROOT / "tests" / "fixtures" / "task275" / "live_acl_2026-12-29.json").read_text("utf-8")
)
PUBLIC_VIEWS: tuple[str, ...] = tuple(sorted(LIVE["views"]))
# Criterion 7: the 13 existing sequences in schema public (all give anon and authenticated rwU).
PUBLIC_SEQUENCES: tuple[str, ...] = tuple(sorted(LIVE["sequences"]))
SEQUENCE_CLIENT_PRIVS = frozenset({"usage", "select", "update"})
CLIENT_ROLES = frozenset({"anon", "authenticated"})
TABLE_WRITES = frozenset({"insert", "update", "delete", "truncate", "references", "trigger"})
SEQUENCE_WRITES = frozenset({"update"})
FUNCTION_SIG = "trace_cafe(bigint, text)"
CODEBASE = ROOT / "factory" / "CODEBASE.md"

_IDENT = r"[a-z_][a-z0-9_]*"


# ---------------------------------------------------------------------------
# Parsing (over ``normalise``d SQL: lower case, no comments, no ``public.``).
# ---------------------------------------------------------------------------

_DOLLAR = re.compile(r"\$([a-z_0-9]*)\$")


def split_statements(sql: str) -> list[str]:
    """Split normalised SQL on top-level semicolons, keeping ``$tag$ ... $tag$`` bodies whole."""
    text = normalise(sql)
    out: list[str] = []
    start = i = 0
    in_quote = False
    while i < len(text):
        ch = text[i]
        if in_quote:
            if ch == "'":
                in_quote = False
            i += 1
            continue
        if ch == "'":
            in_quote = True
            i += 1
            continue
        if ch == "$" and (m := _DOLLAR.match(text, i)):
            end = text.find(m.group(0), m.end())
            i = len(text) if end < 0 else end + len(m.group(0))
            continue
        if ch == ";":
            out.append(text[start:i].strip())
            start = i + 1
        i += 1
    out.append(text[start:].strip())
    return [s for s in out if s]


def _names(text: str) -> list[str]:
    return [n.strip() for n in text.split(",") if n.strip()]


def _privs(text: str) -> set[str]:
    text = text.strip()
    if re.fullmatch(r"all(?: privileges)?", text):
        return {"all"}
    return {p.strip() for p in text.split(",") if p.strip()}


def _covers(privs: set[str], wanted: frozenset[str]) -> bool:
    return "all" in privs or wanted <= privs


_ADP = re.compile(
    r"^alter default privileges(?P<for> for (?:role|user) (?P<owners>[a-z_, ]+?))?"
    r"(?: in schema (?P<schemas>[a-z_, ]+?))?"
    r" (?P<action>grant|revoke) (?P<grant_option>grant option for )?(?P<privs>.+?)"
    r" on (?P<kind>tables|sequences|functions|routines|types|schemas)"
    r" (?:from|to) (?P<roles>[a-z_, ]+?)(?: cascade| restrict| with grant option)?$"
)
_REVOKE = re.compile(
    rf"^revoke (?P<privs>.+?) on (?:table |view )?(?P<objs>{_IDENT}(?:, {_IDENT})*)"
    r" from (?P<roles>[a-z_, ]+?)(?: cascade| restrict)?$"
)
_REVOKE_SEQ = re.compile(
    rf"^revoke (?P<privs>.+?) on sequence (?P<objs>{_IDENT}(?:, {_IDENT})*)"
    r" from (?P<roles>[a-z_, ]+?)(?: cascade| restrict)?$"
)
_ALL_SEQ = re.compile(
    r"^(?P<action>revoke|grant) (?P<privs>.+?) on all sequences in schema (?P<schemas>[a-z_, ]+?)"
    r" (?:from|to) (?P<roles>[a-z_, ]+?)(?: cascade| restrict| with grant option)?$"
)
_GRANT_SEQ = re.compile(
    rf"^grant (?P<privs>.+?) on sequence (?P<objs>{_IDENT}(?:, {_IDENT})*)"
    r" to (?P<roles>[a-z_, ]+?)(?: with grant option)?$"
)
_GRANT = re.compile(
    rf"^grant (?P<privs>.+?) on (?:table |view )?(?P<objs>{_IDENT}(?:, {_IDENT})*)"
    r" to (?P<roles>[a-z_, ]+?)(?P<option> with grant option)?$"
)
_REVOKE_FN = re.compile(
    r"^revoke (?P<privs>execute|all(?: privileges)?) on function (?P<sig>.+?)"
    r" from (?P<roles>[a-z_, ]+?)(?: cascade| restrict)?$"
)
_GRANT_FN = re.compile(r"^grant execute on function (?P<sig>.+?) to (?P<roles>[a-z_, ]+?)$")
_DO = re.compile(r"^do (?:language plpgsql )?\$")


def _sig(text: str) -> str:
    """``trace_cafe(p_cafe_id bigint, p_attribute text default null)`` -> canonical form."""
    m = re.fullmatch(rf"({_IDENT}) ?\((.*)\)", text.strip())
    if m is None:
        return text.strip()
    types = []
    for arg in _names(re.sub(r"\bdefault\b[^,]*", "", m.group(2))):
        words = [w for w in arg.split() if w not in ("in", "inout", "variadic")]
        types.append(words[-1] if words else "")
    return f"{m.group(1)}({', '.join(types)})"


def default_privileges_problems(sql: str) -> list[str]:
    """Every rule of task 275 the SQL breaks; an empty list means it is clean."""
    problems: list[str] = []
    stmts = split_statements(sql)
    tables_revoked: set[str] = set()
    sequences_revoked: set[str] = set()
    views_revoked: dict[str, set[str]] = {}
    views_select_regranted: set[str] = set()
    view_revoke_all_at: dict[str, int] = {}
    fn_revoked: set[str] = set()
    dynamic_view_block = False
    existing_seq_revoked: dict[str, set[str]] = {}
    all_seq_revoked: set[str] = set()
    dynamic_seq_block = False

    for i, stmt in enumerate(stmts):
        if re.match(r"^(insert|update|delete|merge|copy|truncate)\b", stmt) or re.search(
            r"\b(insert into|delete from)\b", stmt
        ):
            problems.append(f"data change: {stmt[:80]}")
            continue
        if re.match(r"^(begin|commit|rollback|start transaction|end|savepoint)\b", stmt):
            problems.append(f"transaction control in a migration: {stmt[:40]}")
            continue
        if re.match(r"^(set|reset) (local )?role\b", stmt) or re.match(
            r"^set session authorization\b", stmt
        ):
            problems.append(f"role switch in a migration: {stmt[:60]}")
            continue
        if _DO.match(stmt):
            body = stmt
            if re.search(r"\bfor (?:role|user) supabase_admin\b", body) and not re.search(
                r"pg_has_role|rolsuper|exception when|insufficient_privilege", body
            ):
                problems.append(
                    "do block alters supabase_admin defaults without checking it is allowed"
                )
            if re.search(r"\b(service_role|postgres)\b", body) and re.search(
                r"revoke[^;']*from[^;']*\b(service_role|postgres)\b", body
            ):
                problems.append("do block revokes from service_role or postgres")
            if re.search(r"\brevoke\b", body) and re.search(
                r"\b(pg_views|information_schema\.views)\b|relkind\s*(?:=|in)\s*\(?'v'", body
            ):
                dynamic_view_block = True
            if re.search(r"\brevoke\b", body) and re.search(
                r"\b(pg_sequences|information_schema\.sequences)\b|relkind\s*(?:=|in)\s*\(?'s'",
                body,
            ):
                dynamic_seq_block = True
            if re.search(r"\b(delete from|insert into|drop (table|view|function))\b", body):
                problems.append("do block changes data or drops objects")
            continue
        if re.match(r"^(create|alter|drop) (table|view|function|index|schema|role|policy)\b", stmt):
            problems.append(f"schema change out of scope: {stmt[:80]}")
            continue
        if re.match(r"^(alter table|alter role|grant [a-z_]+ to [a-z_]+$)", stmt):
            problems.append(f"out of scope: {stmt[:80]}")
            continue

        if m := _ADP.match(stmt):
            owners = _names(m.group("owners") or "postgres")
            schemas = _names(m.group("schemas") or "")
            roles = set(_names(m.group("roles")))
            privs = _privs(m.group("privs"))
            kind = m.group("kind")
            if "supabase_admin" in owners:
                problems.append(
                    "alter default privileges for role supabase_admin outside a guarded do block"
                    " (postgres is not a member: 42501 aborts the migration)"
                )
                continue
            if owners != ["postgres"]:
                problems.append(f"default privileges for unexpected role(s) {owners}")
            if schemas != ["public"]:
                problems.append(f"default privileges not scoped to schema public: {schemas}")
            if roles & {"service_role", "postgres"}:
                problems.append(f"default privileges change for {sorted(roles)}")
                continue
            if m.group("action") == "grant":
                allowed = {"tables": {"select"}, "sequences": {"usage", "select"}}.get(kind, set())
                if not privs <= allowed or m.group("grant_option"):
                    problems.append(f"default grant of {sorted(privs)} on {kind}")
                continue
            if m.group("grant_option"):
                continue
            if kind == "tables":
                if "all" in privs:
                    tables_revoked.update({"all", *TABLE_WRITES})
                else:
                    tables_revoked.update(privs)
                if not CLIENT_ROLES <= roles:
                    problems.append("tables default revoke does not name anon and authenticated")
            elif kind == "sequences":
                sequences_revoked.update({"all", "update"} if "all" in privs else privs)
                if not CLIENT_ROLES <= roles:
                    problems.append("sequences default revoke does not name anon and authenticated")
            continue
        if m := _ALL_SEQ.match(stmt):
            roles = set(_names(m.group("roles")))
            privs = _privs(m.group("privs"))
            if _names(m.group("schemas")) != ["public"]:
                problems.append(f"sequences revoke not scoped to schema public: {stmt[:80]}")
            if m.group("action") == "grant":
                if roles & CLIENT_ROLES or "public" in roles:
                    problems.append(f"grant on sequences to the clients: {stmt[:80]}")
                continue
            if roles & {"service_role", "postgres", "public"}:
                problems.append(f"revoke on sequences from {sorted(roles)}")
                continue
            if CLIENT_ROLES <= roles:
                all_seq_revoked.update(SEQUENCE_CLIENT_PRIVS if "all" in privs else privs)
            else:
                problems.append("sequences revoke does not name anon and authenticated")
            continue
        if m := _REVOKE_SEQ.match(stmt):
            roles = set(_names(m.group("roles")))
            privs = _privs(m.group("privs"))
            if roles & {"service_role", "postgres", "public"}:
                problems.append(f"revoke on sequences from {sorted(roles)}")
                continue
            for obj in _names(m.group("objs")):
                if obj not in PUBLIC_SEQUENCES:
                    problems.append(f"revoke on {obj}, which is not a public sequence")
                elif CLIENT_ROLES <= roles:
                    existing_seq_revoked.setdefault(obj, set()).update(
                        SEQUENCE_CLIENT_PRIVS if "all" in privs else privs
                    )
                else:
                    problems.append(f"{obj}: revoke does not name anon and authenticated")
            continue
        if m := _GRANT_SEQ.match(stmt):
            roles = set(_names(m.group("roles")))
            if roles & CLIENT_ROLES or "public" in roles:
                problems.append(f"grant on sequences to the clients: {stmt[:80]}")
            continue
        if m := _REVOKE_FN.match(stmt):
            roles = set(_names(m.group("roles")))
            if roles & {"service_role", "postgres"}:
                problems.append(
                    f"revokes execute from {sorted(roles & {'service_role', 'postgres'})}"
                )
            if _sig(m.group("sig")) == FUNCTION_SIG:
                fn_revoked.update(roles)
            else:
                problems.append(f"revoke on another function: {m.group('sig')}")
            continue
        if m := _GRANT_FN.match(stmt):
            roles = set(_names(m.group("roles")))
            if roles != {"service_role"}:
                problems.append(f"grant execute to {sorted(roles)}")
            continue
        if m := _REVOKE.match(stmt):
            roles = set(_names(m.group("roles")))
            if roles & {"service_role", "postgres", "public"}:
                problems.append(f"revoke from {sorted(roles)}: {stmt[:80]}")
                continue
            privs = _privs(m.group("privs"))
            if "select" in privs:
                problems.append(f"revokes select: {stmt[:80]}")
            for obj in _names(m.group("objs")):
                if obj not in PUBLIC_VIEWS:
                    problems.append(f"revoke on {obj}, which is not a public view")
                    continue
                if CLIENT_ROLES <= roles:
                    views_revoked.setdefault(obj, set()).update(
                        TABLE_WRITES if "all" in privs else privs
                    )
                    if "all" in privs:
                        view_revoke_all_at[obj] = i
                else:
                    problems.append(f"{obj}: revoke does not name anon and authenticated")
            continue
        if m := _GRANT.match(stmt):
            roles = set(_names(m.group("roles")))
            privs = _privs(m.group("privs"))
            if not roles <= CLIENT_ROLES or privs != {"select"} or m.group("option"):
                problems.append(f"grant other than select to the clients: {stmt[:80]}")
                continue
            for obj in _names(m.group("objs")):
                if obj not in PUBLIC_VIEWS:
                    problems.append(f"grant on {obj}, which is not a public view")
                elif CLIENT_ROLES <= roles:
                    views_select_regranted.add(obj)
            continue
        problems.append(f"unexpected statement: {stmt[:80]}")

    if not TABLE_WRITES <= tables_revoked:
        problems.append(
            "tables default revoke missing "
            f"{sorted(TABLE_WRITES - tables_revoked)} for anon, authenticated"
        )
    if not SEQUENCE_WRITES <= sequences_revoked:
        problems.append("sequences default revoke missing update for anon, authenticated")
    if not dynamic_seq_block and not SEQUENCE_CLIENT_PRIVS <= all_seq_revoked:
        for seq in PUBLIC_SEQUENCES:
            got = existing_seq_revoked.get(seq, set()) | all_seq_revoked
            if not SEQUENCE_CLIENT_PRIVS <= got:
                problems.append(
                    f"{seq}: existing sequence keeps {sorted(SEQUENCE_CLIENT_PRIVS - got)}"
                    " for anon, authenticated"
                )
    if not dynamic_view_block:
        for view in PUBLIC_VIEWS:
            got = views_revoked.get(view, set())
            if not TABLE_WRITES <= got:
                problems.append(f"{view}: view revoke missing {sorted(TABLE_WRITES - got)}")
    for view in view_revoke_all_at:
        if view not in views_select_regranted:
            problems.append(f"{view}: revoke all without granting select back")
    if not {"public", "anon", "authenticated"} <= fn_revoked:
        problems.append(
            f"trace_cafe execute not revoked from "
            f"{sorted({'public', 'anon', 'authenticated'} - fn_revoked)}"
        )
    return problems


# ---------------------------------------------------------------------------
# The committed file.
# ---------------------------------------------------------------------------


def _files() -> list[Path]:
    return sorted(MIGRATIONS_DIR.glob(f"*_{MIGRATION_NAME}.sql"))


def _sql() -> str:
    files = _files()
    assert len(files) == 1, (
        f"expected exactly one supabase/migrations/*_{MIGRATION_NAME}.sql, "
        f"found {[p.name for p in files]}"
    )
    return files[0].read_text(encoding="utf-8")


def test_task275_criterion_3_migration_committed_with_version() -> None:
    files = _files()
    assert len(files) == 1, f"found {[p.name for p in files]}"
    match = FILENAME_RE.match(files[0].name)
    assert match is not None, files[0].name
    assert match.group(2) == MIGRATION_NAME
    assert match.group(1) > PREVIOUS_VERSION, "version must be the one apply_migration assigns"


def test_task275_criterion_3_is_the_newest_migration() -> None:
    name = _files()[0].name if _files() else ""
    assert name, f"no *_{MIGRATION_NAME}.sql"
    # Task 372's ``*_creator_handles_unique.sql`` (creator indexes, link function) comes after.
    # So does task 374's ``*_creator_candidates.sql`` (the service-only candidates table).
    # And task 467's ``*_places_build_tables.sql`` (service-only places tables).
    # And task 473's ``*_places_publish.sql`` (service-only function).
    later = (
        "_creator_handles_unique.sql",
        "_creator_candidates.sql",
        "_places_build_tables.sql",
        "_places_publish.sql",
        # Task 511: the service-only cafe_match_holds table.
        "_cafe_match_holds.sql",
        # Task 476: the service-only places_cutover_* snapshot tables.
        "_places_cutover_snapshot.sql",
    )
    others = [
        p.name
        for p in MIGRATIONS_DIR.glob("*.sql")
        if p.name != name and not p.name.endswith(later)
    ]
    assert all(o[:14] < name[:14] for o in others), others


def test_task275_criterion_4_migration_checker_stays_clean() -> None:
    _sql()
    assert migration_problems(MIGRATIONS_DIR) == []


def test_task275_all_criteria_file_breaks_no_rule() -> None:
    assert default_privileges_problems(_sql()) == []


def _adp(kind: str) -> list[re.Match[str]]:
    return [
        m
        for s in split_statements(_sql())
        if (m := _ADP.match(s)) and m.group("kind") == kind and m.group("action") == "revoke"
    ]


def test_task275_criterion_1_tables_default_revokes_writes_for_postgres_in_public() -> None:
    found = _adp("tables")
    assert found, "no `alter default privileges ... in schema public revoke ... on tables`"
    privs: set[str] = set()
    for m in found:
        assert _names(m.group("owners") or "postgres") == ["postgres"], m.group(0)
        assert _names(m.group("schemas") or "") == ["public"], m.group(0)
        assert CLIENT_ROLES <= set(_names(m.group("roles"))), m.group(0)
        privs |= _privs(m.group("privs"))
    assert _covers(privs, frozenset({"insert", "update", "delete", "truncate"})), privs


def test_task275_criterion_2_tables_default_also_revokes_references_and_trigger() -> None:
    # Criterion 5 counts REFERENCES and TRIGGER as write privileges; a future table must not
    # get them either (anon could add a trigger, or a foreign key that blocks deletes).
    privs: set[str] = set()
    for m in _adp("tables"):
        privs |= _privs(m.group("privs"))
    assert _covers(privs, frozenset({"references", "trigger"})), privs


def test_task275_criterion_1_sequences_default_revokes_update() -> None:
    # Live: postgres's default ACL for sequences in public gives anon rwU; `w` is in a/w/d/D.
    found = _adp("sequences")
    assert found, "no `alter default privileges ... in schema public revoke ... on sequences`"
    privs: set[str] = set()
    for m in found:
        assert _names(m.group("owners") or "postgres") == ["postgres"], m.group(0)
        assert _names(m.group("schemas") or "") == ["public"], m.group(0)
        assert CLIENT_ROLES <= set(_names(m.group("roles"))), m.group(0)
        privs |= _privs(m.group("privs"))
    assert _covers(privs, SEQUENCE_WRITES), privs


def test_task275_criterion_1_supabase_admin_not_altered_unguarded() -> None:
    """postgres is not a member of supabase_admin (live, 2026-12-29): such a statement fails."""
    for stmt in split_statements(_sql()):
        if _DO.match(stmt):
            continue
        assert not re.search(r"\bfor (?:role|user) supabase_admin\b", stmt), stmt


def test_task275_spec_service_role_and_postgres_defaults_untouched() -> None:
    for stmt in split_statements(_sql()):
        if m := _ADP.match(stmt):
            assert not set(_names(m.group("roles"))) & {"service_role", "postgres"}, stmt


@pytest.mark.parametrize("view", PUBLIC_VIEWS)
def test_task275_criterion_5_every_public_view_loses_client_writes(view: str) -> None:
    stmts = split_statements(_sql())
    if any(
        _DO.match(s)
        and re.search(r"\brevoke\b", s)
        and re.search(r"\b(pg_views|information_schema\.views|relkind)\b", s)
        for s in stmts
    ):
        pytest.skip("views are revoked by a catalog loop; the Postgres suite checks it")
    privs: set[str] = set()
    for s in stmts:
        m = _REVOKE.match(s)
        if m and view in _names(m.group("objs")):
            assert CLIENT_ROLES <= set(_names(m.group("roles"))), s
            privs |= _privs(m.group("privs"))
    assert _covers(privs, TABLE_WRITES), f"{view}: revoked {sorted(privs)}"


def test_task275_criterion_5_select_on_views_kept() -> None:
    for s in split_statements(_sql()):
        m = _REVOKE.match(s)
        if m and set(_names(m.group("objs"))) & set(PUBLIC_VIEWS):
            privs = _privs(m.group("privs"))
            assert "select" not in privs, s
            if "all" in privs:
                assert any(
                    (g := _GRANT.match(t))
                    and _privs(g.group("privs")) == {"select"}
                    and set(_names(m.group("objs"))) <= set(_names(g.group("objs")))
                    for t in split_statements(_sql())
                ), f"revoke all without grant select back: {s}"


def test_task275_criterion_6_trace_cafe_execute_revoked_from_clients_and_public() -> None:
    roles: set[str] = set()
    for s in split_statements(_sql()):
        if (m := _REVOKE_FN.match(s)) and _sig(m.group("sig")) == FUNCTION_SIG:
            roles |= set(_names(m.group("roles")))
    assert {"public", "anon", "authenticated"} <= roles, roles
    assert "service_role" not in roles


def _existing_sequence_revokes() -> tuple[set[str], dict[str, set[str]]]:
    in_schema: set[str] = set()
    per_seq: dict[str, set[str]] = {}
    for s in split_statements(_sql()):
        if (m := _ALL_SEQ.match(s)) and m.group("action") == "revoke":
            assert _names(m.group("schemas")) == ["public"], s
            assert CLIENT_ROLES <= set(_names(m.group("roles"))), s
            in_schema |= _privs(m.group("privs"))
        if m := _REVOKE_SEQ.match(s):
            assert CLIENT_ROLES <= set(_names(m.group("roles"))), s
            for q in _names(m.group("objs")):
                per_seq.setdefault(q, set()).update(_privs(m.group("privs")))
    return in_schema, per_seq


def test_task275_criterion_7_existing_sequences_revoked_from_clients() -> None:
    in_schema, per_seq = _existing_sequence_revokes()
    if any(
        _DO.match(s)
        and re.search(r"\brevoke\b", s)
        and re.search(r"pg_sequences|information_schema\.sequences|relkind\s*(?:=|in)\s*\(?'s'", s)
        for s in split_statements(_sql())
    ):
        pytest.skip("sequences are revoked by a catalog loop; the Postgres suite checks it")
    assert in_schema or per_seq, (
        "no `revoke ... on all sequences in schema public` or `revoke ... on sequence <name>`"
        " from anon, authenticated"
    )
    if _covers(in_schema, SEQUENCE_CLIENT_PRIVS):
        return
    for seq in PUBLIC_SEQUENCES:
        got = in_schema | per_seq.get(seq, set())
        assert _covers(got, SEQUENCE_CLIENT_PRIVS), f"{seq}: revoked only {sorted(got)}"


def test_task275_criterion_7_sequences_not_granted_back_and_service_role_untouched() -> None:
    for s in split_statements(_sql()):
        for rx in (_ALL_SEQ, _REVOKE_SEQ, _GRANT_SEQ):
            if m := rx.match(s):
                roles = set(_names(m.group("roles")))
                if s.startswith("grant"):
                    assert not roles & (CLIENT_ROLES | {"public"}), s
                else:
                    assert not roles & {"service_role", "postgres"}, s


def test_task275_criterion_7_fixture_lists_the_13_live_sequences() -> None:
    assert len(PUBLIC_SEQUENCES) == 13
    assert "cafes_id_seq" in PUBLIC_SEQUENCES and "factory_runs_id_seq" in PUBLIC_SEQUENCES


def test_task275_criterion_6_service_role_keeps_execute() -> None:
    for s in split_statements(_sql()):
        if m := _REVOKE_FN.match(s):
            assert "service_role" not in _names(m.group("roles")), s
        if m := _GRANT_FN.match(s):
            assert set(_names(m.group("roles"))) == {"service_role"}, s


def test_task275_spec_no_data_changes_or_transaction_control() -> None:
    for s in split_statements(_sql()):
        assert not re.match(r"^(insert|update|delete|merge|copy|truncate)\b", s), s
        assert not re.search(r"\b(insert into|delete from)\b", s), s
        assert not re.match(r"^(begin|commit|rollback)\b", s), s


def test_task275_spec_codebase_no_longer_says_new_tables_get_all() -> None:
    text = CODEBASE.read_text(encoding="utf-8")
    assert "Tables created later\nstill get Supabase's default grant of ALL" not in text
    assert "still get Supabase's default grant of ALL" not in text.replace("\n", " "), (
        "CODEBASE.md section 7 must describe the new default privileges"
    )
    assert "default_privileges" in text, "CODEBASE.md must name the task 275 migration"


# ---------------------------------------------------------------------------
# The checker itself, on a reference SQL and on mutations of it (passes today).
# ---------------------------------------------------------------------------

_VIEWS = ", ".join(f"public.{v}" for v in PUBLIC_VIEWS)
REFERENCE_SQL = (
    "-- Task 275. Words in comments are ignored: truncate, delete from, for role supabase_admin.\n"
    "alter default privileges for role postgres in schema public\n"
    "    revoke insert, update, delete, truncate, references, trigger on tables\n"
    "    from anon, authenticated;\n"
    "alter default privileges for role postgres in schema public\n"
    "    revoke update on sequences from anon, authenticated;\n"
    "revoke all on all sequences in schema public from anon, authenticated;\n"
    f"revoke insert, update, delete, truncate, references, trigger on {_VIEWS}\n"
    "    from anon, authenticated;\n"
    "revoke execute on function public.trace_cafe(bigint, text) from public, anon, authenticated;\n"
    "grant execute on function public.trace_cafe(bigint, text) to service_role;\n"
)
GUARDED_ADMIN_BLOCK = (
    "do $$\nbegin\n"
    "  if pg_has_role(current_user, 'supabase_admin', 'MEMBER') then\n"
    "    alter default privileges for role supabase_admin in schema public\n"
    "      revoke all on tables from anon, authenticated;\n"
    "  else\n"
    "    raise notice 'supabase_admin default privileges left; postgres is not a member';\n"
    "  end if;\nend $$;\n"
)


def test_task275_checker_accepts_reference_sql() -> None:
    assert default_privileges_problems(REFERENCE_SQL) == []


def test_task275_checker_accepts_upper_case_and_quoted_identifiers() -> None:
    sql = REFERENCE_SQL.upper().replace(
        "PUBLIC.CAFE_FIELD_PROVENANCE", 'PUBLIC."cafe_field_provenance"'
    )
    assert default_privileges_problems(sql) == []


def test_task275_checker_accepts_revoke_all_with_select_granted_back() -> None:
    sql = (
        "alter default privileges in schema public revoke all on tables from anon, authenticated;\n"
        "alter default privileges in schema public grant select on tables to anon, authenticated;\n"
        "alter default privileges in schema public revoke all on sequences"
        " from authenticated, anon;\n"
        "alter default privileges in schema public grant usage, select on sequences"
        " to anon, authenticated;\n"
        f"revoke all on {_VIEWS} from anon, authenticated;\n"
        f"grant select on {_VIEWS} to anon, authenticated;\n"
        + "".join(
            f"revoke all on sequence public.{q} from anon, authenticated;\n"
            for q in PUBLIC_SEQUENCES
        )
        + "revoke all on function trace_cafe(p_cafe_id bigint, p_attribute text default null)"
        " from public, anon, authenticated;\n"
    )
    assert default_privileges_problems(sql) == []


def test_task275_checker_accepts_guarded_supabase_admin_block() -> None:
    assert default_privileges_problems(REFERENCE_SQL + GUARDED_ADMIN_BLOCK) == []


def test_task275_checker_accepts_catalog_loop_for_views() -> None:
    loop = (
        "do $$\ndeclare v record;\nbegin\n"
        "  for v in select viewname from pg_views where schemaname = 'public' loop\n"
        "    execute format('revoke insert, update, delete, truncate, references, trigger"
        " on public.%I from anon, authenticated', v.viewname);\n"
        "  end loop;\nend $$;\n"
    )
    sql = REFERENCE_SQL.replace(
        f"revoke insert, update, delete, truncate, references, trigger on {_VIEWS}\n"
        "    from anon, authenticated;\n",
        loop,
    )
    assert default_privileges_problems(sql) == []


_MUTATIONS: list[tuple[str, str, str, str]] = [
    (
        "tables_no_truncate",
        "revoke insert, update, delete, truncate, references, trigger on tables",
        "revoke insert, update, delete on tables",
        "tables default revoke missing",
    ),
    (
        "tables_no_trigger",
        "revoke insert, update, delete, truncate, references, trigger on tables",
        "revoke insert, update, delete, truncate on tables",
        "tables default revoke missing",
    ),
    (
        "tables_anon_only",
        "on tables\n    from anon, authenticated;",
        "on tables\n    from anon;",
        "does not name anon and authenticated",
    ),
    (
        "tables_no_schema",
        "for role postgres in schema public\n    revoke insert",
        "for role postgres\n    revoke insert",
        "not scoped to schema public",
    ),
    (
        "tables_wrong_owner",
        "for role postgres in schema public\n    revoke insert",
        "for role authenticator in schema public\n    revoke insert",
        "unexpected role",
    ),
    (
        "unguarded_supabase_admin",
        "for role postgres in schema public\n    revoke update on sequences",
        "for role supabase_admin in schema public\n    revoke update on sequences",
        "supabase_admin",
    ),
    (
        "sequences_missing",
        "alter default privileges for role postgres in schema public\n"
        "    revoke update on sequences from anon, authenticated;\n",
        "",
        "sequences default revoke missing",
    ),
    (
        "sequences_usage_only",
        "revoke update on sequences",
        "revoke usage on sequences",
        "sequences default revoke missing",
    ),
    (
        "view_missing_references",
        "truncate, references, trigger on public.attribute",
        "truncate, trigger on public.attribute",
        "view revoke missing",
    ),
    (
        "view_revoke_select",
        "revoke insert, update, delete, truncate, references, trigger on public.attribute",
        "revoke select, insert, update, delete, truncate, references, trigger on public.attribute",
        "revokes select",
    ),
    (
        "existing_sequences_missing",
        "revoke all on all sequences in schema public from anon, authenticated;\n",
        "",
        "existing sequence keeps",
    ),
    (
        "existing_sequences_update_only",
        "revoke all on all sequences in schema public",
        "revoke update on all sequences in schema public",
        "existing sequence keeps",
    ),
    (
        "existing_sequences_anon_only",
        "revoke all on all sequences in schema public from anon, authenticated;",
        "revoke all on all sequences in schema public from anon;",
        "does not name anon and authenticated",
    ),
    (
        "existing_sequences_other_schema",
        "on all sequences in schema public",
        "on all sequences in schema extensions",
        "not scoped to schema public",
    ),
    (
        "existing_sequences_from_service_role",
        "revoke all on all sequences in schema public from anon, authenticated;",
        "revoke all on all sequences in schema public from anon, authenticated, service_role;",
        "revoke on sequences from",
    ),
    (
        "fn_public_kept",
        "from public, anon, authenticated;",
        "from anon, authenticated;",
        "trace_cafe execute not revoked",
    ),
    (
        "fn_from_service_role",
        "from public, anon, authenticated;",
        "from public, anon, authenticated, service_role;",
        "revokes execute from",
    ),
    (
        "fn_granted_to_anon",
        "to service_role;",
        "to service_role, anon;",
        "grant execute to",
    ),
    (
        "fn_wrong_signature",
        "trace_cafe(bigint, text) from",
        "trace_cafe(bigint) from",
        "another function",
    ),
]


def _mutate(old: str, new: str) -> str:
    assert old in REFERENCE_SQL, old
    return REFERENCE_SQL.replace(old, new, 1)


@pytest.mark.parametrize(
    ("label", "old", "new", "expect"), _MUTATIONS, ids=[m[0] for m in _MUTATIONS]
)
def test_task275_checker_rejects_mutation(label: str, old: str, new: str, expect: str) -> None:
    problems = default_privileges_problems(_mutate(old, new))
    assert any(expect in p for p in problems), (label, problems)


@pytest.mark.parametrize(
    ("label", "extra", "expect"),
    [
        (
            "default_from_service_role",
            "alter default privileges in schema public revoke all on tables from service_role;",
            "default privileges change",
        ),
        (
            "default_grant_insert",
            "alter default privileges in schema public grant insert on tables to anon;",
            "default grant",
        ),
        ("grant_insert_view", "grant insert on attribute_evidence to anon;", "other than select"),
        ("revoke_base_table", "revoke all on cafes from anon, authenticated;", "not a public view"),
        ("revoke_from_public_view", "revoke all on factory_run_facts from public;", "revoke from"),
        ("data_delete", "delete from cafes where false;", "data change"),
        ("data_truncate", "truncate harvest_requests;", "data change"),
        ("commit", "commit;", "transaction control"),
        (
            "grant_usage_all_sequences",
            "grant usage on all sequences in schema public to anon;",
            "grant on sequences to the clients",
        ),
        (
            "grant_usage_sequence",
            "grant usage on sequence cafes_id_seq to authenticated;",
            "grant on sequences",
        ),
        (
            "revoke_unknown_sequence",
            "revoke all on sequence cafe_id_seq from anon, authenticated;",
            "not a public sequence",
        ),
        ("set_role", "set role supabase_admin;", "role switch"),
        ("create_view", "create view v as select 1;", "schema change"),
        ("alter_role", "alter role anon set statement_timeout = 0;", "schema change"),
        ("grant_membership", "grant supabase_admin to postgres;", "out of scope"),
        (
            "unguarded_do_admin",
            "do $$ begin alter default privileges for role supabase_admin in schema public"
            " revoke all on tables from anon; end $$;",
            "without checking",
        ),
    ],
    ids=lambda v: v if isinstance(v, str) and " " not in v else None,
)
def test_task275_checker_rejects_extra_statement(label: str, extra: str, expect: str) -> None:
    problems = default_privileges_problems(REFERENCE_SQL + extra + "\n")
    assert any(expect in p for p in problems), (label, problems)


def test_task275_checker_rejects_view_revoke_all_without_select_back() -> None:
    # The reference revokes all views in one statement; split one out to test it alone.
    sql = (
        REFERENCE_SQL.replace(
            f"on {_VIEWS}",
            f"on {', '.join(f'public.{v}' for v in PUBLIC_VIEWS[1:])}",
        )
        + f"revoke all on public.{PUBLIC_VIEWS[0]} from anon, authenticated;\n"
    )
    problems = default_privileges_problems(sql)
    assert any("without granting select back" in p for p in problems), problems


@pytest.mark.parametrize("sql", ["", "   \n\t", "-- only a comment\n"])
def test_task275_checker_rejects_empty_and_whitespace_sql(sql: str) -> None:
    problems = default_privileges_problems(sql)
    assert any("existing sequence keeps" in p for p in problems)
    assert any("tables default revoke missing" in p for p in problems)
    assert any("trace_cafe execute not revoked" in p for p in problems)


def test_task275_checker_rejects_zero_width_in_view_name() -> None:
    sql = REFERENCE_SQL.replace("public.attribute_evidence", "public.attribute\u200b_evidence", 1)
    assert default_privileges_problems(sql), "a zero-width character must not pass as the view"


def test_task275_splitter_keeps_dollar_quoted_bodies_whole() -> None:
    stmts = split_statements("select 1; do $x$ begin perform 1; perform 2; end $x$; select 'a;b';")
    assert stmts == ["select 1", "do $x$ begin perform 1; perform 2; end $x$", "select 'a;b'"]


def test_task275_sweep_fixture_views_match_live_count() -> None:
    # 10 views in schema public on 2026-12-29 (pg_class relkind 'v'), all owned by postgres.
    assert len(PUBLIC_VIEWS) == 10
    assert {"attribute_evidence", "cafe_field_provenance"} <= set(PUBLIC_VIEWS)
    for acl in LIVE["views"].values():
        assert "anon=arwdDxtm/postgres" in acl


def test_task275_checker_rejects_per_sequence_revoke_missing_one() -> None:
    per_seq = "".join(
        f"revoke usage, select, update on sequence public.{q} from anon, authenticated;\n"
        for q in PUBLIC_SEQUENCES[1:]
    )
    sql = REFERENCE_SQL.replace(
        "revoke all on all sequences in schema public from anon, authenticated;\n", per_seq
    )
    problems = default_privileges_problems(sql)
    assert [p for p in problems if "existing sequence keeps" in p] == [
        f"{PUBLIC_SEQUENCES[0]}: existing sequence keeps ['select', 'update', 'usage']"
        " for anon, authenticated"
    ], problems
    full = sql + f"revoke all on sequence {PUBLIC_SEQUENCES[0]} from anon, authenticated;\n"
    assert default_privileges_problems(full) == []


def test_task275_checker_accepts_catalog_loop_for_sequences() -> None:
    loop = (
        "do $$\ndeclare q record;\nbegin\n"
        "  for q in select c.relname from pg_class c where c.relkind = 'S'"
        " and c.relnamespace = 'public'::regnamespace loop\n"
        "    execute format('revoke all on sequence public.%I from anon, authenticated',"
        " q.relname);\n"
        "  end loop;\nend $$;\n"
    )
    sql = REFERENCE_SQL.replace(
        "revoke all on all sequences in schema public from anon, authenticated;\n", loop
    )
    assert default_privileges_problems(sql) == []
