import logging
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.templating import Jinja2Templates
from sqlalchemy import func, inspect, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import Base, create_database_engine, create_session_factory, get_db
from app.models import URL, ClickEvent
from app.schemas import (
    AnalyticsResponse,
    ClickEventResponse,
    DailyClickCount,
    RedirectCheckResponse,
    ReferrerCount,
    ShortenRequest,
    ShortenResponse,
    URLCreateRequest,
    URLListResponse,
    URLResponse,
    URLStatsResponse,
)
from app.service import (
    ShortenerError,
    create_short_url,
    record_click,
    referrer_counts,
)

logger = logging.getLogger(__name__)
templates = Jinja2Templates(directory=str(Path(__file__).parent / "templates"))


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


def _optional_as_utc(value: datetime | None) -> datetime | None:
    return _as_utc(value) if value is not None else None


def create_app(
    database_url: str | None = None,
    *,
    settings: Settings | None = None,
) -> FastAPI:
    app_settings = settings or get_settings()
    engine = create_database_engine(database_url or app_settings.database_url)
    session_factory = create_session_factory(engine)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        Base.metadata.create_all(bind=engine)
        if "deleted_at" not in {
            column["name"] for column in inspect(engine).get_columns("urls")
        }:
            with engine.begin() as connection:
                connection.execute(
                    text("ALTER TABLE urls ADD COLUMN deleted_at TIMESTAMP")
                )
        yield
        engine.dispose()

    application = FastAPI(
        title="URL Shortener",
        version="1.0.0",
        description="Shorten URLs and inspect click analytics.",
        lifespan=lifespan,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
        ],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    application.state.settings = app_settings
    application.state.session_factory = session_factory

    @application.exception_handler(ShortenerError)
    async def shortener_error_handler(_request: Request, exc: ShortenerError):
        from fastapi.responses import JSONResponse

        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})

    @application.exception_handler(SQLAlchemyError)
    async def database_error_handler(_request: Request, exc: SQLAlchemyError):
        logger.exception("Database request failed", exc_info=exc)
        from fastapi.responses import JSONResponse

        return JSONResponse(
            status_code=500, content={"detail": "A database error occurred."}
        )

    def db_dependency(request: Request):
        yield from get_db(request.app.state.session_factory)

    @application.post(
        "/api/shorten", response_model=ShortenResponse, status_code=201
    )
    def shorten(
        payload: ShortenRequest,
        request: Request,
        db: Annotated[Session, Depends(db_dependency)],
    ):
        record = create_short_url(
            db,
            payload,
            default_ttl_days=request.app.state.settings.default_ttl_days,
        )
        base_url = request.app.state.settings.base_url.rstrip("/")
        return ShortenResponse(
            short_code=record.short_code,
            short_url=f"{base_url}/{record.short_code}",
            target_url=record.target_url,
            created_at=_as_utc(record.created_at),
            expires_at=_optional_as_utc(record.expires_at),
        )

    def as_url_response(record: URL, request: Request) -> URLResponse:
        base_url = request.app.state.settings.base_url.rstrip("/")
        return URLResponse(
            id=record.id,
            short_code=record.short_code,
            short_url=f"{base_url}/{record.short_code}",
            long_url=record.target_url,
            clicks=record.click_count,
            created_at=_as_utc(record.created_at),
            expires_at=_optional_as_utc(record.expires_at),
        )

    @application.get("/api/urls", response_model=URLListResponse)
    def list_urls(
        request: Request,
        db: Annotated[Session, Depends(db_dependency)],
        page: int = 1,
    ):
        if page < 1:
            raise HTTPException(status_code=422, detail="Page must be at least 1.")
        page_size = 20
        active_urls = select(URL).where(URL.deleted_at.is_(None))
        total = db.scalar(
            select(func.count()).select_from(active_urls.subquery())
        ) or 0
        records = db.scalars(
            active_urls.order_by(URL.created_at.desc(), URL.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
        return URLListResponse(
            items=[as_url_response(record, request) for record in records],
            page=page,
            page_size=page_size,
            total=total,
        )

    @application.post(
        "/api/urls", response_model=URLResponse, status_code=201
    )
    def create_url(
        payload: URLCreateRequest,
        request: Request,
        db: Annotated[Session, Depends(db_dependency)],
    ):
        record = create_short_url(
            db,
            ShortenRequest(
                url=payload.long_url,
                expires_in_hours=payload.ttl_days * 24,
            ),
            default_ttl_days=0,
        )
        return as_url_response(record, request)

    @application.get(
        "/api/urls/{url_id}/stats", response_model=URLStatsResponse
    )
    def url_stats(
        url_id: int,
        request: Request,
        db: Annotated[Session, Depends(db_dependency)],
    ):
        record = db.scalar(
            select(URL).where(URL.id == url_id, URL.deleted_at.is_(None))
        )
        if record is None:
            raise HTTPException(status_code=404, detail="Short URL not found.")

        today = datetime.now(UTC).date()
        first_day = today - timedelta(days=6)
        daily_counts = {first_day + timedelta(days=offset): 0 for offset in range(7)}
        timestamps = db.scalars(
            select(ClickEvent.timestamp).where(
                ClickEvent.url_id == record.id,
                ClickEvent.timestamp >= datetime.combine(
                    first_day, datetime.min.time(), tzinfo=UTC
                ),
            )
        )
        for timestamp in timestamps:
            click_day = _as_utc(timestamp).date()
            if click_day in daily_counts:
                daily_counts[click_day] += 1

        return URLStatsResponse(
            **as_url_response(record, request).model_dump(),
            clicks_by_day=[
                DailyClickCount(date=day, clicks=count)
                for day, count in daily_counts.items()
            ],
        )

    @application.delete("/api/urls/{url_id}", status_code=204)
    def delete_url(
        url_id: int, db: Annotated[Session, Depends(db_dependency)]
    ):
        record = db.scalar(
            select(URL).where(URL.id == url_id, URL.deleted_at.is_(None))
        )
        if record is None:
            raise HTTPException(status_code=404, detail="Short URL not found.")
        record.deleted_at = datetime.now(UTC)
        db.commit()

    @application.get(
        "/api/urls/{short_code}/redirect",
        response_model=RedirectCheckResponse,
    )
    def check_redirect(
        short_code: str,
        request: Request,
        db: Annotated[Session, Depends(db_dependency)],
    ):
        record = db.scalar(
            select(URL).where(
                URL.short_code == short_code,
                URL.deleted_at.is_(None),
            )
        )
        if record is None:
            raise HTTPException(status_code=404, detail="Short URL not found.")
        expires_at = record.expires_at
        if expires_at is not None and _as_utc(expires_at) <= datetime.now(UTC):
            raise HTTPException(status_code=410, detail="Short URL has expired.")
        base_url = request.app.state.settings.base_url.rstrip("/")
        return RedirectCheckResponse(
            short_url=f"{base_url}/{record.short_code}",
            target_url=record.target_url,
        )

    @application.get("/health", tags=["health"])
    def health_check():
        return {"status": "ok", "service": "url-shortener"}

    @application.get("/{short_code}")
    def redirect_short_url(
        short_code: str,
        request: Request,
        db: Annotated[Session, Depends(db_dependency)],
    ):
        record = db.scalar(
            select(URL).where(
                URL.short_code == short_code,
                URL.deleted_at.is_(None),
            )
        )
        if record is None:
            raise HTTPException(status_code=404, detail="Short URL not found.")

        now = datetime.now(UTC)
        expires_at = record.expires_at
        if expires_at is not None:
            if expires_at.tzinfo is None:
                expires_at = expires_at.replace(tzinfo=UTC)
            if expires_at <= now:
                raise HTTPException(status_code=410, detail="Short URL has expired.")

        try:
            record_click(
                db,
                record,
                referrer=request.headers.get("referer"),
                user_agent=request.headers.get("user-agent"),
            )
        except LookupError:
            raise HTTPException(status_code=410, detail="Short URL has expired.")
        return RedirectResponse(url=record.target_url, status_code=307)

    def get_analytics(db: Session, short_code: str) -> AnalyticsResponse:
        record = db.scalar(
            select(URL).where(
                URL.short_code == short_code,
                URL.deleted_at.is_(None),
            )
        )
        if record is None:
            raise HTTPException(status_code=404, detail="Short URL not found.")
        events = db.scalars(
            select(ClickEvent)
            .where(ClickEvent.url_id == record.id)
            .order_by(ClickEvent.timestamp.desc(), ClickEvent.id.desc())
            .limit(100)
        ).all()
        return AnalyticsResponse(
            short_code=record.short_code,
            target_url=record.target_url,
            total_clicks=record.click_count,
            created_at=_as_utc(record.created_at),
            expires_at=_optional_as_utc(record.expires_at),
            recent_clicks=[
                ClickEventResponse(
                    timestamp=_as_utc(event.timestamp),
                    referrer=event.referrer,
                    user_agent=event.user_agent,
                )
                for event in events
            ],
            referrer_breakdown=[
                ReferrerCount(referrer=referrer, clicks=count)
                for referrer, count in referrer_counts(db, record.id)
            ],
        )

    @application.get(
        "/api/analytics/{short_code}", response_model=AnalyticsResponse
    )
    def analytics(
        short_code: str, db: Annotated[Session, Depends(db_dependency)]
    ):
        return get_analytics(db, short_code)

    @application.get("/dashboard/{short_code}", response_class=HTMLResponse)
    def dashboard(
        short_code: str,
        request: Request,
        db: Annotated[Session, Depends(db_dependency)],
    ):
        analytics_data = get_analytics(db, short_code)
        return templates.TemplateResponse(
            request=request,
            name="dashboard.html",
            context={"analytics": analytics_data},
        )

    return application


app = create_app()
