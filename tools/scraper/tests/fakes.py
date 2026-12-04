"""A site and a clock that exist only in the tests. Nothing here touches the network."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from compforge_scraper.fetch import Reply


def html(text: str, status: int = 200, **headers: str) -> Reply:
    return Reply(status, {"content-type": "text/html; charset=UTF-8", **headers}, text.encode("utf-8"))


class FakeWorld:
    """A clock that moves only when somebody sleeps, and a site that answers from a list."""

    def __init__(self, host: str, robots: str) -> None:
        self.host = host
        self.robots_url = f"https://{host}/robots.txt"
        self.seconds = 0.0
        self.slept: list[float] = []
        self.answers: dict[str, list[Reply | Exception]] = {self.robots_url: [Reply(200, {"content-type": "text/plain"}, robots.encode())]}
        #: (second it was asked, address, headers)
        self.asked: list[tuple[float, str, dict[str, str]]] = []

    def clock(self) -> float:
        return self.seconds

    def sleep(self, seconds: float) -> None:
        self.slept.append(seconds)
        self.seconds += seconds

    def now(self) -> datetime:
        return datetime(2026, 12, 3, 12, 0, tzinfo=timezone.utc) + timedelta(seconds=self.seconds)

    def answer(self, path: str, *replies: Reply | Exception) -> str:
        """What the site says when `path` is asked for: the replies one after the other, the last one for good."""
        url = path if path.startswith("https://") else f"https://{self.host}{path}"
        self.answers[url] = list(replies)
        return url

    def transport(self, url: str, headers: dict[str, str], _timeout: float) -> Reply:
        self.asked.append((self.seconds, url, dict(headers)))
        queue = self.answers.get(url)
        if not queue:
            return Reply(404, {}, b"")
        reply = queue[0] if len(queue) == 1 else queue.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply

    def urls(self) -> list[str]:
        return [url for _second, url, _headers in self.asked]

    def network(self) -> dict[str, Any]:
        """What a Fetcher (or the command line's `network`) takes in place of the real site and clock."""
        return {"transport": self.transport, "clock": self.clock, "sleep": self.sleep, "now": self.now}
