"""Contacts of a student's profile: one stored form per service, whatever was typed.

A student pastes a link, an @handle or a bare name; the database keeps only the handle
(`octocat`, `77001234567`). The link is built from a fixed template by whoever shows it,
so a profile can never carry a `javascript:` address or a link to somewhere else.

`packages/api-client/src/contacts.ts` holds the same rules for the form and the demo mode;
`tests/data/contacts.json` is read by the tests of both.
"""

import re
from typing import Final, Literal
from urllib.parse import unquote, urlsplit

Service = Literal["github", "linkedin", "telegram", "whatsapp"]
SERVICES: Final[tuple[Service, ...]] = ("github", "linkedin", "telegram", "whatsapp")
CONTACT_MAX: Final = 200
URL_MAX: Final = 300

_PREFIXES: Final[dict[Service, re.Pattern[str]]] = {
    "github": re.compile(r"^(?:https?://)?(?:www\.)?github\.com/", re.I),
    "linkedin": re.compile(r"^(?:https?://)?(?:[a-z]{2,3}\.)?linkedin\.com/in/", re.I),
    "telegram": re.compile(r"^(?:https?://)?(?:t\.me|telegram\.me)/", re.I),
    "whatsapp": re.compile(r"^(?:https?://)?wa\.me/", re.I),
}
_HANDLES: Final[dict[Service, re.Pattern[str]]] = {
    "github": re.compile(r"[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}"),
    "linkedin": re.compile(r"[\w-]{3,100}"),
    "telegram": re.compile(r"[A-Za-z][A-Za-z0-9_]{4,31}"),
    "whatsapp": re.compile(r"[1-9][0-9]{9,14}"),
}


def normalize(service: Service, text: str) -> str | None:
    """The handle in `text`, or None when there is no valid one."""
    value = _PREFIXES[service].sub("", text.strip(), count=1)
    if service == "whatsapp":
        value = re.sub(r"[\s()+.-]", "", value)
        # A number typed the local way: 8 700 ... is +7 700 ...
        if len(value) == 11 and value.startswith("8"):
            value = "7" + value[1:]
    else:
        value = re.split(r"[/?#]", value, maxsplit=1)[0].removeprefix("@")
        if service == "linkedin":
            value = unquote(value)
    return value if _HANDLES[service].fullmatch(value) else None


def normalize_url(text: str) -> str | None:
    """A project link: http(s) with a real host name, `https://` added when missing."""
    value = text.strip()
    if not re.match(r"^[a-z][a-z0-9+.-]*:", value, re.I) or re.match(r"^[^/:]+:\d", value):
        value = "https://" + value
    if len(value) > URL_MAX or re.search(r"[\s\\<>\"]", value):
        return None
    try:
        parts = urlsplit(value)
        host = parts.hostname or ""
    except ValueError:
        return None
    if parts.scheme.lower() not in {"http", "https"} or parts.username is not None:
        return None
    return value if re.fullmatch(r"(?:[\w-]+\.)+[^\W\d_][\w-]+", host) else None
