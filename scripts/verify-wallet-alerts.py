"""Run the public APK in a fresh Android emulator with Solana Mobile Fake Wallet."""

import json
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET

APP = "com.cnccoding.solanawalletalerts"
FAKE_WALLET = "com.solana.mobilewalletadapter.fakewallet"
SYSTEM_UI = "com.android.systemui"
APP_PERMISSIONS = ("com.android.permissioncontroller", "com.google.android.permissioncontroller")
EVIDENCE = Path("review")
RECORDING = "/sdcard/solana-wallet-alerts.mp4"


def adb(*args):
    return subprocess.check_output(["adb", *args], text=True, timeout=16)


def ui():
    adb("shell", "uiautomator", "dump", "/sdcard/wallet-alerts-ui.xml")
    root = ET.fromstring(adb("shell", "cat", "/sdcard/wallet-alerts-ui.xml"))
    return list(root.iter("node")), {child: parent for parent in root.iter("node") for child in parent}


def labels_for(node):
    return tuple(
        text.strip() for text in (node.get("text", ""), node.get("content-desc", "")) if text.strip()
    )


def find(labels, package, *, action=False, partial=False, scroll=False, timeout=32):
    names = {name.casefold() for name in labels}
    deadline = time.monotonic() + timeout
    observed = set()
    while time.monotonic() < deadline:
        try:
            nodes, parents = ui()
        except (subprocess.SubprocessError, ET.ParseError):
            time.sleep(1)
            continue
        for node in nodes:
            if not node.get("package", "").startswith(package):
                continue
            values = labels_for(node)
            observed.update(values)
            matches = any(
                label.casefold() in names or (partial and any(name in label.casefold() for name in names))
                for label in values
            )
            if not matches:
                continue
            if not action:
                return node
            target = node
            while target is not None and target.get("package", "").startswith(package):
                if target.get("clickable") == "true" and target.get("enabled") == "true":
                    return target
                target = parents.get(target)
        if scroll:
            scroll_down()
        time.sleep(0.6)
    brief = sorted(text for text in observed if len(text) < 100 and not re.search(r"[A-Za-z0-9_-]{26,}", text))
    raise AssertionError(f"Expected {' or '.join(labels)} in {package}. Screen labels: {brief[:14]}")


def tap(node):
    left, top, right, bottom = map(int, re.findall(r"\d+", node.get("bounds", "")))
    adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))


