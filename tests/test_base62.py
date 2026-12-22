import pytest

from app.service import decode_base62, encode_base62


@pytest.mark.parametrize(
    ("value", "expected"),
    [(0, "0"), (1, "1"), (61, "z"), (62, "10"), (3844, "100")],
)
def test_encode_base62_known_values(value: int, expected: str) -> None:
    assert encode_base62(value) == expected


@pytest.mark.parametrize("value", [0, 1, 61, 62, 3844, 2**64 - 1])
def test_base62_round_trip(value: int) -> None:
    assert decode_base62(encode_base62(value)) == value


@pytest.mark.parametrize("value", [-1, -62])
def test_encode_rejects_negative_values(value: int) -> None:
    with pytest.raises(ValueError):
        encode_base62(value)


@pytest.mark.parametrize("code", ["", "abc!", "A B"])
def test_decode_rejects_invalid_codes(code: str) -> None:
    with pytest.raises(ValueError):
        decode_base62(code)
