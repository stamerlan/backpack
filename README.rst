Backpacking trip planner
========================

Setup
-----

The build owns its Python environment: ``build`` creates a virtual environment
under ``bin/{os}-{arch}/.venv`` and installs the package with its tools into it,
so no preinstalled environment isneeded. A valid venv is reused, so repeat
builds and test runs stay fast; it is wiped by ``clean`` with the rest of
``bin/``. If you want an environment for editing or running the app by hand,
create your own (e.g. ``.venv`` at the repo root); the build never touches it.

Build the frontend and message catalogs once so the app has assets to load. Node
packages and the compiled UI land under ``bin/``. This also builds the native
app, which requires ``msvc`` on Windows and the Xcode command line tools on
macOS::

    build.bat        # Windows
    sh build.sh      # macOS

Development
-----------

Use two terminals. The first serves the frontend with hot reload::

    dev.bat                                                       # Windows
    npm --prefix bin exec -- vite --config src/ui/vite.config.ts  # macOS

The second runs the built app pointed at that dev server, so frontend edits
refresh without a rebuild::

    bin\windows-x64\backpack.exe --dev                          # Windows
    bin/macos-arm64/backpack.app/Contents/MacOS/backpack --dev      # macOS

``--dev`` takes an optional URL for a dev server other than
``http://localhost:5173``, ``--debug`` logs more and on macOS lets Safari
inspect the page. The app runs the Python code bundled with it, compiled to
``.pyc`` with the sources stripped, and without ``--dev`` its own copy of the
frontend, so run the build script after changing them.

Checks
------

From the root, ``pytest`` type checks the Python sources through pytest-mypy,
one item per file::

    test.bat pytest        # Windows
    sh test.sh pytest      # macOS

TypeScript is checked separately::

    npm --prefix bin exec -- tsc --noEmit -p src/ui

Tests
-----

From the root, ``pytest`` runs the Python test suite (the same command also
type checks the sources through pytest-mypy)::

    test.bat pytest        # Windows
    sh test.sh pytest      # macOS

Vitest runs the frontend tests once::

    test.bat vitest        # Windows
    sh test.sh vitest      # macOS

Use this to re-run the frontend tests as files change::

    npm --prefix bin exec -- vitest --config src/ui/vite.config.ts

``gtest`` builds and runs the C++ tests from ``tests/native``. They use
GoogleTest from ``lib/googletest`` and need the same compiler as the native app,
but no Python. The tests run under AddressSanitizer, on macOS also under
ThreadSanitizer. The build scripts don't build them::

    test.bat gtest         # Windows
    sh test.sh gtest       # macOS

Run all suites together with ``test.bat`` / ``sh test.sh`` (no argument).

Translations
------------

User facing Python strings are wrapped in ``i18n.gettext`` (or ``ngettext`` for
plurals), extracted with Babel into gettext catalogs under ``locales/``, and
negotiated at runtime against the OS locale. English is the source language and
the message id, so a missing catalog or entry falls back to the English text and
the app runs without any compiled catalog. Supported languages are listed in
``SUPPORTED_LANG`` in ``src/backpack/i18n.py``; the frontend keeps its own
catalogs under ``src/ui/locales/``.

Each language owns a catalog at ``locales/<lang>/LC_MESSAGES/backpack.po``.
The extraction config lives in ``babel.cfg`` and all commands run from the
repository root. ``pybabel`` lives in the build venv
(``bin/{os}-{arch}/.venv``); run it from there or from your own venv.

After changing or adding wrapped strings, refresh the template and merge the new
messages into every existing catalog::

    pybabel extract -F babel.cfg -o locales/backpack.pot .
    pybabel update -i locales/backpack.pot -d locales -D backpack

``update`` marks changed entries ``fuzzy``; edit the ``msgstr`` values in each
``.po`` and drop the ``fuzzy`` flag once a translation is confirmed.

To add a new backend language, extend ``SUPPORTED_LANG`` in
``src/backpack/i18n.py``, create its catalog from the template, then fill in the
translations (``ru`` shown here)::

    pybabel init -i locales/backpack.pot -d locales -D backpack -l ru

Compile every catalog to the binary ``.mo`` files the app loads. Run this after
any ``.po`` edit and before packaging (the build scripts wrap it)::

    pybabel compile -d locales -D backpack

Commit the ``.pot`` and ``.po`` sources; the generated ``.mo`` files are build
artifacts.

