"""The one module that reaches the network (CLAUDE.md section 9).

A page is asked for once and kept on disk, so a crawl that stops can go on where it was,
and world.db can be built again with no network at all (`offline=True` never asks). A file
that is not a page (a club's crest, `get_file`) is asked for and kept the same way, as the
bytes the site sent.

The rules it keeps, whatever the caller asks for:

  - only the hosts it was given, only https, never an address with a query in it;
  - the host's robots.txt is read first and obeyed (the longest rule that matches wins,
    as RFC 9309 has it), and read again when the copy is a day old;
  - one request at a time, with a pause between two, and one crawl at a time;
  - it says who it is with a plain name: no browser disguise, no cookies, no contact
    details (Samer's decision of 3 Dec 2026);
  - a 429 or a 5xx is waited out for as long as the site says, a few times at most;
  - a refusal (403 and the like) stops the crawl there. It is reported, never worked around.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Callable, Iterable, Mapping

#: Who the program says it is. A generic name with no contact in it (CLAUDE.md section 9).
USER_AGENT = "football-data-reader/0.1 (personal use; one request at a time)"
#: The name robots.txt is asked about.
PRODUCT = "football-data-reader"

#: Seconds between the end of one answer and the next request. Nothing sets it lower than MIN_PAUSE.
DEFAULT_PAUSE = 3.0
MIN_PAUSE = 1.0
#: After a site asked to wait, the pause doubles for the rest of the run, up to this.
MAX_PAUSE = 60.0
#: A copy of robots.txt is good for a day (RFC 9309, section 2.4).
ROBOTS_MAX_AGE = 24 * 3600.0
#: How often one address is asked for when the site says "later", and the longest wait taken.
MAX_TRIES = 3
FIRST_WAIT = 30.0
MAX_WAIT = 300.0
#: A run asks for this many pages at most, so a mistake cannot turn into a flood.
DEFAULT_BUDGET = 300
TIMEOUT = 30.0
MAX_BYTES = 10_000_000
MAX_REDIRECTS = 3

LOCK_NAME = "crawl.lock"
LOG_NAME = "requests.jsonl"


class FetchError(Exception):
    """A page could not be had. The message says why, in words for whoever runs the crawl."""


class NotCached(FetchError):
    """Offline, and the page is not in the cache."""


class NotAllowed(FetchError):
    """Not an address this program may ask for: its own rules or the site's robots.txt say so."""


class Blocked(FetchError):
    """The site refused, or keeps saying "later". The crawl stops here and is reported."""


class Missing(FetchError):
    """The site says there is no such page (404 or 410)."""


@dataclass(frozen=True)
class Reply:
    """What came back for one request. Header names are lower case."""

    status: int
    headers: Mapping[str, str]
    body: bytes


@dataclass(frozen=True)
class Page:
    url: str
    text: str
    #: When it was read from the site, as UTC ("2026-12-03T21:04:11Z").
    fetched: str
    #: True when this run did not have to ask the site for it.
    cached: bool
    #: Where a redirect of the site led, when it did.
    final_url: str


@dataclass(frozen=True)
class File:
    """A file that is not a page: its bytes as the site sent them, unpacked when they came packed."""

    url: str
    body: bytes
    #: Its content type, as the site said it: "image/png".
    kind: str
    fetched: str
    cached: bool
    final_url: str


Transport = Callable[[str, Mapping[str, str], float], Reply]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Redirects come back as they are: the fetcher decides whether the new address is one it may ask for."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[no-untyped-def]
        return None


def http_transport(url: str, headers: Mapping[str, str], timeout: float) -> Reply:
    """One GET with nothing kept between requests: no cookies, no redirects followed."""
    request = urllib.request.Request(url, headers=dict(headers), method="GET")
    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(request, timeout=timeout) as response:
            return Reply(response.status, {k.lower(): v for k, v in response.headers.items()}, response.read(MAX_BYTES + 1))
    except urllib.error.HTTPError as e:
        try:
            body = e.read(MAX_BYTES + 1)
        except OSError:
            body = b""
        return Reply(e.code, {k.lower(): v for k, v in (e.headers.items() if e.headers is not None else [])}, body)


