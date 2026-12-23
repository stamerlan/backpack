#ifndef LOG_SINK_H
#define LOG_SINK_H

#include <chrono>
#include <cstdint>
#include <string>

/* OS part of the logger: the outputs and the values that prefix a record. Each
 * platform implements it. logger_t serializes the calls.
 */
class log_sink_t {
public:
	log_sink_t(void) = default;
	virtual ~log_sink_t(void) = default;

	log_sink_t(const log_sink_t&) = delete;
	log_sink_t &operator=(const log_sink_t&) = delete;

	/* Write one "\n" terminated UTF-8 line to every output */
	virtual void write(const std::string& line) noexcept = 0;

	/* Log file path in UTF-8, empty when there is no log file */
	virtual std::string path(void) const = 0;

	/* Time since the process creation */
	virtual std::chrono::nanoseconds uptime(void) const noexcept = 0;

	/* Local time since midnight */
	virtual std::chrono::microseconds time_of_day(void) const noexcept = 0;

	/* OS ID of the calling thread */
	virtual uint64_t thread_id(void) const noexcept = 0;
};

#endif /* LOG_SINK_H */
