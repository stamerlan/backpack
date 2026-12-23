#ifndef WEBVIEW_H
#define WEBVIEW_H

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

	/* New reference to a new Python object (native.WebView) borrowing this
	 * webview, or nullptr with a Python error set. The object defers its
	 * calls to the UI thread of window. Requires the GIL.
	 */
	PyObject *to_py(window_t& window);
};

#endif /* WEBVIEW_H */
