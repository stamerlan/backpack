#ifndef LOGGER_H
#define LOGGER_H

#include <chrono>
#include <format>
#include <memory>
#include <mutex>
#include <source_location>
#include <string>
#include <string_view>
#include <type_traits>
#include <utility>
#include "log_sink.h"

typedef struct _object PyObject;

class logger_t {
public:
	/* Python-compatible numeric levels */
	enum level_t : int {
		DEBUG_LEVEL = 10,
		INFO_LEVEL = 20,
		WARNING_LEVEL = 30,
		ERROR_LEVEL = 40,
		CRITICAL_LEVEL = 50,
	};

	template <typename... Args>
	struct format_t {
		std::format_string<Args...> fmt;
		std::source_location loc;

		template <typename S>
		consteval format_t(const S& s,
			std::source_location loc =
				std::source_location::current()
		) : fmt(s), loc(loc)
		{
		}
	};

	logger_t(const logger_t&) = delete;
	logger_t &operator=(const logger_t&) = delete;

	static logger_t& instance(void) noexcept;

	/* Start logging records of level and above to sink */
	static void open(int level, std::unique_ptr<log_sink_t> sink) noexcept;
	static void close(void) noexcept;
	static int level(void) noexcept;
	static bool enabled(int level) noexcept;

	/* Log file path in UTF-8, empty when there is no log file. Valid after
	 * close().
	 */
	static const std::string& path(void) noexcept;

	/* Format and write one record. Thread safe. name/func/msg are
	 * UTF-8.
	 */
	static void write(int msg_level, std::string_view logger_name,
		std::string_view caller_func, std::string_view msg) noexcept;

	/* Format and write one native record as
	 * "<file>:<line>: <func>: <msg>". Thread safe. msg is UTF-8.
	 */
	static void write(int msg_level, const std::source_location& loc,
		std::string_view msg) noexcept;

	template <typename... Args>
	static void log(int level, format_t<std::type_identity_t<Args>...> f,
		Args&&... args) noexcept
	try {
		if (!enabled(level))
			return;
		write(level, f.loc,
			std::format(f.fmt, std::forward<Args>(args)...));
	} catch (...) {
	}

	template <typename... Args>
	static void debug(format_t<std::type_identity_t<Args>...> f,
		Args&&... args) noexcept
	{
		log(DEBUG_LEVEL, f, std::forward<Args>(args)...);
	}

	template <typename... Args>
	static void info(format_t<std::type_identity_t<Args>...> f,
		Args&&... args) noexcept
	{
		log(INFO_LEVEL, f, std::forward<Args>(args)...);
	}

	template <typename... Args>
	static void warning(format_t<std::type_identity_t<Args>...> f,
		Args&&... args) noexcept
	{
		log(WARNING_LEVEL, f, std::forward<Args>(args)...);
	}

	template <typename... Args>
	static void error(format_t<std::type_identity_t<Args>...> f,
		Args&&... args) noexcept
	{
		log(ERROR_LEVEL, f, std::forward<Args>(args)...);
	}

	template <typename... Args>
	static void critical(format_t<std::type_identity_t<Args>...> f,
		Args&&... args) noexcept
	{
		log(CRITICAL_LEVEL, f, std::forward<Args>(args)...);
	}

	/* New reference to a new Python object (native.Logger)
	 * borrowing this logger, or nullptr with a Python error set. Requires
	 * the GIL.
	 */
	PyObject *to_py(void);

private:
	logger_t(void) = default;
	~logger_t(void) = default;

	void do_open(int level, std::unique_ptr<log_sink_t> out) noexcept;
	void do_close(void) noexcept;
	void write_line(int level, std::string_view source,
		std::string_view msg) noexcept;

	std::mutex mut;
	int logger_level = INFO_LEVEL;

	std::unique_ptr<log_sink_t> sink;	/* null when closed */
	std::string log_path;

	/* process creation on the monotonic clock, for the elapsed field */
	std::chrono::steady_clock::time_point start_tp;
};

using logger = logger_t;

#endif /* LOGGER_H */
