#ifndef WEBVIEW_H
#define WEBVIEW_H

#include <functional>
#include <string>

#include "op_error.h"

typedef struct _object PyObject;

class window_t;

/* The web view showing the frontend. Each platform implements it. Strings are
 * UTF-8. The methods must run on the UI thread.
 */
class webview_t {
public:
	webview_t(void) = default;
	virtual ~webview_t(void) = default;

	webview_t(const webview_t&) = delete;
	webview_t &operator=(const webview_t&) = delete;

	/* Tear down the webview. Calls after the first are ignored. */
	virtual void close(void) = 0;

	/* Run one script in the frontend. on_error fires once on the UI thread
	 * if the script can't run, maybe before the call returns. The code is
	 * op_error_t::ABORTED when the webview is gone.
	 */
	virtual void execute_script(const std::string& script,
		std::function<void(const op_error_t&)> on_error) = 0;

	/* JS function that posts its argument to the native host */
	virtual const char *post_func(void) const noexcept = 0;

	/* New reference to a new Python object (native.WebView) borrowing this
	 * webview, or nullptr with a Python error set. The object defers its
	 * calls to the UI thread of window. Requires the GIL.
	 */
	PyObject *to_py(window_t& window);
};

#endif /* WEBVIEW_H */
