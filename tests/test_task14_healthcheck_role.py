"""Acceptance tests for task 14: the healthcheck names the key role in use.

Spec: decode the ``role`` claim from the Supabase key (never print the key) and
show it in the healthcheck output, so a wrong key is stated directly instead of
inferred from 0 cafes.

Public interfaces used (both exist before this task, so no new names are assumed):

- the registered ``healthcheck`` step, called as
  ``STEPS["healthcheck"](StepContext(settings, client))`` -> ``StepResult``;
- the runner, ``pipeline.cli.main(["run", "healthcheck"], env=..., client_factory=...)``,
  which prints one JSON line and appends Markdown to ``$GITHUB_STEP_SUMMARY``.

"Healthcheck output" is the step's ``summary`` plus ``data`` (and so the runner's
JSON line). Where the role appears in them is left to the implementer.

Every key here is a fabricated JWT (``fabricated_jwt``) or a made-up opaque
string with a fake signature; none is a real Supabase key. No network.
"""

from __future__ import annotations

import base64
import json
import re
import socket
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import pytest

from tests.test_healthcheck import REAL_COUNTS, make_client

URL = "https://example.supabase.co"
ZERO_CAFES = {**REAL_COUNTS, "cafes": 0}

UNKNOWN_WORDS = ("unknown", "undecodable", "could not", "cannot", "can't", "not decod")


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def fabricated_jwt(payload: Any, *, signature: str = "ZmFicmljYXRlZC1zaWduYXR1cmU") -> str:
    """A JWT-shaped string with a fake signature: never a real key."""
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    body = _b64url(json.dumps(payload).encode())
    return f"{header}.{body}.{signature}"


def claims(role: Any) -> dict[str, Any]:
    return {
        "iss": "supabase",
        "ref": "fabricatedref0000000",
        "role": role,
        "iat": 1700000000,
        "exp": 2000000000,
    }


SERVICE_KEY = fabricated_jwt(claims("service_role"), signature="c2VydmljZS1mYWtlLXNpZw")
ANON_KEY = fabricated_jwt(claims("anon"), signature="YW5vbi1mYWtlLXNpZw")
AUTHENTICATED_KEY = fabricated_jwt(claims("authenticated"), signature="YXV0aC1mYWtlLXNpZw")

UNDECODABLE_KEYS: dict[str, str] = {
    "plain_string": "super-secret-not-a-jwt",
    "opaque_secret_format": "sb_secret_FAKEfakeFAKEfake0123456789abcd",
    "opaque_publishable_format": "sb_publishable_FAKEfakeFAKEfake0123456789",
    "two_segments": "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9",
    "payload_not_base64": "eyJhbGciOiJIUzI1NiJ9.!!!not*base64!!!.ZmFrZQ",
    "payload_not_json": "eyJhbGciOiJIUzI1NiJ9." + _b64url(b"not json at all") + ".ZmFrZQ",
    "payload_not_utf8": "eyJhbGciOiJIUzI1NiJ9." + _b64url(b"\xff\xfe\xfa\x00") + ".ZmFrZQ",
    "payload_json_array": fabricated_jwt(["role", "service_role"]),
    "no_role_claim": fabricated_jwt({"iss": "supabase", "ref": "fabricatedref0000000"}),
    "role_not_a_string": fabricated_jwt(claims(123)),
    "role_blank": fabricated_jwt(claims("")),
    # Valid base64 of valid-looking but deeply nested JSON: json.loads raises
    # RecursionError, which is neither binascii.Error nor ValueError (round 2).
    "payload_deeply_nested_json": "eyJhbGciOiJIUzI1NiJ9."
    + _b64url(b"[" * 100_000 + b"]" * 100_000)
    + ".ZmFrZQ",
}


@pytest.fixture(autouse=True)
def _offline_and_clean_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"):
        monkeypatch.delenv(name, raising=False)

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)


def key_fragments(key: str) -> list[str]:
    """The whole key plus every JWT segment or opaque tail long enough to matter."""
    parts = [key, *(p for p in key.split(".") if len(p) >= 8)]
    if key.startswith("sb_"):
        parts.append(key.rsplit("_", 1)[-1])
    return parts


def assert_no_key(text: str, key: str) -> None:
    for fragment in key_fragments(key):
        assert fragment not in text, f"key fragment printed: {fragment[:6]}..."


