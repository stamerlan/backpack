"""Assemble backpack.app around the native macOS host.

The app is self-contained: it ships the interpreter the host was linked against
(the install behind the build venv) and every library that isn't part of macOS.

    Contents/MacOS/backpack         the native host
    Contents/Frameworks/            libpython and other shared libraries
    Contents/Resources/lib/         standard library, backpack, dependencies
    Contents/Resources/assets/      frontend
    Contents/Resources/locales/     message catalogs
"""
import argparse
import hashlib
import plistlib
import re
import shutil
import subprocess
import sys
import sysconfig
from importlib.metadata import distributions
from pathlib import Path

from bundle import (
    STDLIB_SKIP, compile_lib, copy_resources, install_app, matches
)
from pyconfig import python_dylib

SYSTEM_LIBS = ("/usr/lib/", "/System/Library/")
LOAD_RE = re.compile(
    r"cmd LC_(?:LOAD|LOAD_WEAK|REEXPORT)_DYLIB\n.*\n\s*name (.+) \(offset"
)
MINOS_RE = re.compile(
    r"(?:cmd LC_BUILD_VERSION\n.*\n.*\n\s*minos"
    r"|cmd LC_VERSION_MIN_MACOSX\n.*\n\s*version) ([\d.]+)"
)


def run(*args: str | Path) -> str:
    """Run a tool and return its output; on failure exit with its errors."""
    ret = subprocess.run(args, capture_output=True, text=True)
    if ret.returncode:
        sys.exit(f"{args[0]} failed: {ret.stderr}")
    return ret.stdout


def install_stdlib(lib: Path) -> None:
    """Copy the standard library and its extension modules into lib/."""
    stdlib = Path(sysconfig.get_path("stdlib"))
    shutil.copytree(stdlib, lib, ignore=shutil.ignore_patterns(
        *STDLIB_SKIP, "lib-dynload", "config-*", "sitecustomize.py",
        "EXTERNALLY-MANAGED"
    ))
    skip = ("_test", "_ctypes_test", "_tkinter", "_xxtestfuzz")
    for src in (stdlib / "lib-dynload").glob("*.so"):
        if not src.name.startswith(skip):
            shutil.copy2(src, lib / src.name)


def bundle_dylibs(files: list[Path], frameworks: Path) -> list[Path]:
    """Make files load their libraries from the bundle.

    Copies each library that isn't part of macOS into frameworks, along with
    its own dependencies, and points the references at the copy. References
    relative to the file, which wheels with bundled libraries use, stay as they
    are. Returns files plus all the libraries in frameworks.
    """
    python = python_dylib().resolve()
    names = {python: f"libpython{sysconfig.get_python_version()}.dylib"}
    copied: set[str] = set()

    # Each file with the directory its relative references start from, for a
    # library copied from elsewhere
    queue: list[tuple[Path, Path | None]] = [(f, None) for f in files]
    done: list[Path] = []
    while queue:
        path, origin = queue.pop()
        done.append(path)
        changes: list[str] = []
        for ref in sorted(set(LOAD_RE.findall(run("otool", "-l", path)))):
            if ref.startswith(SYSTEM_LIBS):
                continue
            if not ref.startswith("@"):
                src = Path(ref)
            elif origin:
                src = origin / ref.split("/", 1)[1]
            else:
                continue
            src = src.resolve()
            name = names.setdefault(src, Path(ref).name)
            changes += ["-change", ref, f"@rpath/{name}"]
            if name in copied:
                continue
            if list(names.values()).count(name) > 1:
                sys.exit(f"{path}: several libraries are named {name}")
            copied.add(name)
            dst = frameworks / name
            shutil.copy(src, dst)
            dst.chmod(0o755)
            run("install_name_tool", "-id", f"@rpath/{name}", dst)
            queue.append((dst, src.parent))
        if changes:
            path.chmod(0o755)
            run("install_name_tool", *changes, path)
    return done