def scroll_down():
    size = adb("shell", "wm", "size")
    width, height = map(int, re.findall(r"(\d+)x(\d+)", size)[-1])
    adb("shell", "input", "swipe", str(width // 2), str(height * 8 // 10),
        str(width // 2), str(height * 4 // 10), "360")


def screenshot(name):
    image = subprocess.check_output(["adb", "exec-out", "screencap", "-p"], timeout=12)
    (EVIDENCE / name).write_bytes(image)


def grant_notifications_from_dialog():
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        nodes, parents = ui()
        for node in nodes:
            if node.get("package", "").startswith(APP_PERMISSIONS) and "Allow" in labels_for(node):
                tap(node if node.get("clickable") == "true" else parents.get(node, node))
                return
            if node.get("package", "").startswith(APP) and any(
                text.startswith("Goal saved.") for text in labels_for(node)
            ):
                return
        time.sleep(0.6)


def report_failure():
    try:
        screenshot("failure-screen.png")
        activity = adb("shell", "dumpsys", "activity", "activities")
        for line in activity.splitlines():
            if "mResumedActivity" in line or "topResumedActivity" in line:
                print(line.strip(), flush=True)
        crashes = adb("shell", "logcat", "-d", "-b", "crash")
        messages = adb("shell", "logcat", "-d", "-b", "main", "-b", "system", "-b", "events")
        interesting = [
            line for line in messages.splitlines()
            if APP in line or re.search(r"ReactNativeJS|AndroidRuntime|FATAL EXCEPTION|Fatal signal|SoLoader|am_crash", line)
        ]
        cleaned = re.sub(r"CG-[A-Za-z0-9_-]{16,}|\b[1-9A-HJ-NP-Za-km-z]{30,}\b", "[redacted]", crashes + "\n" + "\n".join(interesting[-75:]))
        print("Crash buffer and matching app messages:", flush=True)
        diagnostic_lines = cleaned.splitlines()[-115:]
        (EVIDENCE / "failure-log.txt").write_text("\n".join(diagnostic_lines) + "\n", encoding="utf-8")
        for line in diagnostic_lines:
            print(line, flush=True)
    except (subprocess.SubprocessError, OSError):
        print("The emulator could not return its startup diagnostics.", flush=True)


def main():
    EVIDENCE.mkdir(exist_ok=True)
    try:
        adb("shell", "logcat", "-c", "-b", "main", "-b", "system", "-b", "events", "-b", "crash")
        launch = adb("shell", "am", "start", "-W", "-n", APP + "/.MainActivity")
        print(launch.strip(), flush=True)
        find(("Connect wallet",), APP, timeout=45)
    except Exception:
        report_failure()
        raise
    process = subprocess.Popen(
        ["adb", "shell", "screenrecord", "--bit-rate", "5000000", "--time-limit", "170", RECORDING]
    )
    start = time.monotonic()
    events = {}

    def mark(name):
        events[name] = round(time.monotonic() - start, 1)
        print(f"{events[name]}s {name}", flush=True)

    try:
        time.sleep(2)
        tap(find(("Connect wallet",), APP, action=True))
        tap(find(("Authorize", "Approve", "Allow"), FAKE_WALLET, action=True))
        mark("wallet_connected")
        find(("confirmed on Solana",), APP, partial=True, timeout=35)
        find(("CoinGecko",), APP, partial=True)
        screenshot("01-live-balance.png")

        tap(find(("Balance goal in dollars",), APP, action=True))
        adb("shell", "input", "text", "50.00")
        input_state = adb("shell", "dumpsys", "input_method")
        if "mInputShown=true" in input_state or "mIsInputViewShown=true" in input_state:
            adb("shell", "input", "keyevent", "4")
        find(("$50.00 below goal", "Goal covered"), APP, scroll=True)
        mark("goal_preview")
        tap(find(("Sign alert settings",), APP, action=True, scroll=True))
        request = find(("Sign message(s)", "Authorize dapp"), FAKE_WALLET)
        if any(label.casefold() == "authorize dapp" for label in labels_for(request)):
            tap(find(("Authorize",), FAKE_WALLET, action=True))
            find(("Sign message(s)",), FAKE_WALLET)
        approval = find(("Authorize",), FAKE_WALLET, action=True)
        mark("wallet_signature_prompt")
        time.sleep(2.5)
        tap(approval)
        grant_notifications_from_dialog()
        find(("Goal saved. Android alert sent.",), APP, scroll=True, timeout=35)
        mark("goal_saved")
        screenshot("02-signed-goal.png")
        adb("shell", "cmd", "statusbar", "expand-notifications")
        find(("SOL balance below your goal",), SYSTEM_UI)
        mark("android_notification")
        screenshot("03-android-notification.png")
        time.sleep(3)
    except Exception:
        report_failure()
        raise
    finally:
        running = adb("shell", "pidof", "screenrecord").strip() if process.poll() is None else ""
        if running.isdecimal():
            adb("shell", "kill", "-2", running)
        try:
            process.wait(timeout=12)
        except subprocess.TimeoutExpired:
            process.terminate()
        subprocess.run(["adb", "pull", RECORDING, str(EVIDENCE / "emulator-demo.mp4")], timeout=22, check=False)

    (EVIDENCE / "emulator-timings.json").write_text(json.dumps(events, indent=2) + "\n", encoding="utf-8")
    print("Verified the installed APK connected, read live data, verified a wallet signature, and delivered a native alert.")


if __name__ == "__main__":
    main()
