"""Shared messages for the analyzer and the round runner."""

import argparse
import json
import os
import sys
from functools import cache
from pathlib import Path


def language() -> str:
    lang = os.environ.get("RANGE_LANG", "en")
    if lang not in ("en", "zh"):
        raise SystemExit("RANGE_LANG must be en or zh")
    return lang


@cache
def catalogue(lang: str) -> dict[str, str]:
    return json.loads(Path(__file__).with_name(f"{lang}.json").read_text(encoding="utf-8"))


def t(key: str, **values) -> str:
    messages = catalogue(language())
    if values.get("count") == 1 and key + ".one" in messages:
        key += ".one"
    return messages[key].format(**values)


def labels(prefix: str) -> dict[str, str]:
    return _labels(language(), prefix)


@cache
def _labels(lang: str, prefix: str) -> dict[str, str]:
    return {k.removeprefix(prefix + "."): v for k, v in catalogue(lang).items()
            if k.startswith(prefix + ".") and "." not in k[len(prefix) + 1:]}


def error_text(error: Exception) -> str:
    if isinstance(error, OSError):
        return t("bad.file", path=error.filename, code=error.errno)
    if isinstance(error, json.JSONDecodeError):
        return t("bad.json", line=error.lineno, column=error.colno)
    return str(error)


def visit_note(data: dict) -> list[str]:
    """Old exports have no recorded language. Never infer it from the report locale."""
    langs = data.get("visit_languages", [])
    if not langs:
        return []
    names = t("list").join(t("language." + lang) for lang in langs)
    key = "visits.mixed" if len(langs) > 1 else "visits.language"
    if data.get("visit_lang_changed"):
        key = "visits.changed"
    return [t(key, names=names), ""]


class Parser(argparse.ArgumentParser):
    """Use the selected language for command help, including argparse's headings."""

    def __init__(self, **kwargs):
        use_help = kwargs.pop("add_help", True)
        super().__init__(add_help=False, **kwargs)
        self._positionals.title = t("help.args")
        self._optionals.title = t("help.options")
        if use_help:
            self.add_argument("-h", "--help", action="help", help=t("help.help"))

    def format_help(self):
        return super().format_help().replace("usage: ", t("help.usage"), 1)

    def format_usage(self):
        return super().format_usage().replace("usage: ", t("help.usage"), 1)

    def error(self, message):
        # argparse supplies its own diagnostics in the host locale.
        self.fail(t("bad.args") if language() == "zh" else message)

    def fail(self, message):
        self.print_usage(sys.stderr)
        self.exit(2, f"{self.prog}: " + t("error", message=message) + "\n")
