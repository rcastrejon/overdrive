#!/usr/bin/env python3
"""Runs and drives a throwaway Overdrive preview against mock services. Never a real account.

  verify.py start [--scenario NAME] [--no-key]   mocks, a scratch copy of app/, and the preview
  verify.py doctor                               is this run worth driving? Read-only; exit 1 if not
  verify.py stop                                 ends everything start began; evidence stays
  verify.py reset                                same run, empty queue and default settings

  verify.py go KEY...            waits for each focus key in turn, focuses it and presses Cross
  verify.py wait KEY             waits until KEY is on screen, focused or not
  verify.py press ACTION...      controller presses (up down left right confirm back square r2 ...)
  verify.py expect KEY           waits until KEY has the focus; exit 1 after 10 s
  verify.py type TEXT            clicks TEXT on the on-screen keyboard; {files} is the mock file host
  verify.py snapshot             what is focusable on screen, > marking the focus
  verify.py drive ...            any other ps5_drive.py command, against this run

  verify.py pkg ask|overdrive|background         sets PKG downloads through the Settings page
  verify.py lang CODE                            sets the language through Settings; "system" undoes it
  verify.py mock SCENARIO                        switches the mock TorBox (see tools/mock-torbox.mjs)
  verify.py jobs                                 the saved setting and queue, read from disk
  verify.py proof NAME                           screenshot + snapshot + jobs into the evidence folder

  verify.py matrix [--routes a,b] [--modes x,y]  every route to a download against every PKG setting
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import time

REPO = Path(__file__).resolve().parents[4]
FRAMEWORK = REPO / "ps5-react"
PYTHON = FRAMEWORK / ".venv/bin/python"
if PYTHON.exists() and Path(sys.prefix).resolve() != (FRAMEWORK / ".venv").resolve():
    os.execv(PYTHON, [str(PYTHON), *sys.argv])

NAME = "overdrive-verify"  # also the build folder, so the user's own preview build is never touched
RUN = FRAMEWORK / ".build" / f"{NAME}-run"
# The matrix runs each setting in a lane: a preview, TorBox and data folder of its own, sharing the build.
LANE = os.environ.get("VERIFY_LANE", "")
STATE = RUN / f"run{LANE and '-' + LANE}.json"
EVIDENCE = FRAMEWORK / ".build" / f"{NAME}-evidence"
SOCKET = f"/tmp/od-verify-{hashlib.sha256(str(REPO).encode()).hexdigest()[:8]}{LANE and '-' + LANE}.sock"
PREVIEW = FRAMEWORK / ".build" / NAME / "desktop/ps5-react-preview"
MOCKS = {"mock-files": Path(__file__).resolve().with_name("mock-files.mjs"), "mock-torbox": REPO / "tools/mock-torbox.mjs"}
MOCK_KEY = "00000000-0000-4000-8000-000000000000"
GAME = "PPSA03753"  # The Riftbreaker; its sources are replaced by one mock PKG in the copy
SOURCES = ("app", "ps5-react/runtime", "ps5-react/native")  # what the preview is built from
MODES = {"ask": None, "overdrive": "here", "background": "console"}
SAVED = {"ask": "ask", "overdrive": "overdrive", "background": "console"}
# The app asks where a PKG goes only on a PS5. The copy asks on the desktop too; nothing else changes.
GATES = {
    "downloads/AddDownloads.jsx": ('Platform.OS !== "ps5" || pkgMode() !== "ask"', 'pkgMode() !== "ask"'),
    "game/DownloadButton.jsx": ('const pkg = Platform.OS === "ps5" && asksWhere(release);', "const pkg = asksWhere(release);"),
}

os.environ["PS5_DRIVE_SOCKET"] = SOCKET
sys.path.insert(0, str(FRAMEWORK / "tools"))
import ps5_drive as drive  # noqa: E402


def fail(message):
    raise SystemExit(f"FAIL {message}")


def state():
    return json.loads(STATE.read_text()) if STATE.exists() else fail("no run; use: verify.py start")


def runs(pid, path):
    """Whether pid is a live process started with this path: a saved pid may belong to something else by now."""
    listed = subprocess.run(["ps", "-ww", "-p", str(pid), "-o", "command="], capture_output=True, text=True).stdout
    return str(path) in listed


def preview_pid():
    pid = drive.PID.read_text() if drive.PID.exists() else ""
    return int(pid) if pid.isdigit() and runs(pid, PREVIEW) else None


def ended(pid, path):
    for _ in range(150):
        if not runs(pid, path):
            return True
        time.sleep(0.1)
    return False


def source_stamp():
    digest = hashlib.sha256()
    for path in sorted(path for folder in SOURCES for path in (REPO / folder).rglob("*")):
        if path.is_file():
            stat = path.stat()
            digest.update(f"{path}:{stat.st_mtime_ns}:{stat.st_size}\n".encode())
    return digest.hexdigest()


# --- the run -----------------------------------------------------------------------------------

def copy_app():
    tree = RUN / "tree"
    app = tree / NAME
    shutil.copytree(REPO / "app", app)
    (tree / "remote").symlink_to(REPO / "remote")  # app/state imports ../../remote
    for name, (gate, opened) in GATES.items():
        path = app / name
        text = path.read_text()
        if text.count(gate) != 1:
            fail(f"app/{name} no longer has the PS5 check this skill opens; update GATES in verify.py")
        path.write_text(text.replace(gate, opened))
    return app


def spawn(command, log, env=None):
    with open(log, "w") as out:
        return subprocess.Popen([str(part) for part in command], cwd=REPO, env=env, stdout=out,
                                stderr=subprocess.STDOUT, start_new_session=True).pid


def first_lines(log, ready):
    for _ in range(100):
        text = log.read_text() if log.exists() else ""
        if ready(text):
            return text
        time.sleep(0.1)
    fail(f"{log} never became ready:\n{text}")


def preview(run, action):
    env = {**os.environ, **run["env"], "CC": "clang", "CXX": "clang++"}
    launcher = ["sh", "tools/mac-run.sh", "drive"] if sys.platform == "darwin" else ["python3", "tools/ps5_drive.py"]
    build = subprocess.Popen([*launcher, *action], cwd=FRAMEWORK, env=env, stdout=subprocess.PIPE,
                             stderr=subprocess.STDOUT, text=True, start_new_session=True)
    STATE.write_text(json.dumps({**run, "build": build.pid}))  # so stop can end it if this process is killed
    output = build.communicate()[0]
    if build.returncode:
        fail(f"preview {action[0]}: {output[-2000:]}")
    STATE.write_text(json.dumps(run))


def data(run, name=""):
    return Path(run["env"]["PS5_REACT_SANDBOX"]) / "download0" / name


def end_preview():
    """Stops this run's preview and waits: one with a transfer open takes seconds to go, and writes its queue last."""
    pid = preview_pid()
    drive.PID.unlink(missing_ok=True)
    if pid:
        os.kill(pid, signal.SIGTERM)
        if not ended(pid, PREVIEW):
            os.kill(pid, signal.SIGKILL)


