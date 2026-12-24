#ifndef WIN32_LOG_SINK_H
#define WIN32_LOG_SINK_H

#include <string>
#include <windows.h>
#include "log_sink.h"

/* Log to a new file in %LOCALAPPDATA%\backpack\logs and to the terminal the app
 * was started from. An output that can't be opened is skipped.
 */
class win32_log_sink_t : public log_sink_t {
public:
	win32_log_sink_t(void) noexcept;
	~win32_log_sink_t(void) override;

	void write(const std::string& line) noexcept override;
	std::string path(void) const override;
	std::chrono::nanoseconds uptime(void) const noexcept override;
	std::chrono::microseconds time_of_day(void) const noexcept override;
	uint64_t thread_id(void) const noexcept override;

private:
	void open_term(void) noexcept;
	void open_file(void);

	/* log file */
	HANDLE file = INVALID_HANDLE_VALUE;
	std::wstring log_path;

	/* Terminal handle.
	 * The handle might be a redirected or inherited stderr (not ours to
	 * close), or CONOUT$ of the parent console
	 */
	HANDLE term = INVALID_HANDLE_VALUE;
	bool term_attached = false;	/* CONOUT$ of the parent console */
	bool term_utf16 = false;	/* a real console, not a file or pipe */
};

#endif /* WIN32_LOG_SINK_H */
