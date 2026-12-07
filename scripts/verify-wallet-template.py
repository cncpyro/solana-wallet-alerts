"""Exercise the official template on a fresh emulator with Solana Mobile Fake Wallet."""

import re
import subprocess
import time
import xml.etree.ElementTree as ET

APP = "com.anonymous.solana_wallet_alerts"
FAKE_WALLET_PREFIX = "com.solana.mobilewalletadapter.fakewallet"


def adb(*args):
    return subprocess.check_output(["adb", *args], text=True, timeout=11)


def visible_nodes():
    adb("shell", "uiautomator", "dump", "/sdcard/wallet-test.xml")
    xml = adb("shell", "cat", "/sdcard/wallet-test.xml")
    root = ET.fromstring(xml)
    parents = {child: parent for parent in root.iter("node") for child in parent}
    return list(root.iter("node")), parents


def wait_for(labels, package, *, action=False, scroll=False, timeout=35):
    end = time.monotonic() + timeout
    candidate_labels = {label.casefold() for label in labels}
    while time.monotonic() < end:
        try:
            nodes, parents = visible_nodes()
        except (subprocess.SubprocessError, ET.ParseError):
            time.sleep(1)
            continue
        for node in nodes:
            value = node.get("text", "").strip() or node.get("content-desc", "").strip()
            if not node.get("package", "").startswith(package) or value.casefold() not in candidate_labels:
                continue
            if not action:
                return node

            # Text labels can match the action caption. Tap only a node with a button action.
            target = node
            while target is not None and target.get("package", "").startswith(package):
                if target.get("clickable") == "true" and target.get("enabled") == "true":
                    return target
                target = parents.get(target)
        if scroll:
            size = adb("shell", "wm", "size")
            width, height = map(int, re.findall(r"(\d+)x(\d+)", size)[-1])
            adb("shell", "input", "swipe", str(width // 2), str(height * 8 // 10),
                str(width // 2), str(height * 3 // 10), "380")
        time.sleep(1)
    raise AssertionError(f"Wallet test did not reach step: {' or '.join(labels)}")


def tap(node):
    left, top, right, bottom = map(int, re.findall(r"\d+", node.get("bounds", "")))
    adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))


def main():
    adb("shell", "monkey", "-p", APP, "-c", "android.intent.category.LAUNCHER", "1")
    tap(wait_for(("Connect Wallet",), APP, action=True, timeout=45))
    tap(wait_for(("Authorize", "Approve", "Allow"), FAKE_WALLET_PREFIX, action=True))
    tap(wait_for(("Tools", "Tools, tab, 2 of 3"), APP, action=True))
    tap(wait_for(("Wallet actions",), APP, action=True))
    tap(wait_for(("Sign Message",), APP, action=True, scroll=True))
    tap(wait_for(("Sign", "Sign message(s)", "Approve"), FAKE_WALLET_PREFIX, action=True))
    wait_for(("Message signed",), APP)
    print("Official template connected to Fake Wallet and received a signed message through MWA.")


if __name__ == "__main__":
    main()
