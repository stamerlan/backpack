#ifndef MACOS_LOG_SINK_H
#define MACOS_LOG_SINK_H

#include <string>

#include "log_sink.h"

/* Log to a new file in ~/Library/Logs/backpack and to stderr. An output that
 * can't be opened is skipped.
 */
class macos_log_sink_t : public log_sink_t {
public:
	macos_log_sink_t(void) noexcept;
	~macos_log_sink_t(void) override;

	void write(const std::string& line) noexcept override;
	std::string path(void) const override;
	std::chrono::nanoseconds uptime(void) const noexcept override;
	std::chrono::microseconds time_of_day(void) const noexcept override;
	uint64_t thread_id(void) const noexcept override;

private:
	void open_file(void);

	int file = -1;
	std::string log_path;
};

#endif /* MACOS_LOG_SINK_H */
