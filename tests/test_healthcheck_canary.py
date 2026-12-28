"""Acceptance tests for task 271: detect a publishable key without relying on 0 cafes.

Once anon can read ``cafes`` (the select-policy migration that follows this task),
"0 cafes means the wrong key" stops working. Two independent signals replace it,
and either one fails the check:

1. a service-only canary: ``run_healthcheck`` also counts ``cafe_sources`` (RLS on,
   no policy, 10,316 rows on 2026-12-28), and a count of 0 adds ``WRONG_KEY_PROBLEM``;
2. the key's shape: the ``healthcheck`` step fails when ``key_role(key) == "anon"``
   or the key starts with ``sb_publishable_``.

Public interfaces used: ``pipeline.healthcheck`` (``run_healthcheck``,
``PRODUCT_TABLES``, ``ZERO_CAFES_PROBLEM``, the new ``WRONG_KEY_PROBLEM`` and
``SERVICE_ONLY_CANARY``), the registered ``healthcheck`` step and
``pipeline.cli.main``. The Supabase client is the fake from ``tests/test_healthcheck.py``.

Every key here is fabricated (a JWT with a fake signature, or a made-up opaque
string); none is a real Supabase key. No network, no credentials.

Counts in ``LIVE_COUNTS`` are the real row counts read (read-only ``count(*)``) from
the project on 2026-12-28: cafes 4648, content_creators 20, documents 338,
cafe_mentions 1915, cafe_sources 10316.
"""

from __future__ import annotations

import base64
import json
import socket
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import pytest

from tests.test_healthcheck import FakeQueryError, make_client

URL = "https://example.supabase.co"
CANARY = "cafe_sources"

LIVE_COUNTS: dict[str, int | None] = {
    "cafes": 4648,
    "content_creators": 20,
    "documents": 338,
    "cafe_mentions": 1915,
    "cafe_sources": 10316,
}
PRODUCT_COUNTS = {k: v for k, v in LIVE_COUNTS.items() if k != CANARY}

PUBLISHABLE_PREFIX = "sb_publishable_"
SECRET_PREFIX = "sb_secret_"