def relaunch(run):
    """Starts the preview that start built: nothing in the copy has changed, so it is not built again."""
    build = FRAMEWORK / ".build" / NAME
    bundle, = (build / "generated").glob("*/app.bundle.js")
    end_preview()
    os.environ.update(run["env"])
    drive.desktop = lambda app, resolution=None: ([PREVIEW, bundle], PREVIEW.parent)
    drive.start(Path(run["app"]))
    settle()


def launch(run):
    preview(run, ["start", "--app-dir", run["app"]])
    settle()


def settle():
    # The channel answers under the splash; the store is usable once its header takes the focus keys.
    wait_for(lambda nodes: find(nodes, "nav:downloads"), "the store's header", 60)
    drive.send("wait 1500")


def torbox_env(log):
    exports = first_lines(log, lambda text: "PS5_REACT_SANDBOX" in text and text.endswith("\n"))
    pairs = (line.removeprefix("export ").split("=", 1) for line in exports.splitlines())
    return {name: value.strip("'") for name, value in pairs}


def lane(name, *command, **options):
    env = {**os.environ, "VERIFY_LANE": name}
    return subprocess.Popen([sys.executable, __file__, *command], env=env, **options)


def open_lane():
    """A lane's own run, beside the main one: its files, app copy and build, but a fresh mock TorBox."""
    run = json.loads((RUN / "run.json").read_text())
    log = RUN / f"mock-torbox-{LANE}.log"
    run["pids"] = {"mock-torbox": spawn(["node", MOCKS["mock-torbox"], "--no-updates"], log)}
    STATE.write_text(json.dumps({**run, "env": {}}))
    run["env"] = torbox_env(log)
    run["settings"] = json.loads(data(run, "overdrive/settings.json").read_text())
    STATE.write_text(json.dumps(run))
    relaunch(run)


