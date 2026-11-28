"""Browser regression tests for MAZE.

Serves the game, opens each suite in headless Chrome, and reports the checks
the suite makes. The game code is not modified: the server appends a line to
src/game.js that exposes its internals as window.__t for the suite to drive.

    python tests/run.py                 run every suite
    python tests/run.py net-gun camera  run named suites
    python tests/run.py --jobs 3        run suites in parallel
    python tests/run.py --list          list suites

Set CHROME_PATH if Chrome or Edge is not found automatically.
"""

import argparse
import http.server
import json
import os
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from base64 import b64decode
from concurrent.futures import ThreadPoolExecutor

TESTS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TESTS)
SUITES = os.path.join(TESTS, "suites")
OUTPUT = os.path.join(TESTS, "output")
VENDOR_CACHE = os.path.join(TESTS, ".cache")
CDN = "https://unpkg.com/"
vendor_lock = threading.Lock()

EXPOSED = [
    "state", "scene", "camera", "renderer", "cows", "crows", "worms",
    "combatApi", "isForestBlocked", "updatePlayerCamera", "collidesWithMaze",
    "forestTreeColliders", "netZombie", "audio", "funhouse",
]
# A suite that throws while loading never calls run(), so report the error
# here instead of waiting for the timeout.
INJECTION = """
fetch("/__alive", { method: "POST" });
window.__t = {%s};
import("/__test.js").catch((error) => fetch("/__result", {
  method: "POST",
  body: JSON.stringify({ checks: [], errors: ["suite failed to load: " + (error.stack || error)] }),
}));
""" % ", ".join(
    '%s: typeof %s === "undefined" ? undefined : %s' % (name, name, name)
    for name in EXPOSED
)

# Reports a script that fails to load, which otherwise stops the page silently.
LOAD_ERROR_REPORTER = b"""<script>
window.addEventListener("error", (event) => {
  if (event.target?.tagName !== "SCRIPT") return;
  fetch("/__result", {
    method: "POST",
    body: JSON.stringify({ checks: [], errors: ["script failed to load: " + event.target.src] }),
  });
}, true);
</script>
"""

CHROME_CANDIDATES = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]


def find_chrome():
    if os.environ.get("CHROME_PATH"):
        return os.environ["CHROME_PATH"]
    for path in CHROME_CANDIDATES:
        if os.path.exists(path):
            return path
    for name in ("google-chrome", "chromium", "chromium-browser", "msedge"):
        found = shutil.which(name)
        if found:
            return found
    sys.exit("Chrome not found. Set CHROME_PATH.")


# Parallel browsers fetching Three.js from the CDN can stall a page load, so
# the server fetches each file once and serves it from tests/.cache.
def vendor_file(path):
    cached = os.path.join(VENDOR_CACHE, *path.split("/"))
    with vendor_lock:
        if not os.path.exists(cached):
            os.makedirs(os.path.dirname(cached), exist_ok=True)
            for attempt in range(3):
                try:
                    with urllib.request.urlopen(CDN + path, timeout=30) as response:
                        data = response.read()
                    break
                except OSError:
                    if attempt == 2:
                        raise
                    time.sleep(2)
            with open(cached + ".part", "wb") as handle:
                handle.write(data)
            os.replace(cached + ".part", cached)
    return cached


def make_handler(suite_path, result, alive, done, requests):
    started = time.time()

    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=ROOT, **kwargs)

        def log_message(self, *args):
            pass

        def log_request(self, code="-", size="-"):
            requests.append("%s %s @%.1fs" % (self.path.split("?")[0], code, time.time() - started))

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def send_text(self, path, extra="", content_type="text/javascript", replace=()):
            with open(path, "rb") as handle:
                body = handle.read() + extra.encode()
            for old, new in replace:
                body = body.replace(old, new)
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?")[0]
            if path in ("/", "/index.html"):
                return self.send_text(
                    os.path.join(ROOT, "index.html"),
                    content_type="text/html",
                    replace=(
                        (CDN.encode(), b"/__vendor/"),
                        (b"<head>", b"<head>\n" + LOAD_ERROR_REPORTER),
                    ),
                )
            if path.startswith("/__vendor/"):
                return self.send_text(vendor_file(path[len("/__vendor/"):]))
            if path == "/src/game.js":
                return self.send_text(os.path.join(ROOT, "src", "game.js"), INJECTION)
            if path == "/__test.js":
                return self.send_text(suite_path)
            if path == "/__lib/harness.js":
                return self.send_text(os.path.join(TESTS, "lib", "harness.js"))
            return super().do_GET()

        def do_POST(self):
            body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            self.send_response(200)
            self.end_headers()
            if self.path == "/__alive":
                alive.set()
                return
            result.update(json.loads(body))
            done.set()

    return Handler


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    # The default backlog of 5 drops connections when the browser requests
    # every module at once, and one dropped module stops the whole game.
    request_queue_size = 128


