import argparse
import shutil
import sys
import zipfile
from pathlib import Path

from bundle import (
    STDLIB_SKIP, compile_lib, copy_resources, install_app, matches
)


def install_runtime(base: Path, bin: Path, lib: Path, pyver: str) -> None:
    """Copy the interpreter DLLs, extension modules and the standard library.

    This depends only on the interpreter, so the caller gates it on a stamp
    and runs it once rather than on every build.
    """
    # Interpreter DLLs that sit next to python.exe
    runtime = [f"python{pyver}.dll", "python3.dll"]
    runtime += [p.name for p in base.glob("vcruntime140*.dll")]
    for name in runtime:
        src = base / name
        if src.is_file():
            shutil.copy2(src, bin / name)

    # Extension modules and DLLs live under lib/
    lib.mkdir(parents=True, exist_ok=True)
    skip = ("_test", "_ctypes_test", "_tkinter", "tcl", "tk")
    for src in (base / "DLLs").iterdir():
        if src.suffix.lower() not in (".pyd", ".dll"):
            continue
        if src.stem.lower().startswith(skip):
            continue
        shutil.copy2(src, lib / src.name)

    # Standard library as plain source, sharing lib/ with third-party modules
    # so every import resolves from a single directory
    shutil.copytree(base / "Lib", lib, dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns(*STDLIB_SKIP))


def main() -> None:
    parser = argparse.ArgumentParser(description="Assemble Windows bundle")
    parser.add_argument("bin", type=Path,
        help="directory holding backpack.exe, assembled in place"
    )
    parser.add_argument("project", type=Path, help="project root to install")
    parser.add_argument("--assets", type=Path,
        help="bundled frontend assets (default: {bin}/../assets)"
    )
    parser.add_argument("--locales", type=Path,
        help="bundled message catalogs (default: {bin}/../locales)"
    )
    parser.add_argument("--lib", default="lib",
        help="module subdirectory name (default: lib)"
    )
    parser.add_argument("--archive", type=Path,
        help="write a zip of the bundle to this path"
    )
    parser.add_argument("--name", default="backpack",
        help="top-level directory inside the archive (default: backpack)"
    )
    args = parser.parse_args()

    base = Path(sys.base_prefix)
    bin = args.bin
    lib = bin / args.lib
    assets = args.assets or bin.parent / "assets"
    locales = args.locales or bin.parent / "locales"
    pyver = f"{sys.version_info.major}{sys.version_info.minor}"
    bin.mkdir(parents=True, exist_ok=True)

    # Runtime layer, keyed on the interpreter behind this script. A matching
    # stamp means lib/ already holds the right stdlib and DLLs, so skip it.
    runtime_stamp = bin / ".stamp-runtime"
    runtime_key = f"{base}\n{sys.version}"
    if not matches(runtime_stamp, runtime_key):
        install_runtime(base, bin, lib, pyver)
        runtime_stamp.write_text(runtime_key, encoding="utf-8")

    install_app(lib, args.project, locales, bin / ".stamp-deps")
    compile_lib(lib)
    copy_resources(assets, locales, bin)

    if not args.archive:
        return

    # Pack the distributable package
    members = [
        p for p in bin.iterdir()
        if p.is_file() and p.suffix.lower() in (".exe", ".dll", ".pyd")
    ]
    for sub in (args.lib, "assets", "locales"):
        members += [p for p in (bin / sub).rglob("*") if p.is_file()]
    with zipfile.ZipFile(args.archive, "w", zipfile.ZIP_DEFLATED) as f:
        for path in members:
            arc = Path(args.name) / path.relative_to(bin)
            f.write(path, arc.as_posix())


if __name__ == "__main__":
    main()