def start(args):
    if STATE.exists():
        fail(f"a run already exists in {RUN}; use it, or: verify.py stop")
    scenario = args[args.index("--scenario") + 1] if "--scenario" in args else "ok"
    options = ["--no-updates", f"--scenario={scenario}", *(["--no-key"] if "--no-key" in args else [])]
    end_preview()
    shutil.rmtree(RUN, ignore_errors=True)
    RUN.mkdir(parents=True)
    run = {"stamp": source_stamp(), "evidence": str(EVIDENCE / time.strftime("%Y%m%d-%H%M%S")), "env": {}, "pids": {}}
    STATE.write_text(json.dumps(run))
    try:
        run["pids"]["mock-files"] = spawn(["node", MOCKS["mock-files"]], RUN / "mock-files.log")
        STATE.write_text(json.dumps(run))
        run["pids"]["mock-torbox"] = spawn(["node", MOCKS["mock-torbox"], *options], RUN / "mock-torbox.log")
        STATE.write_text(json.dumps(run))
        run["files"] = first_lines(RUN / "mock-files.log", lambda text: "\n" in text).split("\n")[0]
        run["env"] = torbox_env(RUN / "mock-torbox.log")
        run["app"] = str(copy_app())
        run["settings"] = json.loads(data(run, "overdrive/settings.json").read_text())
        release = json.loads((REPO / f"app/data/releases/{GAME}.json").read_text())[0]
        Path(run["app"], f"data/releases/{GAME}.json").write_text(json.dumps([{
            **{key: release[key] for key in ("version", "category", "platform") if key in release},
            "id": "verify-pkg", "format": "pkg", "filename": "game-page.pkg", "url": f"{run['files']}/game-page.pkg",
            "requiresBrowser": False, "sizeBytes": 8000000, "provider": "Mock host", "flow": "direct", "label": "Mock PKG"}]))
        STATE.write_text(json.dumps(run))
        launch(run)
    except BaseException:
        stop([])
        raise
    doctor([])


def stop(_):
    if not STATE.exists():
        return print("nothing to stop")
    if not LANE:
        for other in RUN.glob("run-*.json"):  # lanes an interrupted matrix left
            lane(other.stem.removeprefix("run-"), "stop").wait()
    run = state()
    # First what an interrupted start left building, with its compilers: it would open a preview later.
    if "build" in run and runs(run["build"], run["app"]):
        os.killpg(run["build"], signal.SIGTERM)
        ended(run["build"], run["app"])
    end_preview()
    mocks = [(pid, MOCKS[name]) for name, pid in run["pids"].items() if runs(pid, MOCKS[name])]
    for pid, _ in mocks:
        os.kill(pid, signal.SIGTERM)
    for mock in mocks:
        ended(*mock)
    sandbox = run["env"].get("PS5_REACT_SANDBOX")
    if LANE:
        STATE.unlink()
        (RUN / f"mock-torbox-{LANE}.log").unlink(missing_ok=True)
    else:
        shutil.rmtree(RUN)
    for suffix in ("", ".pid", ".log", ".snapshot.json"):
        Path(SOCKET + suffix).unlink(missing_ok=True)
    if sandbox and Path(sandbox).exists():
        fail(f"the mock's data folder is still there: {sandbox}")
    kept = Path(run["evidence"])
    if not LANE:
        print(f"stopped; evidence: {kept}" if kept.exists() else "stopped; no evidence was captured")


def reset(_):
    run = state()
    end_preview()
    shutil.rmtree(data(run, "downloads"), ignore_errors=True)
    for path in data(run, "overdrive").glob("downloads.json*"):
        path.unlink()
    data(run, "overdrive/settings.json").write_text(json.dumps(run["settings"]))
    relaunch(run)


