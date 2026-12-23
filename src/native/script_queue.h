#ifndef SCRIPT_QUEUE_H
#define SCRIPT_QUEUE_H

#include <cstdint>
#include <expected>
#include <functional>
#include <map>
#include <mutex>
#include <string>

#include "op_error.h"
#include "webview.h"
#include "window.h"

typedef struct _object PyObject;

class script_queue_t {
public:
	/* Result of a script: the settled value as UTF-8 JSON. If JS code
	 * throws or rejects, it's a pywebviewJavascriptError420 JSON object
	 * (same as pywebview).
	 *
	 * Error codes:
	 *   - ABORTED: queue was aborted or the webview is gone.
	 *   - Any other: the call never started or failed in flight.
	 */
	using result_t = std::expected<std::string, op_error_t>;
	using callback_t = std::function<void(const result_t&)>;

	/* Scripts run through view on the UI thread of window. Both must
	 * outlive the queue.
	 */
	script_queue_t(window_t& window, webview_t& view);
	~script_queue_t(void) = default;

	script_queue_t(const script_queue_t&) = delete;
	script_queue_t &operator=(const script_queue_t&) = delete;

	/* Enqueue a script for execution. Scripts start in submission order.
	 *
	 * Thread safe. cb fires exactly once on the UI thread (or on the
	 * calling thread when the UI thread is gone). Returns false without
	 * queuing or firing cb after abort().
	 */
	bool exec_script(const std::string& script, callback_t cb);

	/* Settle a script with the result message its wrapper posted.
	 *
	 * Returns false when msg is not a script result, true otherwise (also
	 * when the script is already settled or aborted and the result is
	 * dropped).
	 */
	bool process_cpl_msg(const std::string& msg);

	/* Settle script by ID. The script callback is executed in current
	 * thread.
	 *
	 * If the script ID is already settled or aborted - does nothing.
	 */
	void settle_script(uint64_t id, const result_t& result) noexcept;

	/* Abort pending scripts with ABORTED and reject further exec_script()
	 * calls. A script not started yet never runs (a script about to start
	 * might still start after abort returns). Already started may execute,
	 * their results are dropped (exactly one callback call per
	 * exec_script() guarantee).
	 *
	 * Thread safe. Callbacks fire on the calling thread. A late result of
	 * the aborted running script is dropped.
	 */
	void abort(void);

	/* New reference to a new Python object (native.ScriptQueue)
	 * borrowing this queue, or nullptr with a Python error set. Requires
	 * the GIL.
	 */
	PyObject *to_py(void);

private:
	window_t& window;
	webview_t& view;

	mutable std::mutex mut;
	std::map<uint64_t, callback_t> cb_map;
	uint64_t next_id = 0;
	bool aborted = false; /* if set exec_script() calls are rejected */
};

#endif /* SCRIPT_QUEUE_H */
