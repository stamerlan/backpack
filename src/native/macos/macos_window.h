#ifndef MACOS_WINDOW_H
#define MACOS_WINDOW_H

#include <functional>
#include <memory>
#include <string>

#import <Cocoa/Cocoa.h>

#include "window.h"

@class BPWindowDelegate;

class macos_window_t : public window_t {
public:
	/* The user asked to close the window. It stays open. */
	std::function<void(void)> on_close;

	macos_window_t(void);
	~macos_window_t(void) override;

	NSWindow *ns_window(void) const noexcept { return window; }

	void defer(std::function<void(void)> fn) override;
	void set_title(const std::string& title) override;
	void hide(void) override;
	void set_theme(const std::string& mode) override;
	paths_t show_open_dialog(bool multiple,
		const filters_t& filters) override;
	paths_t show_save_dialog(const std::string& filename,
		const filters_t& filters) override;

	void show(void);

	/* Close the window and free the deferred calls that haven't run yet.
	 * Further defer() calls throw.
	 */
	void close(void);

private:
	struct calls_t;
	static void run_calls(calls_t& calls) noexcept;

	/* shared with the run loop, which may outlive the window */
	std::shared_ptr<calls_t> calls;
	NSWindow *window;
	BPWindowDelegate *delegate;
};

#endif /* MACOS_WINDOW_H */