def run_step(key: str, counts: Mapping[str, int | None]) -> tuple[Any, str]:
    """Run the healthcheck step directly; return the result and its output as text."""
    import pipeline.steps.healthcheck  # noqa: F401  (registers the step)
    from pipeline.settings import Settings
    from pipeline.steps import STEPS, StepContext

    settings = Settings(supabase_url=URL, supabase_service_key=key)
    result = STEPS["healthcheck"](StepContext(settings=settings, client=make_client(counts)))
    text = result.summary + "\n" + json.dumps(result.data, sort_keys=True)
    return result, text


def run_cli(
    key: str, counts: Mapping[str, int | None], capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> tuple[int, dict[str, Any], str]:
    """Run ``python -m pipeline run healthcheck`` in process; return code, JSON, all output."""
    from pipeline.cli import main

    summary_file = tmp_path / "step_summary.md"
    summary_file.touch()
    env = {
        "SUPABASE_URL": URL,
        "SUPABASE_SERVICE_KEY": key,
        "GITHUB_STEP_SUMMARY": str(summary_file),
    }
    code = main(["run", "healthcheck"], env=env, client_factory=lambda _s: make_client(counts))
    out, err = capsys.readouterr()
    lines = out.splitlines()
    assert len(lines) == 1, lines
    payload = json.loads(lines[0])
    everything = "\n".join([out, err, summary_file.read_text(encoding="utf-8")])
    return code, payload, everything


def names_role(text: str, role: str) -> bool:
    return re.search(rf"(?<![A-Za-z0-9_]){re.escape(role)}(?![A-Za-z0-9_])", text) is not None


# Criterion 1: the healthcheck output names the key role without printing the key.


def test_task14_criterion_1_service_key_role_named_in_step_output() -> None:
    result, text = run_step(SERVICE_KEY, REAL_COUNTS)

    assert result.ok is True
    assert names_role(text, "service_role"), text
    assert_no_key(text, SERVICE_KEY)


def test_task14_criterion_1_anon_key_role_named_in_step_output() -> None:
    result, text = run_step(ANON_KEY, ZERO_CAFES)

    assert result.ok is False
    assert names_role(text, "anon"), text
    assert not names_role(text, "service_role"), text
    assert_no_key(text, ANON_KEY)


def test_task14_criterion_1_wrong_key_stated_directly_in_summary() -> None:
    """With an anon key and 0 cafes the summary itself says the role is anon."""
    result, _ = run_step(ANON_KEY, ZERO_CAFES)

    assert names_role(result.summary, "anon"), result.summary


def test_task14_criterion_1_any_role_claim_is_named_as_written() -> None:
    _, text = run_step(AUTHENTICATED_KEY, ZERO_CAFES)

    assert names_role(text, "authenticated"), text
    assert_no_key(text, AUTHENTICATED_KEY)


def test_task14_criterion_1_role_in_data_is_json_serialisable() -> None:
    result, _ = run_step(SERVICE_KEY, REAL_COUNTS)

    dumped = json.dumps(result.data, allow_nan=False)
    assert names_role(dumped, "service_role"), dumped
    assert result.data["counts"] == REAL_COUNTS


def test_task14_criterion_1_cli_json_line_names_service_role(
    capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    code, payload, everything = run_cli(SERVICE_KEY, REAL_COUNTS, capsys, tmp_path)

    assert code == 0
    assert payload["ok"] is True
    line = json.dumps(payload)
    assert names_role(line, "service_role"), line
    assert_no_key(everything, SERVICE_KEY)


def test_task14_criterion_1_cli_json_line_names_anon_with_zero_cafes(
    capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    code, payload, everything = run_cli(ANON_KEY, ZERO_CAFES, capsys, tmp_path)

    assert code == 1
    assert payload["ok"] is False
    assert names_role(payload["summary"], "anon"), payload["summary"]
    assert_no_key(everything, ANON_KEY)


def test_task14_criterion_1_role_shown_even_when_a_count_fails(
    capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    counts: dict[str, int | None] = {**REAL_COUNTS, "documents": None}
    code, payload, everything = run_cli(SERVICE_KEY, counts, capsys, tmp_path)

    assert code == 1
    assert names_role(json.dumps(payload), "service_role"), payload
    assert_no_key(everything, SERVICE_KEY)


def test_task14_criterion_1_key_segments_never_printed_for_any_case(
    capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    """The runner redacts the whole key; no JWT segment may leak on its own either."""
    for key, counts in (
        (SERVICE_KEY, REAL_COUNTS),
        (ANON_KEY, ZERO_CAFES),
        *((k, REAL_COUNTS) for k in UNDECODABLE_KEYS.values()),
    ):
        _, _, everything = run_cli(key, counts, capsys, tmp_path)
        assert_no_key(everything, key)


# Criterion 2: tests cover a service key, a publishable key and an undecodable key.
# The service key and the publishable (anon) key are covered above; these cover keys
# whose role cannot be read.


@pytest.mark.parametrize("case", sorted(UNDECODABLE_KEYS))
def test_task14_criterion_2_undecodable_key_says_role_unknown(case: str) -> None:
    key = UNDECODABLE_KEYS[case]
    result, text = run_step(key, REAL_COUNTS)

    lowered = text.lower()
    assert any(word in lowered for word in UNKNOWN_WORDS), (case, text)
    assert not names_role(text, "service_role"), (case, text)
    assert not names_role(text, "anon"), (case, text)
    assert_no_key(text, key)


# Task 271 amended this case list: a key starting "sb_publishable_" now fails the step
# on its shape even with real counts (task 271 criterion 5), so it is left out here and
# covered in tests/test_healthcheck_canary.py.
@pytest.mark.parametrize(
    "case", sorted(c for c in UNDECODABLE_KEYS if c != "opaque_publishable_format")
)
def test_task14_criterion_2_undecodable_key_does_not_break_the_healthcheck(case: str) -> None:
    """Counts still decide ``ok``: real counts prove access whatever the key looks like."""
    result, _ = run_step(UNDECODABLE_KEYS[case], REAL_COUNTS)

    assert result.ok is True, (case, result.summary)
    assert result.data["counts"] == REAL_COUNTS
    assert result.data["problems"] == []


def test_task14_criterion_2_undecodable_key_cli_exits_0_with_real_counts(
    capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    key = UNDECODABLE_KEYS["plain_string"]
    code, payload, everything = run_cli(key, REAL_COUNTS, capsys, tmp_path)

    assert code == 0
    assert payload["ok"] is True
    assert any(word in json.dumps(payload).lower() for word in UNKNOWN_WORDS), payload
    assert_no_key(everything, key)


def test_task14_criterion_2_deeply_nested_payload_is_unknown_role_not_a_failure(
    capsys: pytest.CaptureFixture[str], tmp_path: Path
) -> None:
    """Review round 2: a payload that makes json.loads recurse too deep is undecodable.

    The RecursionError must not escape: the role is unknown, ``ok`` stays true with
    real counts, and the CLI exits 0.
    """
    key = UNDECODABLE_KEYS["payload_deeply_nested_json"]

    result, text = run_step(key, REAL_COUNTS)
    assert any(word in text.lower() for word in UNKNOWN_WORDS), text[:500]
    assert result.ok is True, result.summary[:500]
    assert result.data["counts"] == REAL_COUNTS

    code, payload, everything = run_cli(key, REAL_COUNTS, capsys, tmp_path)
    assert code == 0, payload["summary"][:500]
    assert payload["ok"] is True
    assert any(word in json.dumps(payload).lower() for word in UNKNOWN_WORDS), payload
    assert_no_key(everything, key)


def test_task14_criterion_2_service_key_zero_cafes_keeps_wrong_key_problem() -> None:
    """A service key that reads 0 cafes still fails, and the role is still shown."""
    result, text = run_step(SERVICE_KEY, ZERO_CAFES)

    assert result.ok is False
    assert names_role(text, "service_role"), text
    assert result.data["problems"], result.data


def test_task14_criterion_2_jwt_with_padding_is_decoded() -> None:
    """A payload segment that keeps its base64 ``=`` padding still decodes."""
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    raw = json.dumps({"role": "service_role", "x": "ab"}).encode()
    padded = base64.urlsafe_b64encode(raw).decode("ascii")
    assert padded.endswith("="), "fixture must need padding"
    key = f"{header}.{padded}.ZmFrZS1zaWc"

    _, text = run_step(key, REAL_COUNTS)

    assert names_role(text, "service_role"), text


# Criterion 3 (all checks exit 0) is covered by running ruff, mypy and pytest on the
# implementation; it is not a behaviour these tests can assert.
