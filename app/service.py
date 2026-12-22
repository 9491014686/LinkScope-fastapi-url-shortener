import re
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import ClickEvent, URL
from app.schemas import ShortenRequest

BASE62_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
CUSTOM_ALIAS_PATTERN = re.compile(r"^[A-Za-z0-9_-]{3,20}$")
MAX_COLLISION_ATTEMPTS = 8


class ShortenerError(Exception):
    status_code = 500
    detail = "The URL shortener could not complete the request."


class DuplicateAliasError(ShortenerError):
    status_code = 409
    detail = "That custom alias is already in use."


class CollisionExhaustedError(ShortenerError):
    status_code = 503
    detail = "A unique short code could not be generated. Please retry."


def encode_base62(value: int) -> str:
    if value < 0:
        raise ValueError("Base62 can only encode non-negative integers.")
    if value == 0:
        return BASE62_ALPHABET[0]

    encoded = []
    while value:
        value, remainder = divmod(value, len(BASE62_ALPHABET))
        encoded.append(BASE62_ALPHABET[remainder])
    return "".join(reversed(encoded))


def decode_base62(code: str) -> int:
    if not code:
        raise ValueError("A Base62 code cannot be empty.")

    decoded = 0
    for character in code:
        try:
            digit = BASE62_ALPHABET.index(character)
        except ValueError as exc:
            raise ValueError(f"Invalid Base62 character: {character!r}") from exc
        decoded = decoded * len(BASE62_ALPHABET) + digit
    return decoded


def validate_custom_alias(alias: str) -> str:
    if not CUSTOM_ALIAS_PATTERN.fullmatch(alias):
        raise ValueError(
            "Custom aliases must be 3-20 characters using letters, numbers, "
            "hyphens, or underscores."
        )
    return alias


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _expiry(request: ShortenRequest, default_ttl_days: int) -> datetime | None:
    now = _utc_now()
    if request.expires_in_hours is not None:
        return now + timedelta(hours=request.expires_in_hours)
    if default_ttl_days > 0:
        return now + timedelta(days=default_ttl_days)
    return None


def create_short_url(
    db: Session,
    request: ShortenRequest,
    *,
    default_ttl_days: int,
) -> URL:
    target_url = str(request.url)
    expires_at = _expiry(request, default_ttl_days)

    if request.custom_alias is not None:
        alias = validate_custom_alias(request.custom_alias)
        if db.scalar(select(URL.id).where(URL.short_code == alias)) is not None:
            raise DuplicateAliasError()
        record = URL(
            short_code=alias,
            target_url=target_url,
            expires_at=expires_at,
        )
        db.add(record)
        try:
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            if db.scalar(select(URL.id).where(URL.short_code == alias)) is not None:
                raise DuplicateAliasError() from exc
            raise
        db.refresh(record)
        return record

    for _attempt in range(MAX_COLLISION_ATTEMPTS):
        candidate = encode_base62(secrets.randbits(64))
        if db.scalar(select(URL.id).where(URL.short_code == candidate)) is not None:
            continue

        record = URL(
            short_code=candidate,
            target_url=target_url,
            expires_at=expires_at,
        )
        db.add(record)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            continue
        db.refresh(record)
        return record

    raise CollisionExhaustedError()


def record_click(
    db: Session,
    url: URL,
    *,
    referrer: str | None,
    user_agent: str | None,
) -> None:
    now = _utc_now()
    updated = db.execute(
        update(URL)
        .where(
            URL.id == url.id,
            (URL.expires_at.is_(None)) | (URL.expires_at > now),
        )
        .values(click_count=URL.click_count + 1)
        .execution_options(synchronize_session=False)
    )
    if updated.rowcount != 1:
        db.rollback()
        raise LookupError("This short URL has expired.")

    db.add(
        ClickEvent(
            url_id=url.id,
            timestamp=now,
            referrer=referrer,
            user_agent=user_agent,
        )
    )
    db.commit()


def referrer_counts(db: Session, url_id: int) -> list[tuple[str, int]]:
    rows = db.execute(
        select(ClickEvent.referrer, func.count(ClickEvent.id))
        .where(ClickEvent.url_id == url_id)
        .group_by(ClickEvent.referrer)
        .order_by(func.count(ClickEvent.id).desc(), ClickEvent.referrer)
    )
    return [(referrer or "(direct)", count) for referrer, count in rows]
