"""Steps shared by the bundle scripts of each platform"""
import compileall
import hashlib
import shutil
import subprocess
import sys
from pathlib import Path

# Standard library trees the app never imports at runtime: packaging and
# development only
STDLIB_SKIP = (
    "site-packages", "test", "__pycache__", "idlelib", "ensurepip", "venv",
    "pydoc_data", "tkinter", "turtledemo", "turtle.py", "lib2to3",
)


def matches(stamp: Path, value: str) -> bool:
    """True when the stamp file exists and already holds value."""
    try:
        return stamp.read_text(encoding="utf-8") == value
    except OSError:
        return False


def prune_babel(lib: Path, locales: Path) -> None:
    """Drop the CLDR data Babel ships for languages the app never loads.

    Babel bundles locale data for every locale; keep only the app's languages
    (plus root and en that Babel falls back to) to save tens of megabytes.
    """
    locale_data = lib / "babel" / "locale-data"
    if not locale_data.is_dir():
        return
    langs = {"root", "en"}
    for p in locales.iterdir():
        if p.is_dir():
            langs.add(p.name.split("_")[0])
    for dat in locale_data.glob("*.dat"):
        if dat.stem.split("_")[0] not in langs:
            dat.unlink()


def compile_lib(lib: Path) -> None:
    """Compile the sources under lib/ to .pyc files and drop the sources.

    Each .pyc sits beside its source, where the import system loads it
    without the .py, so the app never compiles at startup and never writes
    into its bundle. Sources compiled by a previous build are already gone,
    so only what this build added gets compiled. Code objects record paths
    relative to lib/, keeping the build machine's paths out of tracebacks.
    """
    # Interpreter-written caches from runs before sources were stripped
    for cache in list(lib.rglob("__pycache__")):
        shutil.rmtree(cache)
    if not compileall.compile_dir(lib, quiet=1, legacy=True, force=True,
                                  workers=0, stripdir=str(lib)):
        sys.exit("compiling the bundled Python sources failed")
    for src in lib.rglob("*.py"):
        src.unlink()


def pip_install(lib: Path, project: Path, *extra: str) -> None:
    """Install project into lib/ with pip, without writing .pyc files."""
    subprocess.run(
        [sys.executable, "-m", "pip", "install", "--target", str(lib),
         "--no-compile", *extra, str(project)],
        check=True)


def install_app(lib: Path, project: Path, locales: Path, stamp: Path) -> None:
    """Install backpack and its dependencies into lib/.

    Keyed on pyproject. On a change resolve and install the full tree (backpack
    plus its dependencies) and prune Babel; otherwise reinstall only backpack
    with --no-deps. --force-reinstall refreshes backpack even when the
    VCS-derived version string has not moved between edits, and --upgrade lets
    pip overwrite the existing backpack/ and dist-info under --target instead of
    warning and leaving the previous build in place.
    """
    key = hashlib.sha256((project / "pyproject.toml").read_bytes()).hexdigest()
    if not matches(stamp, key):
        pip_install(lib, project, "--upgrade")
        prune_babel(lib, locales)
        stamp.write_text(key, encoding="utf-8")
    else:
        pip_install(lib, project, "--no-deps", "--upgrade",
                    "--force-reinstall")

    # pip leaves console-script launchers under bin/ that nothing invokes
    shutil.rmtree(lib / "bin", ignore_errors=True)


def copy_resources(assets: Path, locales: Path, dest: Path) -> None:
    """Copy the frontend and the message catalogs next to lib/.

    The native host serves the frontend from there, and the backpack package
    probes its parents for the catalogs. Only the compiled *.mo catalogs are
    used at runtime.
    """
    shutil.copytree(assets, dest / "assets", dirs_exist_ok=True)
    for mo in locales.rglob("*.mo"):
        dst = dest / "locales" / mo.relative_to(locales)
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(mo, dst)
