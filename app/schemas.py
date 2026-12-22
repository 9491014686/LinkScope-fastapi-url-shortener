from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, HttpUrl


class ShortenRequest(BaseModel):
    url: HttpUrl
    custom_alias: str | None = Field(
        default=None, pattern=r"^[A-Za-z0-9_-]{3,20}$"
    )
    expires_in_hours: float | None = Field(default=None, gt=0)


class ShortenResponse(BaseModel):
    short_code: str
    short_url: str
    target_url: HttpUrl
    created_at: datetime
    expires_at: datetime | None

    model_config = ConfigDict(from_attributes=True)


class ClickEventResponse(BaseModel):
    timestamp: datetime
    referrer: str | None
    user_agent: str | None

    model_config = ConfigDict(from_attributes=True)


class ReferrerCount(BaseModel):
    referrer: str
    clicks: int


class AnalyticsResponse(BaseModel):
    short_code: str
    target_url: HttpUrl
    total_clicks: int
    created_at: datetime
    expires_at: datetime | None
    recent_clicks: list[ClickEventResponse]
    referrer_breakdown: list[ReferrerCount]


class URLCreateRequest(BaseModel):
    long_url: HttpUrl
    ttl_days: int = Field(default=30, ge=1, le=365)


class URLResponse(BaseModel):
    id: int
    short_code: str
    short_url: str
    long_url: HttpUrl
    clicks: int
    created_at: datetime
    expires_at: datetime | None

    model_config = ConfigDict(from_attributes=True)


class URLListResponse(BaseModel):
    items: list[URLResponse]
    page: int
    page_size: int
    total: int


class DailyClickCount(BaseModel):
    date: date
    clicks: int


class URLStatsResponse(URLResponse):
    clicks_by_day: list[DailyClickCount]


class RedirectCheckResponse(BaseModel):
    short_url: str
    target_url: HttpUrl