The frontend keeps its own catalogs as plain JSON under ``src/ui/locales/``, one
file per language (``en.json``, ``ru.json``), loaded by i18next in
``src/ui/i18n.ts``. There is no extraction step: keys are added by hand as strings
are wrapped in ``t("...")``, with English as the source and fallback, so a
missing key renders its English text. After editing a wrapped string, mirror the
key in every ``src/ui/locales/*.json`` file.

To add the same language on the frontend, copy ``src/ui/locales/en.json`` to
``src/ui/locales/<lang>.json``, translate its values, then register the language
in ``src/ui/i18n.ts`` by adding it to ``supported_languages`` and importing it
into the i18next ``resources`` map. Both sides negotiate against the same tag,
so add a language to the backend ``SUPPORTED_LANG`` and the frontend
``supported_languages`` together.

Building
--------

Build tasks are driven by small per OS scripts at the repository root:
``.bat`` on Windows and ``.sh`` on macOS. Common commands (Windows form
shown; use ``sh <name>.sh`` on macOS)::

    build.bat          # frontend assets + catalogs + native host + bundle
    build.bat --debug  # same, native host built in Debug
    build.bat --app    # also pack the bundle into a distributable zip
    test.bat           # run all tests (reports in bin/{os}-{arch}/)
    test.bat pytest    # python tests only
    test.bat vitest    # UI tests only
    test.bat gtest     # build and run C++ tests only
    dev.bat            # serve the frontend with hot reload (Windows only)

The native host requires ``msvc`` on Windows (run from a Visual Studio developer
prompt, or install the VS Build Tools) and the Xcode command line tools on
macOS. On other systems ``build.sh`` builds the frontend assets and catalogs
only.

On Windows ARM64, the ``cryptography`` python package has no prebuilt wheels, so
pip builds it from source with Rust, which needs OpenSSL. Use ``vcpkg`` (run
from a Visual Studio developer prompt) to install OpenSSL to an empty folder::

    mkdir c:\bin\openssl-arm64
    cd c:\bin\openssl-arm64
    vcpkg new --application
    vcpkg add port openssl
    vcpkg install --triplet arm64-windows-static-md

Then point the build at it before running ``build.bat`` (``setx`` keeps the
variables for new terminals)::

    set "OPENSSL_DIR=%CD%\vcpkg_installed\arm64-windows-static-md"
    set "OPENSSL_STATIC=1"

The ``static-md`` triplet links OpenSSL into the ``cryptography`` extension
against the DLL C runtime Rust uses by default, so no OpenSSL DLLs ship with
the app. pip caches the built wheel, so this only rebuilds when the
``cryptography`` version changes.

Artifacts are placed under ``bin/{os}-{arch}/`` where ``{os}`` is ``windows``,
``linux``, or ``macos`` and ``{arch}`` is ``x64`` or ``arm64``. Node modules are
shared at ``bin/node_modules/``.

Running a release
-----------------

Each GitHub release includes a generated launcher with that tag's version, zip
URL, and SHA256 hardcoded. Fetching it with curl also skips macOS quarantine
and Windows SmartScreen, which hit a browser-downloaded unsigned zip.

macOS, latest::

    curl -fsSL https://github.com/stamerlan/backpack/releases/latest/download/run.sh | sh

Windows 11, latest (use ``curl.exe``, not ``curl``)::

    curl.exe -fsSL https://github.com/stamerlan/backpack/releases/latest/download/run.ps1 | powershell -NoProfile -ExecutionPolicy Bypass -Command -

A specific tag is the same file on that release. macOS::

    curl -fsSL https://github.com/stamerlan/backpack/releases/download/v0.1.0/run.sh | sh

The launcher caches the downloaded zip and unpacked app under a per user cache
directory, keyed by the release SHA256. A later run reuses the cached image when
the SHA still matches and only downloads again when it does not, so repeated
runs start without a fresh download. The cache lives at
``$XDG_CACHE_HOME/backpack`` (default ``~/.cache/backpack``) on macOS and
``%LOCALAPPDATA%\backpack\cache`` on Windows; set ``BACKPACK_CACHE`` to
override it.

Packaging
---------

Packaging cannot cross-compile, so build on the target OS::

    build.bat --app        # Windows
    sh build.sh --app      # macOS

The native host embeds CPython, so the app ships its own interpreter. Everything
comes from the build's own Python, the base install behind the build venv
(``sys.base_prefix``). Because the host is linked against that same interpreter,
the bundled libraries, extension modules, and standard library match its ABI.

On Windows ``scripts/winbundle.py`` assembles the bundle in place under
``bin/windows-x64/`` next to ``backpack.exe``: the interpreter DLLs sit beside
the exe, while the standard library, extension modules, the ``backpack``
package, and its runtime dependencies (``pip install --target lib .``) all
land under ``lib/``, with the frontend ``assets`` and compiled ``locales``
alongside. ``build.bat`` runs this on every build, so ``backpack.exe`` runs
straight from ``bin/windows-x64/``; ``--app`` additionally packs it into the
versioned ``.zip`` written to ``bin/windows-x64/``.

On macOS ``scripts/macbundle.py`` assembles ``bin/{os}-{arch}/backpack.app``:
the standard library, extension modules, the ``backpack`` package, and its
dependencies land under ``Contents/Resources/lib/``, next to ``assets`` and
``locales``. The Python library and every library it or an extension module needs
beyond those of macOS are copied to ``Contents/Frameworks/``. ``build.sh`` runs
this on every build; ``--app`` additionally packs the app into the versioned
``.zip``.

The app requires at least the macOS version its libraries were built for. With a
Homebrew Python that is close to the version of the build machine, a Python from
python.org supports older ones. The signature is ad-hoc, so Gatekeeper blocks a
copy downloaded with a browser until it is allowed in System Settings.
