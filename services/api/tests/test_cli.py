"""The operator CLI wires its commands: no database needed."""

import pytest

from app import cli


@pytest.mark.parametrize(
    ("argv", "expected"),
    [
        (["seed-demo"], {"reset_credentials": False, "force": False}),
        (
            ["seed-demo", "--reset-credentials", "--i-know-this-is-not-prod"],
            {"reset_credentials": True, "force": True},
        ),
    ],
)
def test_seed_demo_is_a_command(
    argv: list[str],
    expected: dict[str, bool],
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    calls: list[dict[str, bool]] = []

    async def fake(*, reset_credentials: bool, force: bool) -> str:
        calls.append({"reset_credentials": reset_credentials, "force": force})
        return "report\n"

    monkeypatch.setattr(cli, "_seed_demo", fake)
    cli.main(argv)
    assert calls == [expected]
    assert capsys.readouterr().out == "report\n"
