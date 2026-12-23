"""Write build configuration for the native host.

The build scripts run this with the build interpreter before compiling, so the
native host compiles and links against that exact CPython. A .props output is an
MSBuild property sheet imported by backpack.vcxproj, a .mk output is a makefile
included by src/native/macos/Makefile.

sys.base_prefix (not sys.prefix) is used so a build venv resolves to the base
install that actually ships the headers and the library.
"""

import sys
import sysconfig
from importlib.metadata import version
from pathlib import Path
from textwrap import dedent
from xml.sax.saxutils import escape

# WKPreferences.inactiveSchedulingPolicy is only available since this version
MACOS_MIN = (14, 0)


def python_dylib() -> Path:
    """The Python shared library on macOS."""
    framework = sysconfig.get_config_var("PYTHONFRAMEWORK")
    if framework:
        return Path(sys.base_prefix) / framework
    if not sysconfig.get_config_var("Py_ENABLE_SHARED"):
        sys.exit("Python is built without a shared library, can't embed it")
    return (Path(sysconfig.get_config_var("LIBDIR"))
            / sysconfig.get_config_var("LDLIBRARY"))


def msbuild_props() -> str:
    AppVersion = version("backpack")
    PythonIncludeDir = rf"{sys.base_prefix}\include"
    PythonLibsDir = rf"{sys.base_prefix}\libs"
    PythonLib = f"python{sys.version_info.major}{sys.version_info.minor}.lib"
    PythonVersion = f"{sys.version_info.major}.{sys.version_info.minor}"

    return dedent(f"""\
        <?xml version="1.0" encoding="utf-8"?>
        <Project xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
          <PropertyGroup>
            <AppVersion>{escape(AppVersion)}</AppVersion>
            <PythonIncludeDir>{escape(PythonIncludeDir)}</PythonIncludeDir>
            <PythonLibsDir>{escape(PythonLibsDir)}</PythonLibsDir>
            <PythonLib>{escape(PythonLib)}</PythonLib>
            <PythonVersion>{escape(PythonVersion)}</PythonVersion>
          </PropertyGroup>
        </Project>
        """)


def makefile() -> str:
    # Not lower than Python itself supports
    target = str(sysconfig.get_config_var("MACOSX_DEPLOYMENT_TARGET") or "0")
    macos = max(MACOS_MIN, tuple(int(n) for n in target.split(".")))
    return dedent(f"""\
        PYTHON_INCLUDE := {sysconfig.get_config_var("INCLUDEPY")}
        PYTHON_DYLIB := {python_dylib()}
        MACOS_MIN := {".".join(str(n) for n in macos)}
        """)


def main() -> None:
    out = Path(sys.argv[1])
    text = makefile() if out.suffix == ".mk" else msbuild_props()
    # Keep the timestamp when nothing changed, so make has nothing to rebuild
    if out.is_file() and out.read_text(encoding="utf-8") == text:
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
