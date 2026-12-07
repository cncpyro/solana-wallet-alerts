import subprocess
import sys
from zipfile import ZipFile


def verify(apk_path, dexdump):
    with ZipFile(apk_path) as archive:
        names = archive.namelist()
        for abi in ("arm64-v8a", "x86_64"):
            if not any(name.startswith(f"lib/{abi}/") for name in names):
                raise SystemExit(f"APK is missing {abi} libraries")

    constructors = {
        "Landroidx/work/impl/WorkDatabase_Impl;",
        "Landroidx/work/OverwritingInputMerger;",
        "Landroidx/work/ArrayCreatingInputMerger;",
    }
    found = set()
    descriptor = method = ""
    with subprocess.Popen(
        [dexdump, "-l", "plain", apk_path],
        stdout=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
    ) as process:
        for line in process.stdout:
            key, _, value = line.strip().partition(":")
            key, value = key.strip(), value.strip().strip("'")
            if key == "Class descriptor":
                descriptor, method = value, ""
            elif descriptor in constructors:
                if key == "name":
                    method = value
                elif key == "type" and method == "<init>" and value == "()V":
                    found.add(descriptor)
        if process.wait():
            raise SystemExit("Android dexdump could not read the APK")

    missing = constructors - found
    if missing:
        raise SystemExit("Missing Android startup constructors: " + ", ".join(sorted(missing)))
    print("Verified both CPU architectures and all three WorkManager constructors.")


if __name__ == "__main__":
    verify(*sys.argv[1:])
