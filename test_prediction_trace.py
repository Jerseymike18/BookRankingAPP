"""Offline checks for correlation, privacy, concurrent workers and retries."""
import asyncio
from concurrent.futures import ThreadPoolExecutor
import json
from unittest import IsolatedAsyncioTestCase, main
from uuid import uuid4

import httpx
import prediction_trace as timing


class TraceTests(IsolatedAsyncioTestCase):
    async def call(self, app, header):
        scope = {"type": "http", "method": "POST", "headers": [(b"x-ledger-trace", header)]}
        await timing.TraceRequests(app)(scope, None, None)
        self.assertIsNone(timing._current.get())

    async def test_untraced(self):
        async def app(*args):
            self.assertEqual(timing.client_options(), {})
            timing.emit("unused")

        with self.assertNoLogs(timing._log, "INFO"):
            await self.call(app, b"")
            await self.call(app, b"private title")

    async def test_parallel_workers(self):
        run = str(uuid4())
        with ThreadPoolExecutor(2) as pool, self.assertLogs(timing._log, "INFO") as logs:
            async def app(*args):
                await asyncio.sleep(0)
                await asyncio.wrap_future(timing.submit(pool, timing.emit, "worker"))

            await asyncio.gather(*(self.call(app, f"{run}/{i}".encode()) for i in range(5)))
        records = [json.loads(r.getMessage().split(" ", 1)[1]) for r in logs.records]
        self.assertEqual({r["run"] for r in records}, {run})
        self.assertEqual(len({r["request"] for r in records}), 5)
        for i in range(5):
            events = [r for r in records if r["candidate"] == i]
            self.assertEqual(len({r["request"] for r in events}), 1)
            self.assertEqual({r["stage"] for r in events},
                             {"start", "response", "review_accepted", "review_wait", "worker"})

    async def test_retry_and_error_privacy(self):
        @timing.timed
        def fail():
            raise ValueError("private title")

        async def app(*args):
            with timing.client_options()["http_client"] as client:
                for retry in range(2):
                    request = httpx.Request("POST", "https://example.invalid",
                                            headers={"x-stainless-retry-count": str(retry)})
                    client.event_hooks["request"][0](request)
                    client.event_hooks["response"][0](httpx.Response(429, request=request))
            with self.assertRaises(ValueError):
                fail()

        with self.assertLogs(timing._log, "INFO") as logs:
            await self.call(app, f"{uuid4()}/1".encode())
        output = str(logs.output)
        for field in ('"retry": 0', '"retry": 1', '"status": 429', 'ValueError'):
            self.assertIn(field, output)
        self.assertNotIn("private title", output)


if __name__ == "__main__":
    main()
