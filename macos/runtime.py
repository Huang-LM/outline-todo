"""Assemble the universal, offline Python runtime used by the release DMG."""

import hashlib
import shutil
import subprocess
import tarfile
import tempfile
import zipfile
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen

BUILD = "20261124"
VERSION = "3.13.18"
CHECKSUMS = {
    "aarch64": "296f0903cccda15a5c9d3d8393cd2204718aeffd9b095a00f812d75c7b1c0967",
    "x86_64": "bb16e167ec9e38368118ce3e43ba2c7852fea2cdba16e1852555a8997747f78a",
}
SOURCES_SHA256 = "681b8cbee298230348ff774c20dab36e6d849c8974be0bda5c3df8677bf52488"


def verified_archive(cache, name, url, digest):
    target = cache / name
    if target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == digest:
        return target
    with tempfile.TemporaryDirectory(dir=cache) as tmp:
        incoming = Path(tmp) / name
        with urlopen(url, timeout=120) as response, incoming.open("wb") as out:
            shutil.copyfileobj(response, out)
        if hashlib.sha256(incoming.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Unexpected SHA-256 for {name}")
        incoming.replace(target)
    return target


def bundle_runtime(contents, stage, cache):
    cache.mkdir(parents=True, exist_ok=True)
    resources = contents / "Resources"
    lib = resources / "python" / "lib"
    lib.mkdir(parents=True)
    notices = resources / "Licenses"
    notices.mkdir()
    interpreters = []
    for arch, digest in CHECKSUMS.items():
        name = f"cpython-{VERSION}+{BUILD}-{arch}-apple-darwin-install_only_stripped.tar.gz"
        url = f"https://github.com/astral-sh/python-build-standalone/releases/download/{BUILD}/{quote(name)}"
        archive = verified_archive(cache, name, url, digest)
        with tarfile.open(archive) as tar:
            binary = stage / f"python-{arch}"
            binary.write_bytes(tar.extractfile("python/bin/python3.13").read())
            interpreters.append(str(binary))
            if arch == "aarch64":
                # The service uses pure Python modules and extensions built into the interpreter.
                # Python finds this archive relative to PYTHONHOME, including its startup codecs.
                with zipfile.ZipFile(lib / "python313.zip", "w", zipfile.ZIP_DEFLATED) as stdlib:
                    prefix = "python/lib/python3.13/"
                    omit = {"site-packages", "test", "ensurepip", "idlelib", "tkinter", "turtledemo", "venv"}
                    for item in tar:
                        if not item.name.startswith(prefix) or not item.name.endswith(".py") or not item.isfile():
                            continue
                        relative = item.name[len(prefix):]
                        if relative.split("/")[0] not in omit and not relative.startswith("_sysconfigdata"):
                            stdlib.writestr(relative, tar.extractfile(item).read())
                (notices / "Python.txt").write_bytes(tar.extractfile(prefix + "LICENSE.txt").read())

    helper = contents / "MacOS" / "OutlinePython"
    subprocess.run(["lipo", "-create", *interpreters, "-output", str(helper)], check=True)
    helper.chmod(0o755)
    subprocess.run(["codesign", "--force", "--sign", "-", str(helper)], check=True)

    source = verified_archive(
        cache, f"standalone-sources-{BUILD}.tar.gz",
        f"https://codeload.github.com/astral-sh/python-build-standalone/tar.gz/refs/tags/{BUILD}",
        SOURCES_SHA256,
    )
    with tarfile.open(source) as tar:
        for item in tar:
            parts = Path(item.name).parts
            if len(parts) == 2 and parts[1].startswith("LICENSE") and item.isfile():
                (notices / parts[1]).write_bytes(tar.extractfile(item).read())
