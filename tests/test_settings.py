"""Acceptance tests for task 2: Supabase settings (pipeline/settings.py)."""

from __future__ import annotations

import pytest

ENV_VARS = ("SUPABASE_URL", "SUPABASE_SERVICE_KEY")
URL = "https://x.supabase.co"


@pytest.fixture(autouse=True)
def _unset_supabase_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 8: every test runs with the real variables unset."""
    for name in ENV_VARS:
        monkeypatch.delenv(name, raising=False)


# Criterion 1: load_settings with both values returns a Settings holding them.


def test_criterion_1_load_settings_returns_given_values() -> None:
    from pipeline.settings import Settings, load_settings

    settings = load_settings({"SUPABASE_URL": URL, "SUPABASE_SERVICE_KEY": "k"})

    assert isinstance(settings, Settings)
    assert settings.supabase_url == URL
    assert settings.supabase_service_key == "k"


def test_criterion_1_settings_is_frozen() -> None:
    import dataclasses

    from pipeline.settings import Settings

    settings = Settings(supabase_url=URL, supabase_service_key="k")
    field_name = "supabase_url"
    with pytest.raises(dataclasses.FrozenInstanceError):
        setattr(settings, field_name, "https://other.supabase.co")


def test_criterion_1_load_settings_defaults_to_os_environ(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from pipeline.settings import load_settings

    monkeypatch.setenv("SUPABASE_URL", URL)
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "from-env")

    settings = load_settings()

    assert settings.supabase_url == URL
    assert settings.supabase_service_key == "from-env"


# Criterion 2: load_settings({}) raises MissingSettingError naming both variables.


def test_criterion_2_empty_env_raises_naming_both_variables() -> None:
    from pipeline.settings import MissingSettingError, load_settings

    with pytest.raises(MissingSettingError) as excinfo:
        load_settings({})

    message = str(excinfo.value)
    assert "SUPABASE_URL" in message
    assert "SUPABASE_SERVICE_KEY" in message


def test_criterion_2_missing_setting_error_is_an_exception() -> None:
    from pipeline.settings import MissingSettingError

    assert issubclass(MissingSettingError, Exception)


def test_criterion_2_only_key_missing_names_only_key() -> None:
    from pipeline.settings import MissingSettingError, load_settings

    with pytest.raises(MissingSettingError) as excinfo:
        load_settings({"SUPABASE_URL": URL})

    message = str(excinfo.value)
    assert "SUPABASE_SERVICE_KEY" in message
    assert "SUPABASE_URL" not in message.replace("SUPABASE_SERVICE_KEY", "")


def test_criterion_2_error_message_never_contains_the_key() -> None:
    from pipeline.settings import MissingSettingError, load_settings

    with pytest.raises(MissingSettingError) as excinfo:
        load_settings({"SUPABASE_SERVICE_KEY": "super-secret"})

    assert "SUPABASE_URL" in str(excinfo.value)
    assert "super-secret" not in str(excinfo.value)
    assert "super-secret" not in repr(excinfo.value)


def test_criterion_2_does_not_fall_back_to_os_environ_when_env_given(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from pipeline.settings import MissingSettingError, load_settings

    monkeypatch.setenv("SUPABASE_URL", URL)
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "from-env")

    with pytest.raises(MissingSettingError):
        load_settings({})


# Criterion 3: empty or whitespace-only values are treated as missing.


@pytest.mark.parametrize("blank", ["", " ", "   ", "\t", "\n", " \t\n "])
def test_criterion_3_blank_key_is_missing(blank: str) -> None:
    from pipeline.settings import MissingSettingError, load_settings

    with pytest.raises(MissingSettingError) as excinfo:
        load_settings({"SUPABASE_URL": URL, "SUPABASE_SERVICE_KEY": blank})

    assert "SUPABASE_SERVICE_KEY" in str(excinfo.value)


@pytest.mark.parametrize("blank", ["", " ", "   ", "\t", "\n", " \t\n "])
def test_criterion_3_blank_url_is_missing(blank: str) -> None:
    from pipeline.settings import MissingSettingError, load_settings

    with pytest.raises(MissingSettingError) as excinfo:
        load_settings({"SUPABASE_URL": blank, "SUPABASE_SERVICE_KEY": "k"})

    assert "SUPABASE_URL" in str(excinfo.value)


def test_criterion_3_both_blank_names_both() -> None:
    from pipeline.settings import MissingSettingError, load_settings

    with pytest.raises(MissingSettingError) as excinfo:
        load_settings({"SUPABASE_URL": "  ", "SUPABASE_SERVICE_KEY": ""})

    message = str(excinfo.value)
    assert "SUPABASE_URL" in message
    assert "SUPABASE_SERVICE_KEY" in message


# Criterion 4: repr() and str() of Settings never contain the key.


def test_criterion_4_repr_hides_key() -> None:
    from pipeline.settings import Settings

    settings = Settings(supabase_url=URL, supabase_service_key="super-secret")

    assert "super-secret" not in repr(settings)


def test_criterion_4_str_hides_key() -> None:
    from pipeline.settings import Settings

    settings = Settings(supabase_url=URL, supabase_service_key="super-secret")

    assert "super-secret" not in str(settings)
    assert "super-secret" not in f"{settings}"


def test_criterion_4_loaded_settings_repr_hides_key() -> None:
    from pipeline.settings import load_settings

    settings = load_settings({"SUPABASE_URL": URL, "SUPABASE_SERVICE_KEY": "super-secret"})

    assert "super-secret" not in repr(settings)
    assert "super-secret" not in str(settings)
    # The key is still available to code that needs it.
    assert settings.supabase_service_key == "super-secret"
