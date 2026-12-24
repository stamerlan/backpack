#include "paths.h"

#include <cstdlib>

#include <pwd.h>
#include <unistd.h>

#include "traced_error.h"

static std::filesystem::path home_dir(void)
{
	if (const char *home = getenv("HOME"); home && *home)
		return home;
	if (const passwd *pw = getpwuid(getuid()); pw && pw->pw_dir)
		return pw->pw_dir;
	throw traced_error("no home directory");
}

std::filesystem::path appdata(void)
{
	return home_dir() / "Library/Application Support/backpack";
}

std::filesystem::path appcache(void)
{
	return home_dir() / "Library/Caches/backpack";
}

std::filesystem::path applogs(void)
{
	return home_dir() / "Library/Logs/backpack";
}
