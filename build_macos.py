"""Build and sign the native macOS app using the installed Command Line Tools."""

import platform
import plistlib
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main():
    build = ROOT / "build"
    build.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=build) as tmp:
        stage = Path(tmp)
        app = stage / "Outline Todo.app"
        contents = app / "Contents"
        resources = contents / "Resources"
        executables = contents / "MacOS"
        executables.mkdir(parents=True)
        resources.mkdir()
        subprocess.run([
            "xcrun", "swiftc", "-O", "-target", f"{platform.machine()}-apple-macos13.0",
            str(ROOT / "macos" / "Launcher.swift"), "-o", str(executables / "OutlineTodo"),
        ], check=True)
        for name in ("server.py", "store.py", "transfer.py"):
            shutil.copyfile(ROOT / "app" / name, resources / name)
        static = resources / "static"
        static.mkdir()
        for name in ("index.html", "styles.css", "app.js", "reorder.js", "theme.js", "archive.js", "search.js"):
            shutil.copyfile(ROOT / "app" / "static" / name, static / name)
        shutil.copyfile(ROOT / "macos" / "OutlineTodo.icns", resources / "OutlineTodo.icns")
        with (contents / "Info.plist").open("wb") as handle:
            plistlib.dump({
                "CFBundleName": "Outline Todo",
                "CFBundleDisplayName": "Outline Todo",
                "CFBundleExecutable": "OutlineTodo",
                "CFBundleIdentifier": "io.github.huang-lm.outline-todo",
                "CFBundleInfoDictionaryVersion": "6.0",
                "CFBundlePackageType": "APPL",
                "CFBundleVersion": "1",
                "CFBundleShortVersionString": "0.1.0",
                "CFBundleDevelopmentRegion": "zh_CN",
                "CFBundleLocalizations": ["zh_CN"],
                "CFBundleIconFile": "OutlineTodo.icns",
                "LSMinimumSystemVersion": "13.0",
                "NSHighResolutionCapable": True,
                "LSApplicationCategoryType": "public.app-category.productivity",
                "NSAppTransportSecurity": {"NSAllowsLocalNetworking": True},
            }, handle)
        subprocess.run(["codesign", "--force", "--sign", "-", str(app)], check=True)
        subprocess.run(["codesign", "--verify", "--strict", str(app)], check=True)
        destination = build / app.name
        previous = stage / "previous.app"
        if destination.exists():
            destination.rename(previous)
        try:
            app.rename(destination)
        except OSError:
            if previous.exists():
                previous.rename(destination)
            raise
        print(destination)


if __name__ == "__main__":
    main()
