#ifndef WINERR_H
#define WINERR_H

#include <format>
#include <memory>
#include <string>
#include <utility>

#include <windows.h>

#include "op_error.h"
#include "traced_error.h"
#include "utf8.h"

inline std::wstring get_err_str(DWORD code, DWORD lang = 0)
{
	LPWSTR raw = nullptr;
	DWORD len = FormatMessageW(
		FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM
			| FORMAT_MESSAGE_IGNORE_INSERTS,
		nullptr, code, lang, reinterpret_cast<LPWSTR>(&raw), 0, nullptr
	);
	std::unique_ptr<wchar_t, decltype(&LocalFree)> buffer(raw, LocalFree);
	while (len && (raw[len - 1] == L'\r' || raw[len - 1] == L'\n'))
		--len;
	return len ? std::wstring(raw, len) : std::wstring();
}

static inline std::string fmt_err(DWORD code)
{
	std::string msg = wstr_to_utf8(get_err_str(code));
	if (!msg.empty())
		msg += ' ';
	return msg + std::format("(0x{:08X})", code);
}

static inline std::string fmt_err(HRESULT hr)
{
	return fmt_err(static_cast<DWORD>(hr));
}

inline op_error_t to_op_error(HRESULT hr)
{
	op_error_t::code_t code = op_error_t::FAILED;
	if (hr == E_ABORT)
		code = op_error_t::ABORTED;
	else if (hr == HRESULT_FROM_WIN32(ERROR_CANCELLED))
		code = op_error_t::CANCELLED;
	return { code, fmt_err(hr) };
}

/* Win32 API error (comes from GetLastError()) */
class win32_error : public traced_error {
public:
	template <class... Args>
	explicit win32_error(
		DWORD code, std::format_string<Args...> fmt = "", Args &&...args
	)
		: traced_error(
			fmt_errmsg(code, fmt, std::forward<Args>(args)...)
		)
		, code_(code)
	{
	}

	template <class... Args>
	explicit win32_error(std::format_string<Args...> fmt, Args &&...args)
		: win32_error(GetLastError(), fmt, std::forward<Args>(args)...)
	{
	}

	DWORD code(void) const noexcept { return code_; }

private:
	template <class... Args>
	static std::string fmt_errmsg(
		DWORD code, std::format_string<Args...> fmt, Args &&...args)
	{
		std::string msg = std::format(fmt, std::forward<Args>(args)...);
		if (!msg.empty())
			msg += ": ";
		return msg + fmt_err(code);
	}

	DWORD code_;
};

/* COM (Component Object Model) error (converted from HRESULT) */
class com_error : public traced_error {
public:
	template <class... Args>
	explicit com_error(
		HRESULT hr, std::format_string<Args...> fmt = "", Args &&...args
	)
		: traced_error(
			fmt_errmsg(hr, fmt, std::forward<Args>(args)...)
		)
		, hr_(hr)
	{
	}

	HRESULT hr(void) const noexcept { return hr_; }

private:
	template <class... Args>
	static std::string fmt_errmsg(
		HRESULT hr, std::format_string<Args...> fmt, Args &&...args)
	{
		std::string msg = std::format(fmt, std::forward<Args>(args)...);
		if (!msg.empty())
			msg += ": ";
		return msg + fmt_err(hr);
	}

	HRESULT hr_;
};

#endif /* WINERR_H */
