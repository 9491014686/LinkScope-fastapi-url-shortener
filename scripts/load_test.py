import argparse
import asyncio
import os
import statistics
import time

import httpx


async def run_load_test(
    base_url: str,
    short_code: str | None,
    total_requests: int,
    concurrency: int,
) -> None:
    limits = httpx.Limits(
        max_connections=concurrency,
        max_keepalive_connections=concurrency,
    )
    timeout = httpx.Timeout(30.0)
    async with httpx.AsyncClient(
        base_url=base_url.rstrip("/"),
        follow_redirects=False,
        limits=limits,
        timeout=timeout,
    ) as client:
        if short_code is None:
            response = await client.post(
                "/api/shorten", json={"url": "https://example.com/load-test"}
            )
            response.raise_for_status()
            short_code = response.json()["short_code"]

        semaphore = asyncio.Semaphore(concurrency)
        latencies: list[float] = []
        statuses: list[int] = []
        failures = 0

        async def hit() -> None:
            nonlocal failures
            async with semaphore:
                started = time.perf_counter()
                try:
                    response = await client.get(f"/{short_code}")
                    latencies.append((time.perf_counter() - started) * 1000)
                    statuses.append(response.status_code)
                except httpx.HTTPError as exc:
                    failures += 1
                    print(f"Request failed: {exc}")

        started = time.perf_counter()
        await asyncio.gather(*(hit() for _ in range(total_requests)))
        elapsed = time.perf_counter() - started

    ordered = sorted(latencies)
    percentile = lambda fraction: ordered[
        min(int(fraction * (len(ordered) - 1)), len(ordered) - 1)
    ] if ordered else 0.0
    print(f"Short code: {short_code}")
    print(f"Requests: {total_requests}; completed: {len(latencies)}; failed: {failures}")
    print(f"Elapsed: {elapsed:.2f}s; throughput: {total_requests / elapsed:.1f} req/s")
    if latencies:
        print(
            "Latency (ms): "
            f"mean={statistics.mean(latencies):.2f}, "
            f"p50={percentile(0.50):.2f}, "
            f"p95={percentile(0.95):.2f}, "
            f"p99={percentile(0.99):.2f}, "
            f"max={max(latencies):.2f}"
        )
        print(f"HTTP statuses: {dict(sorted((s, statuses.count(s)) for s in set(statuses)))}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Load test a URL shortener.")
    parser.add_argument(
        "--base-url",
        default=os.getenv("BASE_URL", "http://127.0.0.1:8000"),
        help="Running URL shortener base URL",
    )
    parser.add_argument("--short-code", help="Existing short code to exercise")
    parser.add_argument("--requests", type=int, default=10_000)
    parser.add_argument("--concurrency", type=int, default=100)
    args = parser.parse_args()
    if args.requests < 1 or args.concurrency < 1:
        parser.error("--requests and --concurrency must both be positive")
    asyncio.run(
        run_load_test(
            args.base_url,
            args.short_code,
            args.requests,
            args.concurrency,
        )
    )


if __name__ == "__main__":
    main()
