#ifndef MACOS_WEBVIEW_H
#define MACOS_WEBVIEW_H

#include <functional>
#include <string>

#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

#include "webview.h"

@class BPWebViewDelegate;

class macos_webview_t : public webview_t {
public:
	/* The start page: the frontend served from the assets directory */
	static constexpr const char *assets_url = "app://assets/index.html";

	/* An event the frontend posted, as UTF-8 JSON. */
	std::function<void(std::string json)> on_msg;

	/* A result a script posted with post_func(), in UTF-8. */
	std::function<void(std::string msg)> on_script_msg;

	/* The process showing the page is gone and the page with it. */
	std::function<void(void)> on_process_failed;

	/* The webview is closed (close() ran). */
	std::function<void(void)> on_closed;

	macos_webview_t(void) = default;
	~macos_webview_t(void) override;

	/* Fill window with a webview. Files under assets are served as
	 * app://assets/. debug lets Safari inspect the page.
	 */
	void create(NSWindow *window, const std::string& assets, bool debug);

	void navigate(const std::string& url);

	/* Tear down the webview: hide the window and fire on_closed. The window
	 * is left to its owner to close. Calls after the first are ignored.
	 */
	void close(void) override;

	void execute_script(const std::string& script,
		std::function<void(const op_error_t&)> on_error) override;
	const char *post_func(void) const noexcept override;

private:
	NSWindow *window = nil;
	WKWebView *view = nil;
	BPWebViewDelegate *delegate = nil;
	bool closed = false;
};

#endif /* MACOS_WEBVIEW_H */
