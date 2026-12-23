#ifndef PY_CORE_H
#define PY_CORE_H

#include "event_queue.h"
#include "script_queue.h"
#include "webview.h"
#include "window.h"

namespace py {

/* Run the Python core: route Python logging to the native logger, build the app
 * host cls from module over the native objects and call backpack.main() with
 * it. Returns when the core exits.
 *
 * Attaches the calling thread to the initialized interpreter. Throws
 * std::runtime_error when the attach or building the host fails. An error in
 * the core itself is only printed.
 */
void run_core(const char *module, const char *cls, window_t& window,
	webview_t& webview, event_queue_t& event_q, script_queue_t& script_q);

} /* namespace py */

#endif /* PY_CORE_H */