def min_macos(files: list[Path]) -> str:
    """The lowest macOS version every one of files runs on."""
    versions = {
        v for f in files for v in MINOS_RE.findall(run("otool", "-l", f))
    }
    return max(versions, key=lambda v: [int(n) for n in v.split(".")])


def app_version(lib: Path) -> str:
    """Version of the bundled backpack.

    The one installed in the build venv is as old as the venv.
    """
    return next(iter(distributions(name="backpack", path=[str(lib)]))).version


def write_info(template: Path, dest: Path, version: str, macos: str) -> None:
    info = plistlib.loads(template.read_bytes())
    # Only the release number is allowed here, without a dev or local part
    release = re.match(r"\d+(\.\d+)*", version)
    info["CFBundleShortVersionString"] = release[0] if release else "0"
    info["CFBundleVersion"] = info["CFBundleShortVersionString"]
    info["LSMinimumSystemVersion"] = macos
    dest.write_bytes(plistlib.dumps(info))


def main() -> None:
    parser = argparse.ArgumentParser(description="Assemble macOS app")
    parser.add_argument("out", type=Path,
        help="directory to assemble backpack.app in"
    )
    parser.add_argument("project", type=Path, help="project root to install")
    parser.add_argument("exe", type=Path, help="native host executable")
    parser.add_argument("--archive", action="store_true",
        help="pack the app into {out}/backpack-{version}-{out name}.zip"
    )
    args = parser.parse_args()

    app = args.out / "backpack.app"
    contents = app / "Contents"
    exe = contents / "MacOS" / "backpack"
    frameworks = contents / "Frameworks"
    res = contents / "Resources"
    lib = res / "lib"
    assets = args.out.parent / "assets"
    locales = args.out.parent / "locales"
    native = args.project / "src" / "native" / "macos"

    # Start over when the interpreter or the dependencies change, otherwise
    # only refresh what belongs to the project. The stamps are kept out of the
    # app, so it ships and signs nothing but itself.
    stamp = args.out / ".stamp-app"
    deps_stamp = args.out / ".stamp-deps"
    pyproject = (args.project / "pyproject.toml").read_bytes()
    key = "\n".join((
        sys.base_prefix, sys.version, hashlib.sha256(pyproject).hexdigest()
    ))
    if not (lib.is_dir() and matches(stamp, key)):
        stamp.unlink(missing_ok=True)
        deps_stamp.unlink(missing_ok=True)
        shutil.rmtree(app, ignore_errors=True)
        install_stdlib(lib)
    # pip keeps the metadata of another version
    for info in lib.glob("backpack-*.dist-info"):
        shutil.rmtree(info)
    install_app(lib, args.project, locales, deps_stamp)
    version = app_version(lib)
    stamp.write_text(key, encoding="utf-8")
    compile_lib(lib)

    for name in ("assets", "locales"):
        shutil.rmtree(res / name, ignore_errors=True)
    copy_resources(assets, locales, res)
    shutil.copy2(assets / "icons" / "app.icns", res / "app.icns")

    for dir in (exe.parent, frameworks):
        dir.mkdir(exist_ok=True)
    shutil.copy2(args.exe, exe)
    files = [exe, *frameworks.glob("*.dylib")]
    files += [f for f in lib.rglob("*") if f.suffix in (".so", ".dylib")]
    files = sorted(set(bundle_dylibs(files, frameworks)))
    write_info(native / "Info.plist", contents / "Info.plist", version,
               min_macos(files))

    # Ad-hoc signature, inside out: Apple silicon runs signed code only, and
    # the changes above broke the signatures the files had
    run("codesign", "--force", "--sign", "-", *files)
    run("codesign", "--force", "--sign", "-", app)

    if args.archive:
        archive = args.out / f"backpack-{version}-{args.out.resolve().name}.zip"
        archive.unlink(missing_ok=True)
        run("ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", app,
            archive)


if __name__ == "__main__":
    main()
