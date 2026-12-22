from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.models import URL
from app.service import encode_base62


@pytest.fixture
def client():
    application = create_app(
        "sqlite://",
        settings=Settings(
            database_url="sqlite://",
            base_url="http://testserver",
            default_ttl_days=30,
        ),
    )
    with TestClient(application) as test_client:
        yield test_client


def test_health_check(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "url-shortener"}


def test_create_and_redirect_with_click_analytics(client: TestClient) -> None:
    created = client.post(
        "/api/shorten",
        json={"url": "https://example.com/path", "custom_alias": "my-link"},
    )
    assert created.status_code == 201
    body = created.json()
    assert body["short_code"] == "my-link"
    assert body["short_url"] == "http://testserver/my-link"
    assert body["target_url"] == "https://example.com/path"

    redirected = client.get(
        "/my-link",
        headers={
            "referer": "https://news.example/",
            "user-agent": "pytest-client",
        },
        follow_redirects=False,
    )
    assert redirected.status_code == 307
    assert redirected.headers["location"] == "https://example.com/path"

    analytics = client.get("/api/analytics/my-link")
    assert analytics.status_code == 200
    data = analytics.json()
    assert data["total_clicks"] == 1
    assert data["recent_clicks"][0]["referrer"] == "https://news.example/"
    assert data["recent_clicks"][0]["user_agent"] == "pytest-client"
    assert data["referrer_breakdown"] == [
        {"referrer": "https://news.example/", "clicks": 1}
    ]


def test_duplicate_custom_alias_returns_conflict(client: TestClient) -> None:
    payload = {"url": "https://example.com", "custom_alias": "same-link"}
    assert client.post("/api/shorten", json=payload).status_code == 201
    response = client.post("/api/shorten", json=payload)
    assert response.status_code == 409


@pytest.mark.parametrize("alias", ["ab", "bad alias", "bad!", "a" * 21])
def test_invalid_custom_alias_is_rejected(client: TestClient, alias: str) -> None:
    response = client.post(
        "/api/shorten",
        json={"url": "https://example.com", "custom_alias": alias},
    )
    assert response.status_code == 422


def test_generated_code_retries_existing_collision(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    session_factory = client.app.state.session_factory
    collided, available = 123456, 789012
    with session_factory() as db:
        db.add(
            URL(
                short_code=encode_base62(collided),
                target_url="https://existing.example/",
                expires_at=None,
            )
        )
        db.commit()

    values = iter([collided, available])
    monkeypatch.setattr("app.service.secrets.randbits", lambda _bits: next(values))
    response = client.post("/api/shorten", json={"url": "https://new.example/"})
    assert response.status_code == 201
    assert response.json()["short_code"] == encode_base62(available)


def test_expired_urls_return_gone_and_missing_urls_return_not_found(
    client: TestClient,
) -> None:
    with client.app.state.session_factory() as db:
        db.add(
            URL(
                short_code="expired-link",
                target_url="https://example.com/",
                expires_at=datetime.now(UTC) - timedelta(hours=1),
            )
        )
        db.commit()

    assert client.get("/expired-link").status_code == 410
    assert client.get("/does-not-exist").status_code == 404


def test_expiry_can_be_set_in_hours(client: TestClient) -> None:
    response = client.post(
        "/api/shorten",
        json={"url": "https://example.com", "expires_in_hours": 2},
    )
    assert response.status_code == 201
    expires_at = datetime.fromisoformat(response.json()["expires_at"])
    assert datetime.now(UTC) < expires_at.replace(tzinfo=UTC)


def test_dashboard_renders_analytics(client: TestClient) -> None:
    client.post(
        "/api/shorten",
        json={"url": "https://example.com", "custom_alias": "dash-link"},
    )
    response = client.get("/dashboard/dash-link")
    assert response.status_code == 200
    assert "Short link analytics" in response.text
    assert "dash-link" in response.text


def test_dashboard_api_lifecycle(client: TestClient) -> None:
    created = client.post(
        "/api/urls",
        json={"long_url": "https://example.com/dashboard", "ttl_days": 14},
    )
    assert created.status_code == 201
    url = created.json()
    assert url["long_url"] == "https://example.com/dashboard"
    assert url["clicks"] == 0
    assert url["expires_at"] is not None

    listing = client.get("/api/urls?page=1")
    assert listing.status_code == 200
    assert listing.json()["page_size"] == 20
    assert listing.json()["total"] == 1
    assert listing.json()["items"][0]["id"] == url["id"]

    redirected = client.get(
        f"/{url['short_code']}",
        follow_redirects=False,
    )
    assert redirected.status_code == 307

    redirect_check = client.get(
        f"/api/urls/{url['short_code']}/redirect"
    )
    assert redirect_check.status_code == 200
    assert redirect_check.json()["target_url"] == url["long_url"]

    stats = client.get(f"/api/urls/{url['id']}/stats")
    assert stats.status_code == 200
    assert stats.json()["clicks"] == 1
    assert len(stats.json()["clicks_by_day"]) == 7
    assert sum(day["clicks"] for day in stats.json()["clicks_by_day"]) == 1

    deleted = client.delete(f"/api/urls/{url['id']}")
    assert deleted.status_code == 204
    assert client.get("/api/urls").json()["total"] == 0
    assert client.get(f"/api/urls/{url['id']}/stats").status_code == 404
    assert client.get(f"/{url['short_code']}").status_code == 404


@pytest.mark.parametrize("ttl_days", [0, 366])
def test_dashboard_api_rejects_invalid_ttl(
    client: TestClient, ttl_days: int
) -> None:
    response = client.post(
        "/api/urls",
        json={"long_url": "https://example.com/", "ttl_days": ttl_days},
    )
    assert response.status_code == 422
