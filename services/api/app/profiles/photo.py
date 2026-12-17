"""The profile photo: a small JPEG, checked and stripped without an image library.

The browser crops and shrinks the photo before sending it (`apps/web`), but anybody can
call the API directly, so the server trusts nothing:

- only JPEG, up to `MAX_BYTES` and `MAX_SIDE` pixels a side: a tiny file that unpacks into
  a gigapixel picture would freeze the browser of everyone who opens the profile;
- every metadata segment is cut out (EXIF, XMP, comments): a phone writes the place where
  the photo was taken there.
"""

import base64
import binascii
from typing import Final

MAX_BYTES: Final = 100_000
MAX_SIDE: Final = 512
# base64 of MAX_BYTES, with the data URL prefix.
MAX_TEXT: Final = MAX_BYTES * 4 // 3 + 64
PREFIX: Final = "data:image/jpeg;base64,"

_SOF: Final = frozenset(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}
_SOS, _EOI, _COM, _APP0, _APP14 = 0xDA, 0xD9, 0xFE, 0xE0, 0xEE


def clean_jpeg(raw: bytes) -> bytes | None:
    """The same picture without metadata, or None when it is not an acceptable JPEG."""
    if len(raw) > MAX_BYTES or raw[:2] != b"\xff\xd8" or not raw.endswith(b"\xff\xd9"):
        return None
    out = bytearray(raw[:2])
    at, sized = 2, False
    while at + 4 <= len(raw):
        if raw[at] != 0xFF:
            return None
        marker = raw[at + 1]
        if marker == 0xFF:  # fill byte
            at += 1
            continue
        if marker == _EOI or 0xD0 <= marker <= 0xD8 or marker < 0xC0:
            return None  # nothing like this may stand before the image data
        size = int.from_bytes(raw[at + 2 : at + 4])
        segment = raw[at : at + 2 + size]
        if size < 2 or len(segment) != size + 2:
            return None
        if marker in _SOF:
            if sized or size < 8:
                return None
            height = int.from_bytes(segment[5:7])
            width = int.from_bytes(segment[7:9])
            if not (0 < height <= MAX_SIDE and 0 < width <= MAX_SIDE):
                return None
            sized = True
        if marker == _SOS:
            return bytes(out) + raw[at:] if sized else None
        # JFIF and Adobe say how to read the colours; the other APPn and COM are metadata.
        metadata = marker == _COM or (
            _APP0 < marker <= 0xEF and marker != _APP14  # APP1..APP15
        )
        if not metadata:
            out += segment
        at += 2 + size
    return None


def from_data_url(text: str) -> bytes | None:
    if not text.startswith(PREFIX):
        return None
    try:
        raw = base64.b64decode(text[len(PREFIX) :], validate=True)
    except (binascii.Error, ValueError):
        return None
    return clean_jpeg(raw)


def to_data_url(photo: bytes) -> str:
    return PREFIX + base64.b64encode(photo).decode("ascii")
