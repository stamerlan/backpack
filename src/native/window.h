#ifndef WINDOW_H
#define WINDOW_H

#include <expected>
#include <functional>
#include <string>
#include <utility>
#include <vector>

#include "op_error.h"

typedef struct _object PyObject;

/* The app window. Each platform implements it. Strings are UTF-8. Except for
 * defer() the methods must run on the UI thread.
 */
class window_t {
public:
	/* File dialog filters: name and ";" separated patterns */
	using filters_t = std::vector<std::pair<std::string, std::string>>;

	/* Selected paths, or the failure: op_error_t::CANCELLED when the user
	 * dismissed the dialog.
	 */
	using paths_t = std::expected<std::vector<std::string>, op_error_t>;

	window_t(void) = default;
	virtual ~window_t(void) = default;

	window_t(const window_t&) = delete;
	window_t &operator=(const window_t&) = delete;

	/* Run fn on the UI thread later. Throws when the window is gone, fn
	 * never runs then.
	 *
	 * Thread safe.
	 */
	virtual void defer(std::function<void(void)> fn) = 0;

	virtual void set_title(const std::string& title) = 0;
	virtual void hide(void) = 0;

	/* Apply the theme. mode is "light", "dark" or "system" */
	virtual void set_theme(const std::string& mode) = 0;

	/* Show a file dialog modally over the window */
	virtual paths_t show_open_dialog(bool multiple,
		const filters_t& filters) = 0;
	virtual paths_t show_save_dialog(const std::string& filename,
		const filters_t& filters) = 0;

	/* New reference to a new Python object (native.Window) borrowing this
	 * window, or nullptr with a Python error set. Requires the GIL.
	 */
	PyObject *to_py(void);
};

#endif /* WINDOW_H */
