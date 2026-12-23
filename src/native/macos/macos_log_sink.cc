#include "macos_log_sink.h"

#include <algorithm>
#include <cerrno>
#include <cstdlib>
#include <ctime>
#include <filesystem>
#include <format>
#include <functional>
#include <string_view>
#include <system_error>
#include <utility>
#include <vector>

#include <fcntl.h>
#include <pthread.h>
#include <pwd.h>
#include <sys/stat.h>
#include <sys/sysctl.h>
#include <sys/time.h>
#include <unistd.h>

namespace fs = std::filesystem;

/* Retention, counting the current run */
static constexpr size_t logs_keep = 10;

static fs::path home_dir(void)
{
	if (const char *home = getenv("HOME"); home && *home)
		return home;
	if (const passwd *pw = getpwuid(getuid()); pw && pw->pw_dir)
		return pw->pw_dir;
	return {};
}

static void write_all(int fd, std::string_view data) noexcept
{
	while (!data.empty()) {
		ssize_t n = ::write(fd, data.data(), data.size());
		if (n < 0 && errno == EINTR)
			continue;
		if (n <= 0)
			return;
		data.remove_prefix(static_cast<size_t>(n));
	}
}

macos_log_sink_t::macos_log_sink_t(void) noexcept
try {
	open_file();
} catch (...) {
	/* keep running with stderr only */
}

macos_log_sink_t::~macos_log_sink_t(void)
{
	if (file >= 0)
		close(file);
}

void macos_log_sink_t::open_file(void)
{
	fs::path log_dir = home_dir();
	if (log_dir.empty())
		return;
	log_dir /= "Library/Logs/backpack";
	std::error_code ec;
	fs::create_directories(log_dir, ec);

	time_t now = time(nullptr);
	tm t = {};
	localtime_r(&now, &t);
	std::string path = log_dir / std::format(
		"backpack-{:04}{:02}{:02}-{:02}{:02}{:02}-{}.log",
		t.tm_year + 1900, t.tm_mon + 1, t.tm_mday, t.tm_hour, t.tm_min,
		t.tm_sec, getpid());
	file = open(path.c_str(),
		O_WRONLY | O_APPEND | O_CREAT | O_EXCL | O_CLOEXEC, 0644);
	if (file >= 0)
		log_path = std::move(path);

	/* Delete the oldest backpack-*.log files beyond logs_keep by creation
	 * time. Names use local time, which goes back on a DST change, so name
	 * order is not age order. Failures are ignored.
	 */
	std::vector<std::pair<time_t, std::string>> logs;
	for (const auto& entry : fs::directory_iterator(log_dir, ec)) {
		std::string name = entry.path().filename();
		struct stat st;
		if (name.starts_with("backpack-") && name.ends_with(".log")
			&& lstat(entry.path().c_str(), &st) == 0
			&& S_ISREG(st.st_mode))
			logs.emplace_back(st.st_birthtimespec.tv_sec,
				entry.path());
	}

	std::sort(logs.begin(), logs.end(), std::greater<>());
	for (size_t i = logs_keep; i < logs.size(); i++) {
		if (logs[i].second != log_path)
			unlink(logs[i].second.c_str());
	}
}

void macos_log_sink_t::write(const std::string& line) noexcept
{
	if (file >= 0)
		write_all(file, line);
	write_all(STDERR_FILENO, line);
}

std::string macos_log_sink_t::path(void) const
{
	return log_path;
}

std::chrono::nanoseconds macos_log_sink_t::uptime(void) const noexcept
{
	kinfo_proc info = {};
	size_t size = sizeof(info);
	int mib[] = { CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid() };
	timeval now;
	if (sysctl(mib, 4, &info, &size, nullptr, 0) != 0 || size == 0)
		return {};
	gettimeofday(&now, nullptr);

	timeval elapsed;
	timersub(&now, &info.kp_proc.p_starttime, &elapsed);
	if (elapsed.tv_sec < 0)
		return {};
	return std::chrono::seconds(elapsed.tv_sec)
		+ std::chrono::microseconds(elapsed.tv_usec);
}

std::chrono::microseconds macos_log_sink_t::time_of_day(void) const noexcept
{
	timeval now;
	tm t = {};
	gettimeofday(&now, nullptr);
	localtime_r(&now.tv_sec, &t);
	return std::chrono::hours(t.tm_hour) + std::chrono::minutes(t.tm_min)
		+ std::chrono::seconds(t.tm_sec)
		+ std::chrono::microseconds(now.tv_usec);
}

uint64_t macos_log_sink_t::thread_id(void) const noexcept
{
	uint64_t id = 0;
	pthread_threadid_np(nullptr, &id);
	return id;
}
