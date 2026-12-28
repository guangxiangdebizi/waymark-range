"""Readings where one side is known to be the automation tell, whichever group shows it.

A scripted control is not a clean baseline. A plain "differs from the control" comparison would report an arm that is
cleaner than the control as the one that leaks. Add a reading here only when the direction follows from how browsers
work, not from what one run happened to show.
"""

from __future__ import annotations

import re
from typing import Callable

_NUMBER = re.compile(r"-?\d+(\.\d+)?")


def _number(text: str) -> float | None:
    """Leading number of a shown value: `3`, or `1（1 到 1）` for a range."""
    found = _NUMBER.match(text.strip())
    return float(found.group()) if found else None


def _says_true(control: str, arm: str) -> bool:
    return control == "true" and arm == "false"


def _higher(control: str, arm: str) -> bool:
    c, a = _number(control), _number(arm)
    return c is not None and a is not None and c > a


def _lower(control: str, arm: str) -> bool:
    c, a = _number(control), _number(arm)
    return c is not None and a is not None and c < a


# reading -> does the control's value give away automation where the arm's does not?
CONTROL_TELLS: dict[str, Callable[[str, str], bool]] = {
    "navigator.webdriver": _says_true,
    "automation.webdriver.value": _says_true,
    # More reads of the trap object means a debugger client is listening to the console.
    "automation.inspector.name_getter": _higher,
    "automation.inspector.prepare_stack_trace": _higher,
    # A real drag moves with the button held; scripted input that forgets it reports none.
    "event.mousemove.buttons": _lower,
}


def control_tells(reading: str, control_value: str, arm_value: str) -> bool:
    rule = CONTROL_TELLS.get(reading)
    return bool(rule and rule(control_value, arm_value))
