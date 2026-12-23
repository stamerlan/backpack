#include "dialog.h"
#include <expected>
#include <utility>
#include <vector>
#include <wrl/client.h>
#include <shobjidl.h>
#include "logger.h"
#include "utf8.h"
#include "winerr.h"

#pragma comment(lib, "ole32.lib")

using Microsoft::WRL::ComPtr;

using wfilters_t = std::vector<std::pair<std::wstring, std::wstring>>;

static wfilters_t widen(const window_t::filters_t& filters)
{
	wfilters_t ret;
	ret.reserve(filters.size());
	for (const auto& [name, spec] : filters)
		ret.emplace_back(utf8_to_wstr(name), utf8_to_wstr(spec));
	return ret;
}

static HRESULT item_to_path(IShellItem *item, std::string& out)
{
	PWSTR psz = nullptr;
	HRESULT hr = item->GetDisplayName(SIGDN_FILESYSPATH, &psz);
	if (SUCCEEDED(hr) && psz)
		out = wstr_to_utf8(psz);
	if (psz)
		CoTaskMemFree(psz);
	return hr;
}

static std::expected<ComPtr<IFileDialog>, HRESULT>
new_dialog(REFCLSID clsid, FILEOPENDIALOGOPTIONS extra,
	const wfilters_t& filters) noexcept
{
	ComPtr<IFileDialog> dlg;
	HRESULT hr = CoCreateInstance(clsid, nullptr, CLSCTX_INPROC_SERVER,
		IID_PPV_ARGS(&dlg));
	if (FAILED(hr)) {
		logger::error("create dialog failed: {}", fmt_err(hr));
		return std::unexpected(hr);
	}

	FILEOPENDIALOGOPTIONS fos;
	dlg->GetOptions(&fos);
	dlg->SetOptions(fos | FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR | extra);

	std::vector<COMDLG_FILTERSPEC> filter_spec;
	filter_spec.reserve(filters.size());
	for (const auto& f : filters)
		filter_spec.push_back({ f.first.c_str(), f.second.c_str() });
	if (!filter_spec.empty()) {
		dlg->SetFileTypes(
			static_cast<UINT>(filter_spec.size()),
			filter_spec.data()
		);
	}
	return dlg;
}

static window_t::paths_t show(IFileDialog *dlg, HWND owner) noexcept
{
	std::vector<std::string> paths;

	HRESULT hr = dlg->Show(owner);
	if (FAILED(hr)) {
		if (hr != HRESULT_FROM_WIN32(ERROR_CANCELLED))
			logger::error("show dialog failed: {}", fmt_err(hr));
		return std::unexpected(to_op_error(hr));
	}

	FILEOPENDIALOGOPTIONS fos = 0;
	dlg->GetOptions(&fos);
	if (fos & FOS_ALLOWMULTISELECT) {
		ComPtr<IFileOpenDialog> open;
		hr = dlg->QueryInterface(IID_PPV_ARGS(&open));

		ComPtr<IShellItemArray> items;
		if (SUCCEEDED(hr))
			hr = open->GetResults(&items);

		DWORD count = 0;
		if (SUCCEEDED(hr))
			hr = items->GetCount(&count);

		/* an unreadable item is skipped, the rest are still returned */
		for (DWORD i = 0; SUCCEEDED(hr) && i < count; ++i) {
			ComPtr<IShellItem> item;
			std::string path;
			HRESULT item_hr = items->GetItemAt(i, &item);
			if (SUCCEEDED(item_hr))
				item_hr = item_to_path(item.Get(), path);
			if (SUCCEEDED(item_hr))
				paths.push_back(std::move(path));
			else
				logger::warning("skip selected item {}: {}", i,
					fmt_err(item_hr));
		}
	} else {
		ComPtr<IShellItem> item;
		std::string path;
		hr = dlg->GetResult(&item);
		if (SUCCEEDED(hr))
			hr = item_to_path(item.Get(), path);
		if (SUCCEEDED(hr))
			paths.push_back(std::move(path));
	}

	if (FAILED(hr)) {
		logger::error("get result failed: {}", fmt_err(hr));
		return std::unexpected(to_op_error(hr));
	}
	return paths;
}

window_t::paths_t dialog::open(HWND owner, bool multiple,
	const window_t::filters_t& filters)
{
	wfilters_t wfilters = widen(filters);
	auto dlg = new_dialog(CLSID_FileOpenDialog,
		multiple ? FOS_ALLOWMULTISELECT : 0, wfilters);
	if (!dlg)
		return std::unexpected(to_op_error(dlg.error()));
	return show(dlg->Get(), owner);
}

window_t::paths_t dialog::save(HWND owner, const std::string& filename,
	const window_t::filters_t& filters)
{
	wfilters_t wfilters = widen(filters);
	auto dlg = new_dialog(CLSID_FileSaveDialog, FOS_OVERWRITEPROMPT,
		wfilters);
	if (!dlg)
		return std::unexpected(to_op_error(dlg.error()));
	if (!filename.empty())
		(*dlg)->SetFileName(utf8_to_wstr(filename).c_str());
	return show(dlg->Get(), owner);
}
