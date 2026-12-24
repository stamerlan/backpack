#include <csignal>
#include <exception>
#include <functional>
#include <memory>
#include <string>
#include <string_view>
#include <thread>
#include <utility>

#import <Cocoa/Cocoa.h>

#include <Python.h>

#include "error_dialog.h"
#include "event_queue.h"
#include "logger.h"
#include "macos_log_sink.h"
#include "macos_webview.h"
#include "macos_window.h"
#include "menu.h"
#include "py/config.h"
#include "py/core.h"
#include "script_queue.h"
#include "traced_error.h"

struct options_t {
	int log_level = logger::INFO_LEVEL;
	std::string url = macos_webview_t::assets_url;
};

struct app_t {
	macos_window_t window;
	macos_webview_t webview;
	event_queue_t event_q;
	script_queue_t script_q;

	app_t(const options_t& opts, const std::string& assets);

	/* Hand the close attempt to Core as an event: python core runs its
	 * shutdown and closes the webview when it is done.
	 */
	void request_close(void);
};

/* Ask the innermost event loop to return */
static void stop_event_loop(void)
{
	if (NSApp.modalWindow)
		[NSApp stopModalWithCode:NSModalResponseAbort];
	else
		[NSApp stop:nil];

	/* a loop checks whether it is stopped after an event only */
	[NSApp postEvent:[NSEvent
		otherEventWithType:NSEventTypeApplicationDefined
		location:NSZeroPoint modifierFlags:0 timestamp:0 windowNumber:0
		context:nil subtype:0 data1:0 data2:0] atStart:YES];
}

@interface BPAppDelegate : NSObject <NSApplicationDelegate>
@property(nonatomic) app_t *app;

/* Run the event loop until exitEventLoop is called on the main thread. */
- (void)runEventLoop;
- (void)exitEventLoop;
@end

@implementation BPAppDelegate {
	NSTimer *_stop;
}

- (void)runEventLoop
{
	[NSApp run];
	[_stop invalidate];
}

- (void)exitEventLoop
{
	/* A stop is lost while the app is still launching and ends only the
	 * innermost loop if a dialog is open, so repeat it until run returns
	 */
	_stop = [NSTimer timerWithTimeInterval:0.05 repeats:YES
		block:^(NSTimer *) { stop_event_loop(); }];
	[NSRunLoop.mainRunLoop addTimer:_stop forMode:NSRunLoopCommonModes];
	stop_event_loop();
}

- (void)applicationDidFinishLaunching:(NSNotification *)notification
{
	/* an app started from a terminal is not activated by the system */
	(void)notification;
	[NSApp activateIgnoringOtherApps:YES];
}

- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)sender
{
	/* the app exits on its own once Core is done */
	(void)sender;
	if (self.app)
		self.app->request_close();
	return NSTerminateCancel;
}

- (BOOL)applicationSupportsSecureRestorableState:(NSApplication *)app
{
	(void)app;
	return YES;
}

@end

app_t::app_t(const options_t& opts, const std::string& assets)
	: script_q(window, webview)
{
	window.on_close = [this] { request_close(); };
	webview.on_closed = [this] {
		script_q.abort();
		event_q.abort();
	};
	webview.on_script_msg = [this](std::string msg) {
		script_q.process_cpl_msg(msg);
	};
	webview.on_msg = [this](std::string json) {
		event_q.push(std::move(json));
	};
	webview.on_process_failed = [this] {
		show_fatal("The web view stopped working");
		webview.close();
	};
	webview.create(window.ns_window(), assets,
		opts.log_level <= logger::DEBUG_LEVEL);
	webview.navigate(opts.url);
}

void app_t::request_close(void)
{
	event_q.push("{ \"name\": \"close\", \"args\": [] }");
}

/* Run the app: window, webview, Python and the core thread. Returns the
 * process exit code. Fatal errors are logged and shown to the user.
 */
static int run(int argc, char **argv, const options_t& opts)
try {
	NSBundle *bundle = NSBundle.mainBundle;
	std::string exe = bundle.executablePath.fileSystemRepresentation;
	std::string res = bundle.resourcePath.fileSystemRepresentation;

	logger::info("{} (pid {})", exe, getpid());
	for (int i = 1; i < argc; i++)
		logger::info("argv[{}]: {}", i, argv[i]);
	logger::info("macOS {}", NSProcessInfo.processInfo
		.operatingSystemVersionString.UTF8String);

	app_t app(opts, res + "/assets");
	BPAppDelegate *delegate = [BPAppDelegate new];
	delegate.app = &app;
	NSApp.delegate = delegate;
	app.window.show();
	logger::info("url:{}", opts.url);

	py::config_t config;
	config.set_parse_argv(0);
	config.set_program_name(exe.c_str());
	config.set_home(res.c_str());
	config.add_module_search_path((res + "/lib").c_str());
	config.set_argv(argc, argv);
	config.init();
	logger::debug("python ready");

	/* Imports and backpack.main run on the core thread, so the UI thread
	 * keeps processing events and the page loads in parallel. Release the
	 * GIL for it; the UI thread re-takes it inside bridge callbacks.
	 */
	PyThreadState *main_th_state = PyEval_SaveThread();

	std::exception_ptr core_exc;
	std::thread core_thread([&app, &core_exc, delegate] {
		try {
			py::run_core(app.window, app.webview, app.event_q,
				app.script_q);
		} catch (...) {
			core_exc = std::current_exception();
		}
		app.window.defer([delegate] { [delegate exitEventLoop]; });
	});

	[delegate runEventLoop];
	core_thread.join();
	logger::info("python exit");

	/* Python core is finished. Close the webview just in case python core
	 * hasn't done it yet. Abort queues to release resources held by
	 * callbacks.
	 */
	delegate.app = nullptr;
	app.webview.close();
	app.window.close();

	PyEval_RestoreThread(main_th_state);
	Py_Finalize();
	logger::debug("python fini");

	if (core_exc)
		std::rethrow_exception(core_exc);
	return 0;
} catch (const PyStatus& status) {
	std::string msg = "Python error";
	if (status.err_msg) {
		msg += "\n\n";
		msg += status.err_msg;
	}
	show_fatal(msg);
	return 1;
} catch (const traced_error& e) {
	show_fatal(e.what(), e.trace());
	return 1;
} catch (const std::exception& e) {
	show_fatal(e.what());
	return 1;
}

/* -d/--debug logs at DEBUG level and lets Safari inspect the page. --dev [URL]
 * loads the UI from a Vite dev server instead of assets.
 */
static options_t parse_args(int argc, char **argv)
{
	options_t opts;
	for (int i = 1; i < argc; i++) {
		std::string_view arg(argv[i]);
		if (arg == "-d" || arg == "--debug")
			opts.log_level = logger::DEBUG_LEVEL;
		if (arg != "--dev")
			continue;
		opts.url = "http://localhost:5173";
		if (i + 1 < argc && argv[i + 1][0] != '-')
			opts.url = argv[i + 1];
	}
	return opts;
}

int main(int argc, char **argv)
{
	/* An isolated Python leaves signals alone, but its sockets rely on
	 * SIGPIPE being ignored
	 */
	signal(SIGPIPE, SIG_IGN);

	options_t opts = parse_args(argc, argv);
	logger::open(opts.log_level, std::make_unique<macos_log_sink_t>());

	int rc;
	@autoreleasepool {
		[NSApplication sharedApplication];
		NSApp.activationPolicy = NSApplicationActivationPolicyRegular;
		install_menu();
		rc = run(argc, argv, opts);
	}

	logger::info("exit code {}", rc);
	logger::close();
	return rc;
}
