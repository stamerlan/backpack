#ifndef TRACED_ERROR_H
#define TRACED_ERROR_H

#include <stdexcept>
#include <string>
#include <version>

#ifdef __cpp_lib_stacktrace
#include <stacktrace>
#endif

/* An error that remembers the stack it was thrown from */
class traced_error : public std::runtime_error {
public:
	explicit traced_error(const std::string& msg)
		: std::runtime_error(msg)
	{
	}

	/* Stack trace as text, empty when the standard library has no
	 * std::stacktrace.
	 */
	std::string trace(void) const
	{
#ifdef __cpp_lib_stacktrace
		return std::to_string(trace_);
#else
		return {};
#endif
	}

private:
#ifdef __cpp_lib_stacktrace
	std::stacktrace trace_ = std::stacktrace::current(1);
#endif
};

#endif /* TRACED_ERROR_H */