def doctor(_):
    run = state()
    problems = []
    checks = {
        "preview is ours": preview_pid(),
        "mock TorBox is up": runs(run["pids"].get("mock-torbox", 0), MOCKS["mock-torbox"]),
        "mock files are up": runs(run["pids"].get("mock-files", 0), MOCKS["mock-files"]),
        "TorBox goes to the mock": "127.0.0.1" in run["env"].get("https_proxy", ""),
        "data folder is the mock's": "mock-torbox-" in run["env"].get("PS5_REACT_SANDBOX", ""),
        "key is the mock's or none": settings(run).get("torboxKey", MOCK_KEY) == MOCK_KEY,
        "sources unchanged since start": run["stamp"] == source_stamp(),
    }
    try:
        checks["store is on screen"] = bool(shown())
    except OSError:
        checks["store is on screen"] = False
    try:
        logs = drive.LOG.read_text(errors="replace")
    except OSError:
        logs = ""
    checks["no script errors in the log"] = not any(word in logs for word in ("TypeError", "ReferenceError", "not a function", "unhandled"))
    for name, passed in checks.items():
        print(f"{'ok  ' if passed else 'FAIL'} {name}")
        if not passed:
            problems.append(name)
    if problems:
        fail("doctor: " + ", ".join(problems))


# --- driving -----------------------------------------------------------------------------------

def shown():
    return [node for node in drive.records() if drive.on_screen(node)]


def find(nodes, key):
    return next((node for node in nodes if node["focusKey"] == key), None)


def wait_for(test, what, seconds=10):
    end = time.time() + seconds
    while True:
        nodes = shown()
        result = test(nodes)
        if result:
            return result
        if time.time() > end:
            fail(f"waited {seconds} s for {what}; on screen:\n" + "\n".join(
                row for row in drive.lines(nodes) if "key=nav:" not in row or " > " in row))
        time.sleep(0.1)


def expect(key):
    wait_for(lambda nodes: (find(nodes, key) or {}).get("focused"), f"the focus on {key}")


def wait_on(key):
    wait_for(lambda nodes: find(nodes, key), key)
    drive.send("wait 300")


def go(*keys):
    for key in keys:
        wait_for(lambda nodes: find(nodes, key), key)
        drive.send(f"focus {key}")
        expect(key)
        press("confirm")


def press(*actions):
    for action in actions:
        answer = drive.send(f"press {action}")
        if answer != "ok":
            fail(answer)
        drive.send("wait 250")


def type_text(text):
    text = text.replace("{files}", state()["files"])
    # A key has no focus key of its own, only its character.
    def keyboard(nodes):
        keys = {node["text"].lower(): node for node in nodes if not node["focusKey"] and len(node["text"]) == 1}
        return keys if keys.keys() >= set(text) else None
    keys = wait_for(keyboard, f"an on-screen keyboard that can type {text!r}")
    for character in text:
        node = keys[character]
        drive.send(f"click {round(node['x'] + node['width'] / 2)} {round(node['y'] + node['height'] / 2)}")
        drive.send("wait 30")  # two clicks in one frame can both type the second key
    drive.send("wait 200")


def section(name):
    go(f"nav:{name}")
    wait_for(lambda nodes: find(nodes, "nav:current"), f"the {name} page")
    drive.send("wait 500")


def settings(run):
    try:
        return json.loads(data(run, "overdrive/settings.json").read_text())
    except (OSError, ValueError):
        return {}


def wait_setting(name, value):
    for _ in range(50):
        if settings(state()).get(name) == value:
            return
        time.sleep(0.1)
    fail(f"settings.json has {name}={settings(state()).get(name)!r}, not {value!r}")


def pkg(mode):
    if mode not in MODES:
        fail(f"PKG downloads is one of {', '.join(MODES)}")
    section("settings")
    go("settings:tile:pkg", f"settings:option:pkg:{list(MODES).index(mode)}")
    wait_setting("pkgMode", None if mode == "ask" else SAVED[mode])
    leave_settings()


