"""Contacts and photos of a profile (DF5): pure rules, no database.

`data/contacts.json` is shared with `packages/api-client/src/contacts.test.ts`, so the form,
the demo mode and the API cannot disagree about what a valid contact is.
"""

import json
from pathlib import Path
from typing import Any

import pytest

from app.profiles import photo
from app.profiles.contacts import Service, normalize, normalize_url

CASES: dict[str, Any] = json.loads(
    (Path(__file__).parent / "data" / "contacts.json").read_text("utf-8")
)


@pytest.mark.parametrize(("service", "text", "handle"), CASES["valid"])
def test_a_link_an_at_name_and_a_bare_name_give_the_handle(
    service: Service, text: str, handle: str
) -> None:
    assert normalize(service, text) == handle
    assert normalize(service, handle) == handle  # saving again changes nothing


@pytest.mark.parametrize(("service", "text"), CASES["invalid"])
def test_anything_else_is_refused(service: Service, text: str) -> None:
    assert normalize(service, text) is None


@pytest.mark.parametrize(("text", "url"), CASES["valid_urls"])
def test_project_links(text: str, url: str) -> None:
    assert normalize_url(text) == url


@pytest.mark.parametrize("text", [*CASES["invalid_urls"], "https://e.com/" + "a" * 300])
def test_project_links_lead_to_a_public_website_only(text: str) -> None:
    assert normalize_url(text) is None


def segment(marker: int, payload: bytes) -> bytes:
    return bytes((0xFF, marker)) + (len(payload) + 2).to_bytes(2) + payload


def jpeg(width: int = 320, height: int = 320, *extra: bytes, body: bytes = b"scan") -> bytes:
    """Enough of a JPEG for the checks: headers are real, the image data is not."""
    size = b"\x08" + height.to_bytes(2) + width.to_bytes(2) + b"\x03" + b"\x00" * 9
    return (
        b"\xff\xd8"
        + segment(0xE0, b"JFIF\x00")
        + b"".join(extra)
        + segment(0xC0, size)
        + segment(0xDA, b"\x00")
        + body
        + b"\xff\xd9"
    )


def test_metadata_is_cut_out() -> None:
    exif = segment(0xE1, b"Exif\x00\x00 GPS 43.2,76.9")
    comment = segment(0xFE, b"made by somebody")
    assert photo.clean_jpeg(jpeg(320, 320, exif, comment)) == jpeg()


def test_colour_headers_stay() -> None:
    adobe = segment(0xEE, b"Adobe")
    assert photo.clean_jpeg(jpeg(320, 320, adobe)) == jpeg(320, 320, adobe)


@pytest.mark.parametrize(
    "raw",
    [
        b"",
        b"\xff\xd8\xff\xd9",
        b"<svg onload=alert(1)>",
        b"\x89PNG\r\n\x1a\n" + b"\x00" * 50,
        jpeg(513, 10),
        jpeg(10, 65_000),
        jpeg(0, 10),
        jpeg()[:-2],  # cut off
        jpeg(320, 320, segment(0xC0, b"\x08\xff\xff\xff\xff\x03")),  # two sizes
        jpeg(320, 320, b"\xff\xe1\xff\xff"),  # a segment longer than the file
        jpeg(body=b"x" * photo.MAX_BYTES),
    ],
)
def test_other_files_are_refused(raw: bytes) -> None:
    assert photo.clean_jpeg(raw) is None


def test_data_url_round_trip() -> None:
    url = photo.to_data_url(jpeg())
    assert photo.from_data_url(url) == jpeg()
    assert photo.from_data_url(url.replace("jpeg", "svg+xml")) is None
    assert photo.from_data_url(photo.PREFIX + "%%%") is None
