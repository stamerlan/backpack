#include "paths.h"

#include <memory>

#include <windows.h>
#include <knownfolders.h>
#include <shlobj.h>

#include "winerr.h"

/* The app's folder in a system one */
static std::filesystem::path app_folder(REFKNOWNFOLDERID id)
{
	PWSTR raw = nullptr;
	HRESULT hr = SHGetKnownFolderPath(id, 0, nullptr, &raw);
	std::unique_ptr<wchar_t, decltype(&CoTaskMemFree)> base(
		raw, CoTaskMemFree);
	if (FAILED(hr))
		throw com_error(hr, "SHGetKnownFolderPath() failed");
	return std::filesystem::path(base.get()) / "backpack";
}

std::filesystem::path appdata(void)
{
	return app_folder(FOLDERID_RoamingAppData);
}

std::filesystem::path appcache(void)
{
	return app_folder(FOLDERID_LocalAppData);
}

std::filesystem::path applogs(void)
{
	return appcache() / "logs";
}