def lang(code):
    codes = [path.stem for path in (REPO / "app/i18n/locales").glob("*.json")]
    if code != "system" and code not in codes:
        fail(f"no such language: {code}")
    section("settings")
    go("settings:tile:language")
    # The rows carry no code, and the list scrolls: step down from the top until the file says so.
    drive.send("focus settings:option:language:0")
    wanted = None if code == "system" else code
    for index in range(len(codes) + 1):
        if drive.send(f"focus settings:option:language:{index}") != "ok":
            press("down")
        press("confirm")
        if settings(state()).get("language") == wanted:
            return leave_settings()
    fail(f"no row chose {code}")


def leave_settings():
    press("back", "back")
    wait_for(lambda nodes: not any(str(node["focusKey"]).startswith("settings:") for node in nodes), "Settings to close")


def queue(run):
    try:
        return json.loads(data(run, "overdrive/downloads.json").read_text())["jobs"]
    except (OSError, ValueError, KeyError):
        return []


def jobs_text(run):
    rows = [f"PKG downloads: {settings(run).get('pkgMode', 'ask')}"]
    for job in queue(run):
        rows.append(f"{job['id']} | {job['release'].get('filename')} | streamMode={job.get('streamMode')} | {job['state']}"
                    f" | {job.get('written')}/{job.get('total')} | {job.get('error', '')}")
    return "\n".join(rows)


def proof(name):
    from PIL import Image
    run = state()
    folder = Path(run["evidence"])
    folder.mkdir(parents=True, exist_ok=True)
    bitmap = folder / f"{name}.bmp"
    drive.send(f"shot {bitmap}")
    Image.open(bitmap).save(folder / f"{name}.png")
    bitmap.unlink()
    (folder / f"{name}.txt").write_text("\n".join(drive.lines(shown())) + "\n\n" + jobs_text(run) + "\n")
    print(f"proof {folder / name}.png and .txt")


# --- every route to a download, against every PKG setting -----------------------------------------
# Each route goes from the store or the Downloads page to the moment the setting decides, by the steps
# in features/start-a-download.md. `job` is what the queue then holds; `back` is where the focus is
# after leaving the question.

LIBRARY_FILE = "downloads:library:https://api.torbox.app/v1/api/torrents/requestdl?torrent_id=1&file_id=0"
MAGNET = "0123456789abcdef0123456789abcdef01234567"


def game_page():
    if find(shown(), f"download:{GAME}"):  # Back from the question stays on the game's page
        return go(f"download:{GAME}", "tips:continue")
    section("search")
    type_text("riftbreaker")
    go(f"card:{GAME}")
    wait_for(lambda nodes: find(nodes, f"download:{GAME}"), "the game's page")
    drive.send("wait 500")
    go(f"download:{GAME}", "tips:continue")


def pasted_link():
    go("downloads:add:link", "downloads:link:paste")
    type_text("{files}/pasted.pkg")
    press("r2")


def torrent_card():
    go("downloads:add:torrent")
    if not settings(state()).get("qbittorrentAddress"):
        go("downloads:setup:address")
        type_text("{files}")
        press("r2")
        go("downloads:setup:done")
    else:
        go("downloads:ask:continue")
    type_text(MAGNET)  # the field already holds "magnet:?xt=urn:btih:"
    press("r2")


def debrid_link():
    go("downloads:add:debrid", "downloads:debrid:torbox", "downloads:library:link")
    type_text("https://example.com/file")
    press("r2")


def torbox_library():
    if not find(shown(), LIBRARY_FILE):  # Back from the question keeps the file ticked
        go("downloads:add:debrid", "downloads:debrid:torbox", "downloads:library:torrent:1", LIBRARY_FILE)
    press("square")


ROUTES = {
    # First, while the queue is empty: with rows under it, its card is also the nearest element, so lost
    # focus would land there by chance.
    "torrent-card": {"open": torrent_card, "job": "torrent-012345.pkg", "back": "downloads:add:torrent"},
    "game-page": {"open": game_page, "job": "game-page.pkg", "back": f"download:{GAME}"},
    "pasted-link": {"open": pasted_link, "job": "pasted.pkg", "back": "downloads:add:link"},
    "debrid-link": {"open": debrid_link, "job": "web-download.pkg", "back": "downloads:add:debrid"},
    "torbox-library": {"open": torbox_library, "job": "MOCKQUEST", "back": LIBRARY_FILE},
}
QUESTION = "stream:here"


def job_of(route):
    return next((job for job in queue(state()) if ROUTES[route]["job"] in job["release"].get("filename", "")), None)


