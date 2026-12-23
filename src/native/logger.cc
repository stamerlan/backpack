#include "logger.h"

#include <chrono>
#include <format>
#include <mutex>
#include <string>
#include <string_view>
#include <utility>

/* Function name without its signature. MSVC gives the bare name and "operator ()"
 * for a lambda body. Clang gives the whole signature, or "-[class method:]" for
 * an Objective-C method.
 */
static std::string short_name(std::string_view func)
{
	if (func.starts_with("-[") || func.starts_with("+["))
		return std::string(func);
	if (func.contains("operator()") || func.contains("operator ()"))
		return "operator()";
	func = func.substr(0, func.find('('));
	func.remove_prefix(func.find_last_of(" *&") + 1);
	return std::string(func) + "()";
}

logger_t &logger_t::instance(void) noexcept
{
	static logger_t instance;
	return instance;
}

void logger_t::do_open(int level, std::unique_ptr<log_sink_t> out) noexcept
try {
	{
		std::lock_guard lock(mut);
		logger_level = level;
		sink = std::move(out);
		/* Only the time from process creation to now is taken from the
		 * wall clock, the elapsed field then follows the monotonic
		 * clock
		 */
		start_tp = std::chrono::steady_clock::now() - sink->uptime();
		log_path = sink->path();
	}
	logger::info("log level {}, log file: {}", level,
		log_path.empty() ? "none" : log_path);
} catch (...) {
	/* keep running with whatever got opened */
}

void logger_t::do_close(void) noexcept
{
	std::lock_guard lock(mut);
	sink.reset();
}

void logger_t::write_line(int msg_level, std::string_view source,
	std::string_view msg) noexcept
try {
	if (!enabled(msg_level))
		return;

	std::lock_guard lock(mut);
	if (!sink)
		return;

	auto elapsed_ms =
		std::chrono::duration_cast<std::chrono::milliseconds>(
			std::chrono::steady_clock::now() - start_tp
		).count();
	std::chrono::hh_mm_ss t(sink->time_of_day());

	char letter = msg_level >= CRITICAL_LEVEL ? 'C' :
		msg_level >= ERROR_LEVEL ? 'E' :
		msg_level >= WARNING_LEVEL ? 'W' :
		msg_level >= INFO_LEVEL ? 'I' : 'D';

	sink->write(std::format(
		"{:02}:{:02}:{:02}.{:06} +{}.{:03} {} {} {}: {}\n",
		t.hours().count(), t.minutes().count(), t.seconds().count(),
		t.subseconds().count(), elapsed_ms / 1000, elapsed_ms % 1000,
		sink->thread_id(), letter, source, msg));
} catch (...) {
	/* a log call never throws */
}

void logger_t::open(int level, std::unique_ptr<log_sink_t> sink) noexcept
{
	instance().do_open(level, std::move(sink));
}

void logger_t::close(void) noexcept
{
	instance().do_close();
}

int logger_t::level(void) noexcept
{
	return instance().logger_level;
}

bool logger_t::enabled(int level) noexcept
{
	return level >= instance().logger_level;
}

const std::string& logger_t::path(void) noexcept
{
	return instance().log_path;
}

void logger_t::write(int msg_level, std::string_view logger_name,
	std::string_view caller_func, std::string_view msg) noexcept
try {
	if (!enabled(msg_level))
		return;
	std::string source(logger_name);
	if (!caller_func.empty()) {
		if (!logger_name.empty())
			source += ".";
		source += caller_func;
		source += "()";
	}
	instance().write_line(msg_level, source, msg);
} catch (...) {
	/* a log call never throws */
}

void logger_t::write(int msg_level, const std::source_location& loc,
	std::string_view msg) noexcept
try {
	if (!enabled(msg_level))
		return;

	/* file_name() is the path given to the compiler, keep the base name */
	std::string_view file = loc.file_name();
	file.remove_prefix(file.find_last_of("\\/") + 1);

	instance().write_line(msg_level, std::format("{}:{}: {}", file,
		loc.line(), short_name(loc.function_name())), msg);
} catch (...) {
	/* a log call never throws */
}
