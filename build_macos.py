"""Build and sign the native macOS app using the installed Command Line Tools."""

import argparse
import platform
import plistlib
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent


VERSION = "0.1.2"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dmg", action="store_true", help="Build the standalone universal macOS installer")
    args = parser.parse_args()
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
        architectures = ("arm64", "x86_64") if args.dmg else (platform.machine(),)
        slices = []
        for arch in architectures:
            binary = stage / f"OutlineTodo-{arch}"
            flags = ["-D", "BUNDLED_PYTHON"] if args.dmg else []
            subprocess.run([
                "xcrun", "swiftc", "-O", "-target", f"{arch}-apple-macos13.0", *flags,
                str(ROOT / "macos" / "Launcher.swift"), "-o", str(binary),
            ], check=True)
            slices.append(str(binary))
        subprocess.run(["lipo", "-create", *slices, "-output", str(executables / "OutlineTodo")], check=True)
        for name in ("server.py", "store.py", "transfer.py"):
            shutil.copyfile(ROOT / "app" / name, resources / name)
        static = resources / "static"
        static.mkdir()
        for name in (
            "index.html", "styles.css", "deadline-picker.css", "today.css", "app.js", "reorder.js",
            "theme.js", "archive.js", "search.js", "schedule.js", "today.js",
        ):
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
                "CFBundleVersion": "3",
                "CFBundleShortVersionString": VERSION,
                "CFBundleDevelopmentRegion": "zh_CN",
                "CFBundleLocalizations": ["zh_CN"],
                "CFBundleIconFile": "OutlineTodo.icns",
                "LSMinimumSystemVersion": "13.0",
                "NSHighResolutionCapable": True,
                "LSApplicationCategoryType": "public.app-category.productivity",
                "NSAppTransportSecurity": {"NSAllowsLocalNetworking": True},
            }, handle)
        if args.dmg:
            from macos.runtime import bundle_runtime

            bundle_runtime(contents, stage, build / "download-cache")
            shutil.copyfile(ROOT / "LICENSE", resources / "Licenses" / "Outline-Todo.txt")
        subprocess.run(["codesign", "--force", "--sign", "-", str(app)], check=True)
        subprocess.run(["codesign", "--verify", "--strict", str(app)], check=True)
        if args.dmg:
            volume = stage / "volume"
            volume.mkdir()
            (volume / "Applications").symlink_to("/Applications")
            app = app.rename(volume / app.name)
            image = stage / f"Outline-Todo-{VERSION}-macOS-universal.dmg"
            subprocess.run([
                "hdiutil", "create", "-quiet", "-volname", "Outline Todo", "-format", "UDZO",
                "-fs", "HFS+", "-srcfolder", str(volume), str(image),
            ], check=True)
            subprocess.run(["hdiutil", "verify", "-quiet", str(image)], check=True)
            image.replace(build / image.name)
            print(build / image.name)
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