# ---------------------------------------------------------------------------
# robots.txt
# ---------------------------------------------------------------------------

_UNRESERVED = frozenset("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
_HEX = frozenset("0123456789abcdefABCDEF")


def _normal(path: str) -> str:
    """A path as RFC 9309 compares it: letters outside ASCII as %XX, escapes in capitals, and
    an escaped letter that needs no escape as itself ("%7E" is "~"; "%3A" stays, ":" is reserved)."""
    data = path.encode("utf-8")
    out: list[str] = []
    i = 0
    while i < len(data):
        byte = data[i]
        if byte == 0x25 and i + 2 < len(data) and chr(data[i + 1]) in _HEX and chr(data[i + 2]) in _HEX:
            char = chr(int(data[i + 1 : i + 3].decode("ascii"), 16))
            out.append(char if char in _UNRESERVED else "%" + data[i + 1 : i + 3].decode("ascii").upper())
            i += 3
        elif byte < 0x80:
            out.append(chr(byte))
            i += 1
        else:
            out.append(f"%{byte:02X}")
            i += 1
    return "".join(out)


def _rule_regex(pattern: str) -> re.Pattern[str]:
    """`*` is any run of characters, `$` at the end is the end of the address; all else is itself."""
    anchored = pattern.endswith("$")
    body = pattern[:-1] if anchored else pattern
    return re.compile("".join(".*" if part == "*" else re.escape(part) for part in re.split(r"(\*)", body)) + ("$" if anchored else ""))


@dataclass(frozen=True)
class _Group:
    agents: tuple[str, ...]
    #: (allow?, the pattern as written and normalised, the same as a regex)
    rules: tuple[tuple[bool, str, re.Pattern[str]], ...]
    delay: float | None


class Robots:
    """robots.txt as RFC 9309 reads it: the longest rule that matches decides, Allow on a tie."""

    def __init__(self, text: str) -> None:
        self.groups: list[_Group] = []
        agents: list[str] = []
        rules: list[tuple[bool, str, re.Pattern[str]]] = []
        delay: float | None = None
        in_rules = False

        def close() -> None:
            if agents:
                self.groups.append(_Group(tuple(agents), tuple(rules), delay))

        for raw in text.splitlines():
            line = raw.split("#", 1)[0].strip()
            if ":" not in line:
                continue
            key, value = (part.strip() for part in line.split(":", 1))
            key = key.lower()
            if key == "user-agent":
                if in_rules:  # a line of rules came before: this name starts a new group
                    close()
                    agents, rules, delay, in_rules = [], [], None, False
                agents.append(value.lower())
            elif key in ("allow", "disallow"):
                in_rules = True
                if value != "":  # "Disallow:" with nothing after it closes nothing
                    pattern = _normal(value)
                    rules.append((key == "allow", pattern, _rule_regex(pattern)))
            elif key == "crawl-delay":
                in_rules = True
                try:
                    delay = float(value)
                except ValueError:
                    pass
        close()

    def _mine(self, product: str) -> list[_Group]:
        """The groups that speak to this program: the ones that name it, or else the ones for everybody.

        A group names it when one name is inside the other, whichever way round. That is wider than
        RFC 9309 asks for, on purpose: when in doubt, the stricter group is the one that counts.
        """
        me = product.lower()

        def names_me(agent: str) -> bool:
            agent = agent.rstrip("*")
            return agent != "" and (agent in me or me in agent)

        named = [g for g in self.groups if any(a != "*" and names_me(a) for a in g.agents)]
        return named if named else [g for g in self.groups if "*" in g.agents]

    def allowed(self, product: str, target: str) -> bool:
        """May `product` ask for `target` (the path of an address, with its query if it has one)?"""
        if target == "/robots.txt":
            return True
        target = _normal(target)
        best, verdict = -1, True
        for group in self._mine(product):
            for allow, pattern, regex in group.rules:
                if regex.match(target) and (len(pattern) > best or (len(pattern) == best and allow)):
                    best, verdict = len(pattern), allow
        return verdict

    def delay(self, product: str) -> float | None:
        """The longest Crawl-delay the groups for this program ask for, if any."""
        delays = [g.delay for g in self._mine(product) if g.delay is not None]
        return max(delays) if delays else None


# ---------------------------------------------------------------------------
# the fetcher
# ---------------------------------------------------------------------------


def _utc(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _retry_after(value: str | None, now: datetime) -> float | None:
    """Retry-After as seconds from now: it is a number of seconds or a date."""
    if value is None:
        return None
    value = value.strip()
    if value.isdigit():
        return float(value)
    try:
        when = parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return None
    if when.tzinfo is None:
        when = when.replace(tzinfo=timezone.utc)
    return max(0.0, (when - now).total_seconds())


#: The file a body is kept in, by its content type. Anything else is kept as text (".txt").
_EXTENSIONS = {
    "text/html": ".html",
    "application/json": ".json",
    "text/plain": ".txt",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/svg+xml": ".svg",
}


def _kind(reply: Reply) -> str:
    """The content type of an answer, without its parameters: "text/html"."""
    return reply.headers.get("content-type", "").split(";")[0].strip().lower()


def _excerpt(body: bytes) -> str:
    """The first words of what a site sent with a refusal: it often says what it wants."""
    text = re.sub(r"<[^>]*>", " ", body[:4000].decode("utf-8", errors="replace"))
    text = re.sub(r"\s+", " ", text).strip()
    return text[:300]


class Fetcher:
    """Pages from the cache, and from the site when they are not there yet.

    `transport`, `clock`, `sleep` and `now` are there for the tests, which never touch the network.
    """

    def __init__(
        self,
        cache: str | Path,
        *,
        hosts: Iterable[str],
        offline: bool = False,
        refresh: bool = False,
        pause: float = DEFAULT_PAUSE,
        budget: int = DEFAULT_BUDGET,
        transport: Transport = http_transport,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
        now: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
        say: Callable[[str], None] | None = None,
    ) -> None:
        self.cache = Path(cache)
        self.hosts = frozenset(h.lower() for h in hosts)
        self.offline = offline
        self.refresh = refresh
        self.pause = max(MIN_PAUSE, float(pause))
        self.budget = budget
        self._transport = transport
        self._clock = clock
        self._sleep = sleep
        self._now = now
        self._say = say or (lambda _line: None)
        #: Requests this run made, and pages it had already.
        self.asked = 0
        self.from_cache = 0
        self._last: float | None = None
        self._robots: dict[str, Robots] = {}
        self._this_run: set[str] = set()
        self._locked = False

    # -- with Fetcher(...) as fetcher: ------------------------------------

    def __enter__(self) -> "Fetcher":
        return self

    def __exit__(self, *_exc: object) -> None:
        self.close()

    def close(self) -> None:
        if self._locked:
            try:
                (self.cache / LOCK_NAME).unlink()
            except OSError:
                pass
            self._locked = False

    # -- addresses ----------------------------------------------------------

    def _checked(self, url: str) -> urllib.parse.SplitResult:
        """The address in parts, or NotAllowed: these are the program's own rules, before robots.txt."""
        parts = urllib.parse.urlsplit(url)
        if parts.scheme != "https":
            raise NotAllowed(f"{url}: only https addresses are asked for")
        if parts.username is not None or parts.port is not None or parts.netloc.lower() not in self.hosts:
            raise NotAllowed(f"{url}: {parts.netloc or 'this host'} is not a host this crawl may ask ({', '.join(sorted(self.hosts))})")
        if parts.query != "" or "?" in url:
            raise NotAllowed(f"{url}: an address with a query is never asked for")
        if not parts.path.startswith("/"):
            raise NotAllowed(f"{url}: the address has no path")
        return parts

    @staticmethod
    def _clean(url: str) -> str:
        return urllib.parse.urldefrag(url).url

    def _files(self, url: str) -> tuple[Path, str]:
        """The folder of an address in the cache and the first part of its file names."""
        parts = urllib.parse.urlsplit(url)
        tail = urllib.parse.unquote(parts.path).strip("/").replace("/", "_")
        slug = re.sub(r"[^A-Za-z0-9._-]+", "_", tail)[:60].strip("._") or "page"
        digest = hashlib.sha256(url.encode("utf-8")).hexdigest()[:16]
        return self.cache / parts.netloc.lower(), f"{slug}-{digest}"

    # -- the cache ------------------------------------------------------------

    def _meta(self, url: str) -> dict[str, object] | None:
        folder, stem = self._files(url)
        try:
            meta = json.loads((folder / f"{stem}.meta.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return meta if isinstance(meta, dict) and meta.get("url") == url else None

    def _cached_raw(self, url: str) -> tuple[dict[str, object], bytes] | None:
        """What the cache has for an address and its bytes; Missing when the cache knows the site has no such page."""
        meta = self._meta(url)
        if meta is None:
            return None
        if meta.get("status") in (404, 410):
            raise Missing(f"{url}: the site has no such page (it said {meta.get('status')} on {meta.get('fetched')})")
        folder, _stem = self._files(url)
        try:
            body = (folder / str(meta.get("body"))).read_bytes()
        except OSError:
            return None
        return meta, body

    def _cached(self, url: str) -> Page | None:
        """The page as the cache has it; Missing when the cache knows the site has no such page."""
        raw = self._cached_raw(url)
        if raw is None:
            return None
        meta, body = raw
        return Page(url=url, text=body.decode("utf-8", errors="replace"), fetched=str(meta.get("fetched")), cached=True, final_url=str(meta.get("finalUrl") or url))

    def _store(self, url: str, status: int, reply: Reply | None, data: bytes | None, final_url: str) -> str:
        folder, stem = self._files(url)
        folder.mkdir(parents=True, exist_ok=True)
        fetched = _utc(self._now())
        meta: dict[str, object] = {"url": url, "status": status, "fetched": fetched, "finalUrl": final_url}
        if data is not None and reply is not None:
            kind = _kind(reply)
            ext = _EXTENSIONS.get(kind, ".txt")
            meta.update({"body": stem + ext, "contentType": kind, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
            self._write(folder / (stem + ext), data)
        self._write(folder / f"{stem}.meta.json", (json.dumps(meta, indent=1) + "\n").encode("utf-8"))
        return fetched

    @staticmethod
    def _write(path: Path, data: bytes) -> None:
        # Written whole or not at all: a crawl that is stopped never leaves half a page behind.
        temp = path.with_name(path.name + ".part")
        temp.write_bytes(data)
        os.replace(temp, path)

    # -- the network ------------------------------------------------------------

    def _lock(self) -> None:
        if self._locked:
            return
        self.cache.mkdir(parents=True, exist_ok=True)
        path = self.cache / LOCK_NAME
        try:
            handle = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            raise FetchError(
                f"{path} is there, so another crawl is running or one was stopped hard. "
                "One crawl at a time: delete the file if none is running."
            ) from None
        with os.fdopen(handle, "w", encoding="utf-8") as lock:
            lock.write(f"{os.getpid()} {_utc(self._now())}\n")
        self._locked = True

    def _ask(self, url: str) -> Reply:
        """One address from the site: paced, and waited for when the site says "later"."""
        self._lock()
        host = urllib.parse.urlsplit(url).netloc
        for attempt in range(1, MAX_TRIES + 1):
            if self.asked >= self.budget:
                raise FetchError(f"This run has asked for {self.asked} pages, which is all it may. Run it again to go on: what it has is kept.")
            if self._last is not None:
                wait = self._last + self.pause - self._clock()
                if wait > 0:
                    self._sleep(wait)
            self.asked += 1
            said: str
            after: float | None = None
            try:
                reply = self._transport(url, {"User-Agent": USER_AGENT, "Accept-Encoding": "gzip"}, TIMEOUT)
            except OSError as e:
                self._last = self._clock()
                self._log(url, None, str(e))
                said = f"gave no answer ({e})"
            else:
                # The pause runs from the end of an answer: a slow answer does not shorten the rest the site gets.
                self._last = self._clock()
                self._log(url, reply, None)
                if reply.status != 429 and reply.status < 500:
                    return reply
                after = _retry_after(reply.headers.get("retry-after"), self._now())
                said = f"said {reply.status}" + ("" if after is None else f" and to come back in {after:.0f} seconds")
            if after is not None and after > MAX_WAIT:
                raise Blocked(f"{host} {said}. That is longer than this crawl waits; it stops here. Nothing was worked around.")
            if attempt == MAX_TRIES:
                raise Blocked(f"{host} {said}, {MAX_TRIES} times in a row for {url}. The crawl stops here.")
            wait = max(after or 0.0, FIRST_WAIT * 2 ** (attempt - 1))
            self._say(f"  {host} {said}: waiting {wait:.0f} seconds")
            # Slower for the rest of the run: the site has said it is too much.
            self.pause = min(MAX_PAUSE, self.pause * 2)
            self._sleep(wait)
        raise AssertionError("unreachable")

    def _log(self, url: str, reply: Reply | None, problem: str | None) -> None:
        line = {"time": _utc(self._now()), "url": url, "status": None if reply is None else reply.status}
        if reply is not None:
            line["bytes"] = len(reply.body)
        if problem is not None:
            line["problem"] = problem
        with (self.cache / LOG_NAME).open("a", encoding="utf-8") as log:
            log.write(json.dumps(line) + "\n")

    @staticmethod
    def _body(reply: Reply) -> bytes:
        """The bytes of an answer, unpacked when they came packed with gzip."""
        body = reply.body
        if len(body) > MAX_BYTES:
            raise FetchError(f"The answer is larger than {MAX_BYTES // 1_000_000} MB, which no page or picture this crawl reads is.")
        if reply.headers.get("content-encoding", "").strip().lower() == "gzip":
            inflater = zlib.decompressobj(16 + zlib.MAX_WBITS)
            try:
                body = inflater.decompress(body, MAX_BYTES * 5)
            except zlib.error as e:
                raise FetchError(f"The answer said it was gzip and is not ({e}).") from e
            if inflater.unconsumed_tail:
                raise FetchError(f"The answer unpacks to more than {MAX_BYTES * 5 // 1_000_000} MB, which no page this crawl reads does.")
        return body

    @classmethod
    def _text(cls, reply: Reply) -> str:
        body = cls._body(reply)
        match = re.search(r"charset=([\w-]+)", reply.headers.get("content-type", ""), re.IGNORECASE)
        try:
            return body.decode(match.group(1) if match else "utf-8", errors="replace")
        except LookupError:
            return body.decode("utf-8", errors="replace")

    def _rules(self, host: str) -> Robots:
        """robots.txt of a host: from the cache while the copy is under a day old, else from the site."""
        if host in self._robots:
            return self._robots[host]
        url = f"https://{host}/robots.txt"
        meta = self._meta(url)
        text: str | None = None
        if meta is not None and meta.get("status") == 200:
            try:
                age = (self._now() - datetime.strptime(str(meta.get("fetched")), "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)).total_seconds()
            except ValueError:
                age = ROBOTS_MAX_AGE
            if 0 <= age < ROBOTS_MAX_AGE:
                page = self._cached(url)
                text = None if page is None else page.text
        if text is None:
            reply = self._ask(url)
            if reply.status != 200:
                raise Blocked(f"robots.txt of {host} could not be read (it said {reply.status}), so nothing is asked of {host}.")
            text = self._text(reply)
            self._store(url, 200, reply, text.encode("utf-8"), url)
            self._say(f"  read {url}")
        rules = Robots(text)
        delay = rules.delay(PRODUCT)
        if delay is not None and delay > self.pause:
            self.pause = min(MAX_PAUSE, delay)
        self._robots[host] = rules
        return rules

    def _permitted(self, url: str) -> None:
        parts = self._checked(url)
        if not self._rules(parts.netloc.lower()).allowed(PRODUCT, parts.path):
            raise NotAllowed(f"{url}: robots.txt of {parts.netloc} closes this address to programs")

    # -- what callers use ---------------------------------------------------------

    def _answered(self, url: str) -> tuple[Reply, str]:
        """The site's 200 for an address, and where its redirects led. robots.txt is obeyed for the address
        and for every address a redirect leads to. Raises Missing (no such page; that is kept), Blocked (a
        refusal: stop the crawl), NotAllowed or FetchError."""
        self._permitted(url)
        target = url
        for _hop in range(MAX_REDIRECTS + 1):
            reply = self._ask(target)
            if reply.status in (301, 302, 303, 307, 308):
                target = self._clean(urllib.parse.urljoin(target, reply.headers.get("location", "")))
                self._permitted(target)  # a redirect is followed only to an address that could have been asked for
                continue
            break
        else:
            raise FetchError(f"{url}: the site sent the crawl on more than {MAX_REDIRECTS} times")

        if reply.status == 200:
            return reply, target
        if reply.status in (404, 410):
            self._store(url, reply.status, None, None, target)
            self._this_run.add(url)
            raise Missing(f"{url}: the site has no such page (it said {reply.status})")
        said = _excerpt(reply.body)
        raise Blocked(
            f"{urllib.parse.urlsplit(target).netloc} refused {target} (it said {reply.status}). The crawl stops here; nothing was worked around."
            + (f' What it sent: "{said}"' if said else "")
        )

    def get(self, url: str) -> Page:
        """A page, from the cache when it is there.

        Raises NotCached (offline and not there), NotAllowed, Missing (no such page), Blocked
        (the site refused: stop the crawl) or FetchError.
        """
        url = self._clean(url)
        self._checked(url)
        if self.offline or not self.refresh or url in self._this_run:
            page = self._cached(url)
            if page is not None:
                self.from_cache += 1
                return page
        if self.offline:
            raise NotCached(f"{url} is not in the cache ({self.cache}). Run the crawl once without --offline.")

        reply, target = self._answered(url)
        text = self._text(reply)
        fetched = self._store(url, 200, reply, text.encode("utf-8"), target)
        self._this_run.add(url)
        self._say(f"  read {url}")
        return Page(url=url, text=text, fetched=fetched, cached=False, final_url=target)

    def get_file(self, url: str, kinds: Iterable[str]) -> File:
        """A file that is not a page, such as a picture, from the cache when it is there: the same rules as
        `get`, and its bytes are kept as the site sent them. `kinds` are the content types it may be
        ("image/png"); an answer of another kind is a FetchError and is not kept.
        """
        url = self._clean(url)
        self._checked(url)
        allowed = frozenset(kind.lower() for kind in kinds)
        said = " or ".join(sorted(allowed))
        if self.offline or not self.refresh or url in self._this_run:
            raw = self._cached_raw(url)
            if raw is not None:
                meta, body = raw
                kind = str(meta.get("contentType") or "")
                if kind not in allowed:
                    raise FetchError(f"{url} is kept as {kind or 'something of no named kind'}, not as {said}.")
                self.from_cache += 1
                return File(url=url, body=body, kind=kind, fetched=str(meta.get("fetched")), cached=True, final_url=str(meta.get("finalUrl") or url))
        if self.offline:
            raise NotCached(f"{url} is not in the cache ({self.cache}). Run it once without --offline.")

        reply, target = self._answered(url)
        kind = _kind(reply)
        if kind not in allowed:
            raise FetchError(f"{target}: the site sent {kind or 'something of no named kind'}, not {said}. It is not kept.")
        body = self._body(reply)
        fetched = self._store(url, 200, reply, body, target)
        self._this_run.add(url)
        self._say(f"  read {url}")
        return File(url=url, body=body, kind=kind, fetched=fetched, cached=False, final_url=target)
