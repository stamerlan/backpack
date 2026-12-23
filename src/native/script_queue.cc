#include "script_queue.h"
#include <cstdlib>
#include <utility>
#include "logger.h"
#include "traced_error.h"

/* a script result message is "script_cb:<id>:<json>" */
static const std::string msg_prefix = "script_cb:";

/* turn a JS throw into a pywebviewJavascriptError420 object, the same shape
 * as pywebview uses
 */
static std::string wrap_script(const std::string& script, uint64_t id,
	const std::string& post_func)
{
	return
		"(function () {\n"
		"  var to_error = function (e) {\n"
		"    var err = {\n"
		"      name: e && e.name,\n"
		"      pywebviewJavascriptError420: true\n"
		"    };\n"
		"    if (e)\n"
		"      Object.getOwnPropertyNames(e).forEach(function (k) {\n"
		"        err[k] = e[k];\n"
		"      });\n"
		"    return err;\n"
		"  };\n"
		"  var post = function (v) {\n"
		"    var json;\n"
		"    try {\n"
		"      json = JSON.stringify(v === undefined ? null : v);\n"
		"    } catch (e) {\n"
		"      try {\n"
		"        json = JSON.stringify(to_error(e));\n"
		"      } catch (e2) {\n"
		"        json = '{\"pywebviewJavascriptError420\":true}';\n"
		"      }\n"
		"    }\n"
		"    " + post_func + "(\"" + msg_prefix
			+ std::to_string(id) + ":\" + json);\n"
		"  };\n"
		"  try {\n"
		"    Promise.resolve(" + script + ")\n"
		"      .then(post, function (e) { post(to_error(e)); });\n"
		"  } catch (e) {\n"
		"    post(to_error(e));\n"
		"  }\n"
		"})()";
}

bool script_queue_t::process_cpl_msg(const std::string& msg)
{
	if (!msg.starts_with(msg_prefix))
		return false;
	const char *num = msg.c_str() + msg_prefix.size();
	char *end;
	uint64_t id = std::strtoull(num, &end, 10);
	if (end == num || *end != ':')
		return false;
	settle_script(id, std::string(end + 1));
	return true;
}

script_queue_t::script_queue_t(window_t& window, webview_t& view)
	: window(window), view(view)
{
}

bool script_queue_t::exec_script(const std::string& script, callback_t cb)
{
	uint64_t id;
	{
		std::lock_guard lock(mut);
		if (aborted)
			return false;
		id = next_id++;
		cb_map[id] = std::move(cb);
	}

	try {
		std::string js = wrap_script(script, id, view.post_func());
		window.defer([this, js = std::move(js), id] {
			{
				std::lock_guard lock(mut);
				if (!cb_map.contains(id))
					return;
			}

			try {
				view.execute_script(js,
					[this, id](const op_error_t& err) {
						settle_script(id,
							std::unexpected(err));
					}
				);
			} catch (const std::exception& e) {
				settle_script(id, std::unexpected(op_error_t{
					op_error_t::FAILED, e.what() }));
			}
		});
	} catch (...) {
		/* the window is gone */
		abort();
	}
	return true;
}

void script_queue_t::settle_script(uint64_t id,
	const result_t& result) noexcept
try {
	callback_t cb;

	{
		std::lock_guard lock(mut);

		auto cb_it = cb_map.find(id);
		if (cb_it == cb_map.end())
			return;

		cb = std::move(cb_it->second);
		cb_map.erase(cb_it);
	}

	if (!result && result.error().code != op_error_t::ABORTED)
		logger::error("script failed: {}", result.error().msg);

	cb(result);
} catch (const traced_error& e) {
	logger::error("script callback failed: {}\nstack trace:\n{}",
		e.what(), e.trace());
} catch (const std::exception& e) {
	logger::error("script callback failed: {}", e.what());
} catch (...) {
	logger::error("script callback failed: unknown exception");
}

void script_queue_t::abort(void)
{
	std::map<uint64_t, callback_t> abort_map;

	{
		std::lock_guard lock(mut);
		if (aborted)
			return;
		aborted = true;
		cb_map.swap(abort_map);
	}

	for (auto const& [id, cb] : abort_map) {
		try {
			cb(std::unexpected(op_error_t{
				op_error_t::ABORTED, "script aborted" }));
		} catch (const traced_error& e) {
			logger::error(
				"script callback failed: {}\nstack trace:\n{}",
				e.what(), e.trace());
		} catch (const std::exception& e) {
			logger::error("script callback failed: {}", e.what());
		} catch (...) {
			logger::error(
				"script callback failed: unknown exception");
		}
	}
}