def cell(route, mode):
    """Runs one route under one setting. Returns what is wrong without hiding the rest; raises when it cannot go on."""
    spec, wrong = ROUTES[route], []
    if route != "game-page" and find(shown(), "nav:downloads"):
        section("downloads")
    spec["open"]()
    if mode == "ask":
        expect(QUESTION)
        proof(f"{mode}-{route}-1-question")
        press("back")
        wait_for(lambda nodes: not find(nodes, QUESTION), "the question to close")
        drive.send("wait 400")
        focused = next((node for node in shown() if node["focused"]), None)
        if not focused or focused["focusKey"] != spec["back"]:
            wrong.append(f"Back from the question left the focus on {focused and (focused['focusKey'] or focused['text'])}, not {spec['back']}")
        if job_of(route):
            raise SystemExit("Back from the question still queued a download")
        proof(f"{mode}-{route}-2-back")
        spec["open"]()
        expect(QUESTION)
        press("confirm")
    wanted = "here" if mode == "ask" else MODES[mode]
    for _ in range(100):
        if mode != "ask" and find(shown(), QUESTION):
            raise SystemExit(f"the question is on screen although the setting is {mode}")
        if job_of(route):
            break
        time.sleep(0.1)
    job = job_of(route) or fail(f"nothing named {spec['job']} joined the queue")
    if job.get("streamMode") != wanted:
        wrong.append(f"streamMode is {job.get('streamMode')!r}, not {wanted!r}")
    drive.send("wait 500")
    proof(f"{mode}-{route}-3-queued")
    return wrong


def matrix(args):
    option = lambda name, default: args[args.index(name) + 1].split(",") if name in args else list(default)
    routes, modes = option("--routes", ROUTES), option("--modes", MODES)
    unknown = [name for name in routes if name not in ROUTES] + [name for name in modes if name not in MODES]
    if unknown:
        fail(f"unknown {', '.join(unknown)}; routes: {', '.join(ROUTES)}; modes: {', '.join(MODES)}")
    if not LANE:
        doctor([])
        lanes = [lane(mode, "matrix", "--modes", mode, "--routes", ",".join(routes),
                      stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) for mode in modes]
        lines = [line for process in lanes for line in process.communicate()[0].splitlines()]
        passed = sum(line.startswith("PASS ") for line in lines)
        print("\n".join(line for line in lines if not line.startswith(("proof ", "JSON resources", "ready: "))))
        print(f"{passed} of {len(routes) * len(modes)} passed; evidence: {state()['evidence']}")
        raise SystemExit(passed != len(routes) * len(modes))
    mode, = modes
    try:
        open_lane()  # an empty queue: a file already queued or downloaded is never queued again
        if mode != "ask":
            pkg(mode)
        for route in routes:
            try:
                wrong = cell(route, mode)
            except SystemExit as error:
                wrong = [str(error)]
                proof(f"{mode}-{route}-failed")
                relaunch(state())  # the screen can be anywhere; the queue and settings are on disk
            print(f"{'FAIL' if wrong else 'PASS'} {mode} {route}" + "".join(f"\n     {line}" for line in wrong))
    finally:
        stop([])


def main():
    args = sys.argv[1:]
    if not args or args[0] in ("-h", "--help"):
        return print(__doc__)
    name, rest = args[0], args[1:]
    simple = {"start": start, "stop": stop, "reset": reset, "doctor": doctor, "matrix": matrix}
    direct = {"go": go, "press": press, "expect": expect, "wait": wait_on, "type": type_text, "pkg": pkg, "lang": lang, "proof": proof}
    if name in simple:
        return simple[name](rest)
    run = state()
    if name in direct:
        return direct[name](*rest)
    if name == "snapshot":
        return print("\n".join(drive.lines(shown())))
    if name == "drive":
        sys.argv = ["ps5_drive.py", *rest]
        return drive.main()
    if name == "mock":
        address = f"{run['env']['MOCK_TORBOX']}/scenario/{rest[0]}"
        return subprocess.run(["curl", "-sf", "--noproxy", "*", address], check=True) and None
    if name == "jobs":
        return print(jobs_text(run))
    fail(f"unknown command {name}; see verify.py --help")


if __name__ == "__main__":
    main()