@pytest.fixture(autouse=True)
def _offline_and_clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 8: no Supabase variables and no network for every test here."""
    for name in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"):
        monkeypatch.delenv(name, raising=False)

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


# ---------------------------------------------------------------------------------------
# Fabricated keys
# ---------------------------------------------------------------------------------------


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def fabricated_jwt(payload: Any, *, signature: str = "Zk9xTDJtUjd0S3c0Vm5COHNZ") -> str:
    """A JWT-shaped string with a fake signature: never a real key."""
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    body = _b64url(json.dumps(payload).encode())
    return f"{header}.{body}.{signature}"


def claims(role: Any) -> dict[str, Any]:
    return {
        "iss": "supabase",
        "ref": "qzfabricatedref71xw",
        "role": role,
        "iat": 1700000000,
        "exp": 2000000000,
    }


SERVICE_JWT = fabricated_jwt(claims("service_role"), signature="c3ZjLWZha2UtUXo4LXNpZw")
ANON_JWT = fabricated_jwt(claims("anon"), signature="cHViLWZha2UtWGo5LXNpZw")


def _padded_anon_jwt() -> str:
    """An anon JWT whose payload segment keeps its ``=`` padding."""
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    for extra in ("x", "xy", "xyz"):
        raw = json.dumps({**claims("anon"), "pad": extra}).encode()
        padded = base64.urlsafe_b64encode(raw).decode("ascii")
        if padded.endswith("="):
            return f"{header}.{padded}.UGFkLWZha2UtVnE3LXNpZw"
    raise AssertionError("could not build a padded fixture")


ANON_JWT_PADDED = _padded_anon_jwt()

PUBLISHABLE_KEYS: dict[str, str] = {
    "typical": "sb_publishable_Fx9qLm2ZpR7tKw4VnB8sYc3H_qWe5rTy",
    "long_mixed_tail": "sb_publishable_" + "Qz7-Wx_Kp3Lm9Nb2Vc5Xr8Ty1Ui4Op6As0Df" * 2,
    "short_tail": "sb_publishable_Zq8Wx3Kp",
    # A tail that itself looks like the secret prefix: the key still starts publishable.
    "tail_mentions_secret_prefix": "sb_publishable_sb_secret_Rk4Jm8Tz2Qw6",
}

SECRET_KEYS: dict[str, str] = {
    "typical": "sb_secret_Hn4Wq9Lz2Kx7Mp3Rv8Tb5Yc1Jd6Fs0Gu",
    # Prefix/subset trap: the publishable prefix appears, but not at the start.
    "tail_mentions_publishable_prefix": "sb_secret_sb_publishable_Mv3Qx8Lz5Wk1",
}

# JWTs whose role claim is malformed, so ``key_role`` reads them as "unknown".
# The spec fails on ``key_role(key) == "anon"`` only; with healthy counts these pass
# on the counts, and the canary still catches them when they cannot read cafe_sources.
MALFORMED_ROLE_JWTS: dict[str, str] = {
    "role_is_list_with_anon": fabricated_jwt(claims(["anon"])),
    "role_is_object": fabricated_jwt(claims({"anon": True})),
    "role_is_number": fabricated_jwt(claims(123)),
    "role_is_null": fabricated_jwt(claims(None)),
    "role_blank": fabricated_jwt(claims("")),
    "role_with_zero_width_space": fabricated_jwt(claims("anon\u200b")),
    "role_with_space": fabricated_jwt(claims("an on")),
    "no_role_claim": fabricated_jwt({"iss": "supabase", "ref": "qzfabricatedref71xw"}),
    "two_segments_only": "eyJhbGciOiJIUzI1NiJ9." + _b64url(json.dumps(claims("anon")).encode()),
    "payload_not_json": "eyJhbGciOiJIUzI1NiJ9." + _b64url(b"role=anon") + ".Wm1ha2VTaWc",
}

GOOD_KEYS: dict[str, str] = {
    "service_role_jwt": SERVICE_JWT,
    **{f"secret_{k}": v for k, v in SECRET_KEYS.items()},
    **{f"malformed_{k}": v for k, v in MALFORMED_ROLE_JWTS.items()},
    "plain_string": "plain-Opaque-Key-Vt7Qm2",
}

BAD_KEYS: dict[str, str] = {
    "anon_jwt": ANON_JWT,
    "anon_jwt_padded": ANON_JWT_PADDED,
    **{f"publishable_{k}": v for k, v in PUBLISHABLE_KEYS.items()},
}


def leak_windows(key: str) -> set[str]:
    """Every 8-character substring of ``key`` that carries at least one secret character.

    The documented prefixes (``sb_publishable_``, ``sb_secret_``) are not secret and a
    problem is required to name a publishable key, so windows lying wholly inside the
    prefix are skipped; every window touching the tail is checked. A JWT has no
    public prefix: every window is checked.
    """
    prefix_len = 0
    for prefix in (PUBLISHABLE_PREFIX, SECRET_PREFIX):
        if key.startswith(prefix):
            prefix_len = len(prefix)
            break
    windows = {key[i : i + 8] for i in range(len(key) - 7) if i + 8 > prefix_len}
    # A tail that repeats a documented prefix (a prefix/subset trap) carries no secret
    # in those characters either; prose such as "publishable key" may contain them.
    return {w for w in windows if w not in PUBLISHABLE_PREFIX and w not in SECRET_PREFIX}


def assert_no_leak(text: str, key: str) -> None:
    leaked = sorted(w for w in leak_windows(key) if w in text)
    assert not leaked, f"{len(leaked)} 8-character substring(s) of the key in output"


# ---------------------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------------------


def run_step(
    key: str,
    counts: Mapping[str, int | None],
    errors: dict[str, Exception] | None = None,
) -> tuple[Any, str, Any]:
    """Run the step directly; return the result, its output as text, and the fake client."""
    import pipeline.steps.healthcheck  # noqa: F401  (registers the step)
    from pipeline.settings import Settings
    from pipeline.steps import STEPS, StepContext

    client = make_client(counts, errors=errors)
    settings = Settings(supabase_url=URL, supabase_service_key=key)
    result = STEPS["healthcheck"](StepContext(settings=settings, client=client))
    text = result.summary + "\n" + json.dumps(result.data, sort_keys=True)
    return result, text, client


def publishable_key_problems(problems: list[str]) -> list[str]:
    """Problems naming a publishable key, other than the canary and 0-cafes problems."""
    from pipeline.healthcheck import WRONG_KEY_PROBLEM, ZERO_CAFES_PROBLEM

    return [
        p
        for p in problems
        if "publishable" in p.lower() and p not in (WRONG_KEY_PROBLEM, ZERO_CAFES_PROBLEM)
    ]


def _method_value(value: Any) -> Any:
    return getattr(value, "value", value)


# ---------------------------------------------------------------------------------------
# Spec: the new constants
# ---------------------------------------------------------------------------------------


def test_spec_service_only_canary_is_cafe_sources() -> None:
    from pipeline.healthcheck import SERVICE_ONLY_CANARY

    assert SERVICE_ONLY_CANARY == "cafe_sources"


def test_spec_product_tables_unchanged() -> None:
    from pipeline.healthcheck import PRODUCT_TABLES

    assert PRODUCT_TABLES == ("cafes", "content_creators", "documents", "cafe_mentions")


def test_spec_wrong_key_problem_names_canary_key_and_variable() -> None:
    from pipeline.healthcheck import WRONG_KEY_PROBLEM

    assert "cafe_sources" in WRONG_KEY_PROBLEM
    assert "key" in WRONG_KEY_PROBLEM.lower()
    assert "publishable" in WRONG_KEY_PROBLEM.lower()
    assert "SUPABASE_SERVICE_KEY" in WRONG_KEY_PROBLEM


def test_spec_zero_cafes_problem_no_longer_claims_rls_without_policies() -> None:
    from pipeline.healthcheck import ZERO_CAFES_PROBLEM

    lowered = ZERO_CAFES_PROBLEM.lower()
    assert "cafes" in lowered
    assert "no polic" not in lowered, ZERO_CAFES_PROBLEM
    assert "empty" in lowered or "unreadable" in lowered, ZERO_CAFES_PROBLEM


# ---------------------------------------------------------------------------------------
# Criterion 1: real counts plus cafe_sources=10316 are healthy.
# ---------------------------------------------------------------------------------------


def test_criterion_1_live_counts_with_canary_are_ok() -> None:
    from pipeline.healthcheck import run_healthcheck

    report = run_healthcheck(make_client(LIVE_COUNTS))

    assert report.ok is True
    assert report.problems == []
    assert report.counts == LIVE_COUNTS
    assert report.counts["cafe_sources"] == 10316


def test_criterion_1_step_reports_canary_count_with_service_key() -> None:
    result, text, _ = run_step(SERVICE_JWT, LIVE_COUNTS)

    assert result.ok is True, result.summary
    assert result.data["counts"]["cafe_sources"] == 10316
    assert result.data["problems"] == []
    assert_no_leak(text, SERVICE_JWT)


def test_criterion_1_canary_counted_after_product_tables() -> None:
    from pipeline.healthcheck import PRODUCT_TABLES, run_healthcheck

    client = make_client(LIVE_COUNTS)
    run_healthcheck(client)

    tables = [c.table for c in client.select_calls]
    assert tables[: len(PRODUCT_TABLES)] == list(PRODUCT_TABLES)
    assert tables[len(PRODUCT_TABLES) :] == ["cafe_sources"]


# ---------------------------------------------------------------------------------------
# Criterion 2: cafe_sources=0 with non-zero product tables is the wrong key.
# ---------------------------------------------------------------------------------------


def test_criterion_2_zero_canary_is_not_ok_with_exactly_one_problem() -> None:
    from pipeline.healthcheck import WRONG_KEY_PROBLEM, run_healthcheck

    report = run_healthcheck(make_client({**LIVE_COUNTS, "cafe_sources": 0}))

    assert report.ok is False
    assert len(report.problems) == 1, report.problems
    (problem,) = report.problems
    assert "cafe_sources" in problem
    assert "key" in problem.lower()
    assert problem == WRONG_KEY_PROBLEM
    assert report.counts["cafe_sources"] == 0
    for table, n in PRODUCT_COUNTS.items():
        assert report.counts[table] == n


def test_criterion_2_one_canary_row_is_enough() -> None:
    """Boundary: 1 row in cafe_sources proves the key bypasses RLS."""
    from pipeline.healthcheck import run_healthcheck

    report = run_healthcheck(make_client({**LIVE_COUNTS, "cafe_sources": 1}))

    assert report.ok is True, report.problems
    assert report.problems == []


def test_criterion_2_step_with_service_key_but_zero_canary_fails() -> None:
    """The key looks right, but it cannot read the service-only table: still fails."""
    from pipeline.healthcheck import WRONG_KEY_PROBLEM

    result, text, _ = run_step(SERVICE_JWT, {**LIVE_COUNTS, "cafe_sources": 0})

    assert result.ok is False
    assert result.data["problems"] == [WRONG_KEY_PROBLEM]
    assert "cafe_sources" in result.summary
    assert_no_leak(text, SERVICE_JWT)


@pytest.mark.parametrize("case", sorted(MALFORMED_ROLE_JWTS))
def test_criterion_2_canary_catches_key_with_malformed_role_claim(case: str) -> None:
    """Shape cannot tell (role unreadable), so the canary is the signal that fails it."""
    from pipeline.healthcheck import WRONG_KEY_PROBLEM

    key = MALFORMED_ROLE_JWTS[case]
    result, text, _ = run_step(key, {**LIVE_COUNTS, "cafe_sources": 0})

    assert result.ok is False, (case, result.summary)
    assert WRONG_KEY_PROBLEM in result.data["problems"], (case, result.data)
    assert_no_leak(text, key)


def test_criterion_2_canary_catches_anon_jwt_whose_role_appears_in_key() -> None:
    """key_role reports "unknown" when the role text is in the key; the canary still fails it."""
    from pipeline.healthcheck import WRONG_KEY_PROBLEM, key_role

    key = fabricated_jwt(claims("anon"), signature="anon-fake-Zx8Wq3-sig")
    assert key_role(key) == "unknown"  # precondition of this case

    result, text, _ = run_step(key, {**LIVE_COUNTS, "cafe_sources": 0})

    assert result.ok is False
    assert WRONG_KEY_PROBLEM in result.data["problems"]
    assert_no_leak(text, key)


# ---------------------------------------------------------------------------------------
# Criterion 3: a failed canary count is reported like any other failed count.
# ---------------------------------------------------------------------------------------


def test_criterion_3_canary_exception_is_failed_count_with_type_name() -> None:
    from pipeline.healthcheck import WRONG_KEY_PROBLEM, run_healthcheck

    client = make_client(LIVE_COUNTS, errors={"cafe_sources": FakeQueryError("permission denied")})
    report = run_healthcheck(client)

    assert report.ok is False
    assert "cafe_sources: count failed (FakeQueryError)" in report.problems, report.problems
    assert WRONG_KEY_PROBLEM not in report.problems
    assert "cafe_sources" not in report.counts
    assert report.counts == PRODUCT_COUNTS


class CanaryTimeout(TimeoutError):
    """A differently named exception, to show the problem carries the real type name."""


def test_criterion_3_problem_uses_the_raised_type_name() -> None:
    from pipeline.healthcheck import run_healthcheck

    client = make_client(LIVE_COUNTS, errors={"cafe_sources": CanaryTimeout("read timed out")})
    report = run_healthcheck(client)

    assert report.ok is False
    assert "cafe_sources: count failed (CanaryTimeout)" in report.problems, report.problems
    assert report.counts == PRODUCT_COUNTS


def test_criterion_3_canary_none_count_is_failed_count_not_wrong_key() -> None:
    """No count returned (count_rows raises RuntimeError) is not the same as 0 rows."""
    from pipeline.healthcheck import WRONG_KEY_PROBLEM, run_healthcheck

    report = run_healthcheck(make_client({**LIVE_COUNTS, "cafe_sources": None}))

    assert report.ok is False
    assert WRONG_KEY_PROBLEM not in report.problems
    assert "cafe_sources: count failed (RuntimeError)" in report.problems, report.problems
    assert report.counts == PRODUCT_COUNTS


def test_criterion_3_canary_missing_table_is_failed_count() -> None:
    """A fake without cafe_sources at all (relation missing) is a failed count."""
    from pipeline.healthcheck import run_healthcheck

    report = run_healthcheck(make_client(PRODUCT_COUNTS))

    assert report.ok is False
    assert any(p.startswith("cafe_sources: count failed (") for p in report.problems)
    assert report.counts == PRODUCT_COUNTS


def test_criterion_3_exception_text_with_key_never_reaches_output() -> None:
    """Only the exception type is reported: its message could echo the key."""
    key = SERVICE_JWT
    errors: dict[str, Exception] = {"cafe_sources": FakeQueryError(f"bad apikey {key}")}
    result, text, _ = run_step(key, LIVE_COUNTS, errors=errors)

    assert result.ok is False
    assert "cafe_sources: count failed (FakeQueryError)" in result.data["problems"]
    assert result.data["counts"] == PRODUCT_COUNTS
    assert "bad apikey" not in text
    assert_no_leak(text, key)


# ---------------------------------------------------------------------------------------
# Criterion 4: 0 cafes still fails even when the canary is readable.
# ---------------------------------------------------------------------------------------


def test_criterion_4_zero_cafes_with_canary_rows_is_not_ok() -> None:
    from pipeline.healthcheck import WRONG_KEY_PROBLEM, ZERO_CAFES_PROBLEM, run_healthcheck

    report = run_healthcheck(make_client({**LIVE_COUNTS, "cafes": 0}))

    assert report.ok is False
    assert any("cafes" in p for p in report.problems), report.problems
    assert ZERO_CAFES_PROBLEM in report.problems
    assert WRONG_KEY_PROBLEM not in report.problems


def test_criterion_4_zero_cafes_and_zero_canary_report_both() -> None:
    from pipeline.healthcheck import WRONG_KEY_PROBLEM, ZERO_CAFES_PROBLEM, run_healthcheck

    report = run_healthcheck(make_client({**LIVE_COUNTS, "cafes": 0, "cafe_sources": 0}))

    assert report.ok is False
    assert ZERO_CAFES_PROBLEM in report.problems
    assert WRONG_KEY_PROBLEM in report.problems


# ---------------------------------------------------------------------------------------
# Criterion 5: a publishable key fails on its shape, even with every count non-zero.
# ---------------------------------------------------------------------------------------


@pytest.mark.parametrize("case", sorted(BAD_KEYS))
def test_criterion_5_publishable_key_fails_with_healthy_counts(case: str) -> None:
    key = BAD_KEYS[case]
    result, text, _ = run_step(key, LIVE_COUNTS)

    assert result.ok is False, (case, result.summary)
    assert publishable_key_problems(result.data["problems"]), (case, result.data["problems"])
    assert "publishable" in result.summary.lower(), result.summary
    assert result.data["counts"] == LIVE_COUNTS
    assert_no_leak(text, key)


def test_criterion_5_fixture_anon_jwts_decode_as_anon() -> None:
    """Precondition: the anon fixtures really carry a readable anon role."""
    from pipeline.healthcheck import key_role

    assert key_role(ANON_JWT) == "anon"
    assert key_role(ANON_JWT_PADDED) == "anon"


def test_criterion_5_bare_publishable_prefix_fails() -> None:
    """Boundary: the prefix with nothing after it still starts with sb_publishable_."""
    result, _, _ = run_step(PUBLISHABLE_PREFIX, LIVE_COUNTS)

    assert result.ok is False
    assert publishable_key_problems(result.data["problems"]), result.data["problems"]


def test_criterion_5_publishable_key_and_zero_canary_both_reported() -> None:
    from pipeline.healthcheck import WRONG_KEY_PROBLEM

    key = PUBLISHABLE_KEYS["typical"]
    result, text, _ = run_step(key, {**LIVE_COUNTS, "cafe_sources": 0})

    assert result.ok is False
    assert WRONG_KEY_PROBLEM in result.data["problems"]
    assert publishable_key_problems(result.data["problems"]), result.data["problems"]
    assert_no_leak(text, key)


def test_criterion_5_publishable_key_with_failing_count_leaks_nothing() -> None:
    key = PUBLISHABLE_KEYS["long_mixed_tail"]
    errors: dict[str, Exception] = {
        "cafe_sources": FakeQueryError(f"Invalid API key {key}"),
        "documents": FakeQueryError(key),
    }
    result, text, _ = run_step(key, LIVE_COUNTS, errors=errors)

    assert result.ok is False
    assert publishable_key_problems(result.data["problems"]), result.data["problems"]
    assert_no_leak(text, key)


def test_criterion_5_cli_publishable_key_exits_1_and_leaks_nothing(
    capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    """Through the runner: JSON line, stderr and the step summary file carry no key part."""
    from pipeline.cli import main

    key = PUBLISHABLE_KEYS["typical"]
    summary_file = tmp_path / "step_summary.md"
    summary_file.touch()
    env = {
        "SUPABASE_URL": URL,
        "SUPABASE_SERVICE_KEY": key,
        "GITHUB_STEP_SUMMARY": str(summary_file),
    }

    code = main(["run", "healthcheck"], env=env, client_factory=lambda _s: make_client(LIVE_COUNTS))
    out, err = capsys.readouterr()

    assert code == 1
    payload = json.loads(out.splitlines()[-1])
    assert payload["ok"] is False
    assert "publishable" in payload["summary"].lower(), payload["summary"]
    assert_no_leak("\n".join([out, err, summary_file.read_text(encoding="utf-8")]), key)


# ---------------------------------------------------------------------------------------
# Criterion 6: a service key with healthy counts passes.
# ---------------------------------------------------------------------------------------


def test_criterion_6_service_role_jwt_with_healthy_counts_is_ok() -> None:
    result, text, _ = run_step(SERVICE_JWT, LIVE_COUNTS)

    assert result.ok is True, result.summary
    assert result.data["problems"] == []
    assert_no_leak(text, SERVICE_JWT)


@pytest.mark.parametrize("case", sorted(SECRET_KEYS))
def test_criterion_6_sb_secret_key_with_healthy_counts_is_ok(case: str) -> None:
    key = SECRET_KEYS[case]
    result, text, _ = run_step(key, LIVE_COUNTS)

    assert result.ok is True, (case, result.summary)
    assert result.data["problems"] == []
    assert_no_leak(text, key)


@pytest.mark.parametrize("case", sorted(MALFORMED_ROLE_JWTS))
def test_criterion_6_malformed_role_claim_is_not_called_publishable(case: str) -> None:
    """A role claim that is not exactly "anon" is not a publishable key by shape."""
    key = MALFORMED_ROLE_JWTS[case]
    result, text, _ = run_step(key, LIVE_COUNTS)

    assert result.ok is True, (case, result.summary)
    assert result.data["problems"] == []
    assert_no_leak(text, key)


# ---------------------------------------------------------------------------------------
# Criterion 7: only the product tables plus cafe_sources, only head count requests.
# ---------------------------------------------------------------------------------------


def _assert_reads_only_product_tables_and_canary(client: Any) -> None:
    from pipeline.healthcheck import PRODUCT_TABLES

    tables = sorted(c.table for c in client.select_calls)
    assert tables == sorted([*PRODUCT_TABLES, "cafe_sources"]), tables
    for call in client.select_calls:
        assert _method_value(call.count) == "exact", call
        assert call.head is True, call


def test_criterion_7_run_healthcheck_reads_product_tables_and_canary_once() -> None:
    from pipeline.healthcheck import run_healthcheck

    client = make_client(LIVE_COUNTS)
    run_healthcheck(client)

    _assert_reads_only_product_tables_and_canary(client)


@pytest.mark.parametrize("key", [SERVICE_JWT, ANON_JWT, PUBLISHABLE_KEYS["typical"]])
def test_criterion_7_step_reads_nothing_else_whatever_the_key(key: str) -> None:
    _, _, client = run_step(key, LIVE_COUNTS)

    _assert_reads_only_product_tables_and_canary(client)


# ---------------------------------------------------------------------------------------
# Sweep: every key against every count scenario.
# ---------------------------------------------------------------------------------------

SCENARIOS: dict[str, tuple[dict[str, int | None], dict[str, Exception]]] = {
    "healthy": (dict(LIVE_COUNTS), {}),
    "canary_zero": ({**LIVE_COUNTS, "cafe_sources": 0}, {}),
    "canary_none": ({**LIVE_COUNTS, "cafe_sources": None}, {}),
    "canary_raises": (dict(LIVE_COUNTS), {"cafe_sources": FakeQueryError("denied")}),
    "cafes_zero": ({**LIVE_COUNTS, "cafes": 0}, {}),
    "documents_raises": (dict(LIVE_COUNTS), {"documents": FakeQueryError("timeout")}),
    "other_tables_empty": (
        {**LIVE_COUNTS, "content_creators": 0, "documents": 0, "cafe_mentions": 0},
        {},
    ),
}


def test_sweep_ok_only_for_service_shaped_key_and_readable_canary_and_cafes() -> None:
    """No publishable key and no unreadable canary is ever reported ok, and no key leaks."""
    from pipeline.healthcheck import WRONG_KEY_PROBLEM

    failures: list[str] = []
    for key_kind, keys in (("good", GOOD_KEYS), ("bad", BAD_KEYS)):
        for key_case, key in keys.items():
            for scenario, (counts, errors) in SCENARIOS.items():
                result, text, _ = run_step(key, counts, errors=dict(errors))
                problems = result.data["problems"]
                healthy = scenario in ("healthy", "other_tables_empty")
                expected_ok = key_kind == "good" and healthy
                label = f"{key_case}/{scenario}"
                if result.ok is not expected_ok:
                    failures.append(f"{label}: ok={result.ok}")
                if result.ok and problems:
                    failures.append(f"{label}: ok with problems")
                if bool(publishable_key_problems(problems)) is not (key_kind == "bad"):
                    failures.append(f"{label}: publishable-key problem mismatch")
                if (WRONG_KEY_PROBLEM in problems) is not (scenario == "canary_zero"):
                    failures.append(f"{label}: canary problem mismatch")
                if any(w in text for w in leak_windows(key)):
                    failures.append(f"{label}: key substring leaked")
    assert not failures, failures


# Not applicable here: no rows are written (the healthcheck only counts), so there is
# no idempotency or partial-write case; no text is parsed from the product tables, so
# the only real data used is the row counts above.
