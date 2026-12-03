from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "check_peter_voice.py"
SPEC = spec_from_file_location("check_peter_voice", SCRIPT)
checker = module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(checker)


def _rules(tmp_path, text):
    sample = tmp_path / "sample.jsx"
    sample.write_text(text, encoding="utf-8")
    return [rule for _, rule, _ in checker.scan_file(sample)]


def test_detects_escaped_and_numeric_em_dashes(tmp_path):
    rules = _rules(
        tmp_path,
        (
            '"rendered \\\\u2014 copy"; "&#8212;"\n'
            '"\\\\u{02014}"; "\\\\u{00002014}"\n'
            '"&#x2014;"; "&#0008212;"; "&#x0002014;"'
        ),
    )
    assert "escaped-em-dash" in rules
    assert rules.count("numeric-mdash-entity") == 2


def test_source_comment_cannot_suppress_rendered_escape(tmp_path):
    rules = _rules(
        tmp_path,
        r'"rendered \u2014 copy"; // peter-voice: allow-runtime-dash',
    )
    assert "escaped-em-dash" in rules


def test_literal_em_dash_is_never_suppressed(tmp_path):
    assert "em-dash" in _rules(
        tmp_path,
        '"rendered — copy"; // peter-voice: allow-runtime-dash',
    )