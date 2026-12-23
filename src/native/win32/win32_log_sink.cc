#include "win32_log_sink.h"

#include <algorithm>
#include <format>
#include <functional>
#include <string_view>
#include <utility>
#include <vector>

#include <knownfolders.h>
#include <shlobj.h>

#include "utf8.h"

/* Retention (D1), counting the current run */
static constexpr size_t logs_keep = 10;

/* FILETIME counts 100 ns ticks */
static constexpr ULONGLONG ticks_per_day = 24ull * 60 * 60 * 10000000;

static ULONGLONG to_u64(FILETIME ft)
{
	return (static_cast<ULONGLONG>(ft.dwHighDateTime) << 32)
		| ft.dwLowDateTime;
}

win32_log_sink_t::win32_log_sink_t(void) noexcept
{
	open_term();
	try {
		open_file();
	} catch (...) {
		/* keep running with whatever got opened */
	}
}

win32_log_sink_t::~win32_log_sink_t(void)
{
	if (file != INVALID_HANDLE_VALUE)
		CloseHandle(file);
	if (term_attached) {
		CloseHandle(term);
		FreeConsole();
	}
}

void win32_log_sink_t::open_term(void) noexcept
{
	HANDLE h = GetStdHandle(STD_ERROR_HANDLE);
	DWORD h_type = FILE_TYPE_UNKNOWN;
	if (h != NULL && h != INVALID_HANDLE_VALUE)
		h_type = GetFileType(h);

	if (h_type == FILE_TYPE_DISK || h_type == FILE_TYPE_CHAR
		|| h_type == FILE_TYPE_PIPE) {
		term = h;
	} else if (AttachConsole(ATTACH_PARENT_PROCESS)) {
		term = CreateFileW(L"CONOUT$", GENERIC_READ | GENERIC_WRITE,
			FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, 0, nullptr);
		if (term != INVALID_HANDLE_VALUE)
			term_attached = true;
		else
			FreeConsole();
	}

	DWORD mode;
	if (term != INVALID_HANDLE_VALUE)
		term_utf16 = GetConsoleMode(term, &mode);
}

void win32_log_sink_t::open_file(void)
{
	/* This run's log file in %LOCALAPPDATA%\Backpack\Logs */
	PWSTR base = nullptr;
	std::wstring log_dir;
	HRESULT hr = SHGetKnownFolderPath(
		FOLDERID_LocalAppData, 0, nullptr, &base);
	if (SUCCEEDED(hr))
		log_dir = std::wstring(base) + L"\\Backpack";
	CoTaskMemFree(base);
	if (log_dir.empty())
		return;

	CreateDirectoryW(log_dir.c_str(), nullptr);
	log_dir += L"\\Logs";
	CreateDirectoryW(log_dir.c_str(), nullptr);

	SYSTEMTIME t;
	GetLocalTime(&t);
	std::wstring path = std::format(
		L"{}\\backpack-{:04}{:02}{:02}-{:02}{:02}{:02}-{}.log",
		log_dir, t.wYear, t.wMonth, t.wDay, t.wHour,
		t.wMinute, t.wSecond, GetCurrentProcessId());
	file = CreateFileW(path.c_str(), FILE_APPEND_DATA,
		FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, CREATE_NEW,
		FILE_ATTRIBUTE_NORMAL, nullptr);
	if (file != INVALID_HANDLE_VALUE)
		log_path = std::move(path);

	/* Delete the oldest backpack-*.log files beyond logs_keep by creation
	 * time. Names use local time, which goes back on a DST change, so name
	 * order is not age order. Failures are ignored.
	 */
	std::vector<std::pair<ULONGLONG, std::wstring>> logs;
	WIN32_FIND_DATAW fd;
	HANDLE find = FindFirstFileW(
		(log_dir + L"\\backpack-*.log").c_str(), &fd);
	if (find != INVALID_HANDLE_VALUE) {
		do {
			/* short 8.3 names let "*.log" match longer
			 * extensions
			 */
			std::wstring_view name(fd.cFileName);
			bool is_dir = fd.dwFileAttributes
				& FILE_ATTRIBUTE_DIRECTORY;
			if (!is_dir && name.ends_with(L".log")) {
				logs.emplace_back(
					to_u64(fd.ftCreationTime), name);
			}
		} while (FindNextFileW(find, &fd));
		FindClose(find);
	}

	std::sort(logs.begin(), logs.end(), std::greater<>());
	for (size_t i = logs_keep; i < logs.size(); i++) {
		std::wstring p = log_dir + L"\\" + logs[i].second;
		if (p != log_path)
			DeleteFileW(p.c_str());
	}
}

void win32_log_sink_t::write(const std::string& line) noexcept
try {
	DWORD n;
	DWORD size = static_cast<DWORD>(line.size());
	if (file != INVALID_HANDLE_VALUE)
		WriteFile(file, line.data(), size, &n, nullptr);
	if (term == INVALID_HANDLE_VALUE)
		return;

	/* A real console is written as UTF-16, anything else (a file, a pipe,
	 * NUL) gets the UTF-8 bytes
	 */
	if (term_utf16) {
		std::wstring ws = utf8_to_wstr(line);
		WriteConsoleW(term, ws.data(), static_cast<DWORD>(ws.size()),
			&n, nullptr);
	} else {
		WriteFile(term, line.data(), size, &n, nullptr);
	}
} catch (...) {
	/* a log call never throws */
}

std::string win32_log_sink_t::path(void) const
{
	return wstr_to_utf8(log_path);
}

std::chrono::nanoseconds win32_log_sink_t::uptime(void) const noexcept
{
	FILETIME creation, exited, kern, user, now;
	GetSystemTimePreciseAsFileTime(&now);
	if (!GetProcessTimes(
		GetCurrentProcess(), &creation, &exited, &kern, &user
	) || to_u64(creation) >= to_u64(now))
		return {};
	return std::chrono::nanoseconds(
		(to_u64(now) - to_u64(creation)) * 100);
}

std::chrono::microseconds win32_log_sink_t::time_of_day(void) const noexcept
{
	FILETIME now, local;
	GetSystemTimePreciseAsFileTime(&now);
	FileTimeToLocalFileTime(&now, &local);
	return std::chrono::microseconds(to_u64(local) % ticks_per_day / 10);
}

uint64_t win32_log_sink_t::thread_id(void) const noexcept
{
	return GetCurrentThreadId();
}
