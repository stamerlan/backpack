#include "localappdata.h"

#include <memory>

#include <windows.h>
#include <knownfolders.h>
#include <shlobj.h>

#include "winerr.h"

std::wstring localappdata(void)
{
	PWSTR raw = nullptr;
	HRESULT hr = SHGetKnownFolderPath(
		FOLDERID_LocalAppData, 0, nullptr, &raw);
	std::unique_ptr<wchar_t, decltype(&CoTaskMemFree)> base(
		raw, CoTaskMemFree);
	if (FAILED(hr))
		throw com_error(hr, "no local app data folder");

	std::wstring dir = std::wstring(base.get()) + L"\\backpack";
	CreateDirectoryW(dir.c_str(), nullptr);
	return dir;
}
