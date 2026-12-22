# URL Shortener with Analytics

A synchronous FastAPI service backed by SQLAlchemy 2 and SQLite by default. It creates collision-resistant Base62 short codes, accepts optional custom aliases, tracks each redirect as a click event, and provides JSON and HTML analytics.

## Architecture

- `app/main.py` creates the FastAPI application, initializes schema during lifespan startup, owns the routes, and maps service/database errors to HTTP responses.
- `app/database.py` creates the SQLAlchemy engine and session factory. SQLite foreign-key enforcement is enabled; PostgreSQL works by setting `DATABASE_URL` to a `postgresql+psycopg://...` connection URL.
- `app/service.py` contains Base62 conversion, alias validation, unique-code retries and atomic click counter/event writes.
- `app/models.py` defines indexed URL/expiration columns and click-event persistence.
- By default, links expire after `DEFAULT_TTL_DAYS` (30). A positive `expires_in_hours` on creation overrides that default. Set `DEFAULT_TTL_DAYS=0` to disable the default expiration.
- Generated short codes use 64 bits of cryptographic randomness and retry on both observed and concurrent uniqueness collisions. Custom aliases are unique and duplicates return `409 Conflict`.
- Click counts are incremented with one SQL `UPDATE` and the matching event is committed in the same transaction. The redirect uses `307 Temporary Redirect`.

## API

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/shorten` | Create a short URL |
| `GET` | `/{short_code}` | Track a click and redirect |
| `GET` | `/api/analytics/{short_code}` | Return click totals, recent events and referrer breakdown |
| `GET` | `/dashboard/{short_code}` | Render the analytics dashboard |

Example request:

```json
{
  "url": "https://example.com/articles/hello",
  "custom_alias": "hello-world",
  "expires_in_hours": 72
}
```

`custom_alias` is optional and must be 3–20 ASCII letters, numbers, hyphens or underscores. `expires_in_hours` must be positive. The `url` field accepts valid HTTP or HTTPS URLs. Missing codes return `404`; expired codes return `410`.

## Local setup

Commands below assume the terminal is in the `url-shortener` folder and Python 3.11 or newer is installed:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
pytest -q
uvicorn app.main:app --reload
```

Set configuration with environment variables before starting the server:

```powershell
$env:DATABASE_URL = "sqlite:///./shortener.db"
$env:BASE_URL = "http://localhost:8000"
$env:DEFAULT_TTL_DAYS = "30"
```

For PostgreSQL, install the included psycopg driver and set, for example:

```powershell
$env:DATABASE_URL = "postgresql+psycopg://user:password@localhost:5432/shortener"
```

Create a link and follow the returned `short_url`. Open `/dashboard/{short_code}` to view analytics. The OpenAPI UI is available at `/docs`.

## Admin dashboard

The React/TypeScript admin dashboard is in `dashboard/`. Start the API as above, then
in a second terminal run:

```powershell
cd dashboard
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. The dashboard uses the `/api/urls` endpoints for
paginated link management, seven-day click stats, soft deletion, and redirect checks.
Set `VITE_API_BASE_URL` when the API is hosted somewhere other than
`http://127.0.0.1:8000`.

## Docker

Build and run with Docker Compose:

```powershell
docker compose up --build
```

Or build and run the image directly:

```powershell
docker build -t url-shortener .
docker run --rm -p 8000:8000 -e BASE_URL=http://localhost:8000 -v shortener-data:/data url-shortener
```

Compose persists the default SQLite database in the `shortener-data` volume. Configure a PostgreSQL service by setting `DATABASE_URL` in the environment before `docker compose up`.

## Load test

With the service running, the script creates a temporary link unless `--short-code` is supplied, then sends 10,000 concurrent redirect requests by default:

```powershell
python scripts\load_test.py
python scripts\load_test.py --base-url http://127.0.0.1:8000 --short-code hello-world --requests 10000 --concurrency 100
```

The script reports completion/failure counts, throughput, and mean/p50/p95/p99/max response latency.

## Tests

Run the API and Base62 test suite with `pytest -q`.

Expected output placeholder:

```text
26 passed
```