STARTUP_TIMEOUT = 180


def run_suite(name, chrome, timeout):
    started = time.time()
    result, loaded = attempt_suite(name, chrome, timeout)
    if not loaded:
        # Chrome occasionally fails to load the page under load; retry once.
        result, loaded = attempt_suite(name, chrome, timeout)
        result["retried"] = True
    result["seconds"] = round(time.time() - started)
    save_shots(name, result.pop("shots", {}))
    return result


def attempt_suite(name, chrome, timeout):
    suite_path = os.path.join(SUITES, name + ".js")
    result = {}
    alive = threading.Event()
    done = threading.Event()
    requests = []
    server = Server(("127.0.0.1", 0), make_handler(suite_path, result, alive, done, requests))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    profile = tempfile.mkdtemp(prefix="maze-test-")
    browser = subprocess.Popen(
        [
            chrome, "--headless=new", "--no-first-run", "--no-default-browser-check",
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--ignore-gpu-blocklist", "--mute-audio", "--window-size=960,540",
            "--autoplay-policy=no-user-gesture-required",
            "--user-data-dir=" + profile,
            "http://127.0.0.1:%d/index.html" % server.server_address[1],
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    deadline = time.time() + STARTUP_TIMEOUT
    while not alive.is_set() and not done.is_set() and time.time() < deadline:
        time.sleep(0.2)
    loaded = alive.is_set()
    finished = loaded and done.wait(timeout)
    browser.kill()
    browser.wait()
    server.shutdown()
    time.sleep(1)
    shutil.rmtree(profile, ignore_errors=True)

    if not loaded:
        if done.is_set():
            return result, False
        seen = "; ".join(requests[-6:]) or "no requests at all"
        return {"checks": [], "errors": [
            "page did not load within %ds (%d requests, last: %s)" % (STARTUP_TIMEOUT, len(requests), seen),
        ]}, False
    if not finished:
        return {"checks": [], "errors": ["timed out after %ds" % timeout]}, True
    return result, True


def save_shots(name, shots):
    if not shots:
        return
    folder = os.path.join(OUTPUT, name)
    os.makedirs(folder, exist_ok=True)
    for shot, data in shots.items():
        with open(os.path.join(folder, shot + ".jpg"), "wb") as handle:
            handle.write(b64decode(data.split(",", 1)[1]))


def report(name, result):
    checks = result.get("checks", [])
    errors = result.get("errors", [])
    failed = [check for check in checks if not check["pass"]]
    status = "PASS" if checks and not failed and not errors else "FAIL"
    retried = "  (retried after a failed page load)" if result.get("retried") else ""
    print("\n%s  %s  (%d checks, %ds)%s" % (status, name, len(checks), result["seconds"], retried))
    for check in checks:
        if not check["pass"]:
            print("  x %s  %s" % (check["name"], json.dumps(check.get("detail"))))
    for error in errors:
        print("  ! " + error.splitlines()[0])
    return status == "PASS"


def main():
    available = sorted(name[:-3] for name in os.listdir(SUITES) if name.endswith(".js"))
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("suites", nargs="*", help="suites to run (default: all)")
    parser.add_argument("--jobs", type=int, default=1, help="suites to run in parallel")
    parser.add_argument("--timeout", type=int, default=1800, help="seconds per suite")
    parser.add_argument("--list", action="store_true", help="list suites and exit")
    args = parser.parse_args()

    if args.list:
        print("\n".join(available))
        return
    unknown = [name for name in args.suites if name not in available]
    if unknown:
        sys.exit("Unknown suite: %s. Use --list." % ", ".join(unknown))

    chrome = find_chrome()
    names = args.suites or available
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        results = dict(zip(names, pool.map(lambda n: run_suite(n, chrome, args.timeout), names)))

    passed = [name for name in names if report(name, results[name])]
    print("\n%d of %d suites passed" % (len(passed), len(names)))
    sys.exit(0 if len(passed) == len(names) else 1)


if __name__ == "__main__":
    main()
