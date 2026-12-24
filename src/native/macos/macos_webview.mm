#include "macos_webview.h"

#include <utility>

#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

#include "logger.h"

static NSString *const assets_scheme = @"app";

/* Names of the message handlers */
static NSString *const msg_event = @"event";
static NSString *const msg_script = @"script";

/* Provide the same API as pywebview. Events are posted as JSON strings: WebKit
 * would turn an object into Foundation types.
 */
static NSString *const api =
	@"window.pywebview = window.pywebview || {};\n"
	"window.pywebview.api = window.pywebview.api || {};\n"
	"window.pywebview.api.dispatch = function (name) {\n"
	"    var args = Array.prototype.slice.call(arguments, 1);\n"
	"    window.webkit.messageHandlers.event.postMessage(\n"
	"        JSON.stringify({ name: name, args: args }));\n"
	"};\n";

static const char *describe(NSError *err)
{
	return err.localizedDescription.UTF8String ?: "unknown error";
}

/* Serves app://assets/ from a directory. A page loaded from file:// has no
 * origin, so it could not load its own modules.
 */
@interface BPAssets : NSObject <WKURLSchemeHandler>
@end

@implementation BPAssets {
	NSString *_root;
}

- (instancetype)initWithRoot:(NSString *)root
{
	self = [super init];
	_root = root.stringByStandardizingPath;
	return self;
}

- (void)webView:(WKWebView *)view
	startURLSchemeTask:(id<WKURLSchemeTask>)task
{
	(void)view;

	NSURL *url = task.request.URL;
	NSString *path = [_root stringByAppendingPathComponent:url.path]
		.stringByStandardizingPath;
	NSData *data = nil;
	if ([path hasPrefix:[_root stringByAppendingString:@"/"]])
		data = [NSData dataWithContentsOfFile:path
			options:NSDataReadingMappedIfSafe error:nil];
	if (!data)
		logger::error("no such asset: {}",
			url.absoluteString.UTF8String);

	NSString *mime = [UTType typeWithFilenameExtension:path.pathExtension]
		.preferredMIMEType ?: @"application/octet-stream";
	[task didReceiveResponse:[[NSHTTPURLResponse alloc] initWithURL:url
		statusCode:data ? 200 : 404 HTTPVersion:@"HTTP/1.1"
		headerFields:@{
			@"Content-Type": mime,
			@"Content-Length": @(data.length).stringValue,
		}]];
	if (data)
		[task didReceiveData:data];
	[task didFinish];
}

- (void)webView:(WKWebView *)view
	stopURLSchemeTask:(id<WKURLSchemeTask>)task
{
	/* a task is finished before its start call returns */
	(void)view;
	(void)task;
}

@end

@interface BPWebView : WKWebView
@end

@implementation BPWebView

/* The page is the whole app and holds its state, so it can't be reloaded or
 * replaced
 */
- (void)willOpenMenu:(NSMenu *)menu withEvent:(NSEvent *)event
{
	[super willOpenMenu:menu withEvent:event];
	NSSet<NSString *> *drop = [NSSet setWithObjects:
		@"WKMenuItemIdentifierReload",
		@"WKMenuItemIdentifierGoBack",
		@"WKMenuItemIdentifierGoForward",
		nil];
	for (NSMenuItem *item in menu.itemArray) {
		if (item.identifier && [drop containsObject:item.identifier])
			[menu removeItem:item];
	}
}

@end

@interface BPWebViewDelegate : NSObject
	<WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler>
@property(nonatomic) macos_webview_t *owner;
@end

@implementation BPWebViewDelegate

- (void)userContentController:(WKUserContentController *)controller
	didReceiveScriptMessage:(WKScriptMessage *)message
{
	(void)controller;
	if (!self.owner || ![message.body isKindOfClass:NSString.class])
		return;

	const char *raw = [message.body UTF8String];
	if (!raw)
		return;
	try {
		auto& handler = [message.name isEqualToString:msg_script]
			? self.owner->on_script_msg : self.owner->on_msg;
		if (handler)
			handler(raw);
	} catch (const std::exception& e) {
		logger::warning("web message dropped: {}", e.what());
	} catch (...) {
		logger::warning("web message dropped: unknown exception");
	}
}

/* Links go to the browser, the webview only shows the app */
static void open_external(NSURL *url)
{
	NSSet<NSString *> *schemes = [NSSet setWithObjects:
		@"http", @"https", @"mailto", nil];
	if (url.scheme && [schemes containsObject:url.scheme.lowercaseString])
		[NSWorkspace.sharedWorkspace openURL:url];
	else
		logger::warning("link ignored: {}",
			url.absoluteString.UTF8String ?: "");
}

- (void)webView:(WKWebView *)view
	decidePolicyForNavigationAction:(WKNavigationAction *)action
	decisionHandler:(void (^)(WKNavigationActionPolicy))decide
{
	NSURL *url = action.request.URL;
	bool own = [url.scheme isEqual:view.URL.scheme]
		&& [url.host isEqual:view.URL.host];
	/* without a target frame it is a new window, handled below */
	if (own || !action.targetFrame
		|| action.navigationType != WKNavigationTypeLinkActivated) {
		decide(WKNavigationActionPolicyAllow);
		return;
	}
	open_external(url);
	decide(WKNavigationActionPolicyCancel);
}

- (WKWebView *)webView:(WKWebView *)view
	createWebViewWithConfiguration:(WKWebViewConfiguration *)config
	forNavigationAction:(WKNavigationAction *)action
	windowFeatures:(WKWindowFeatures *)features
{
	(void)view;
	(void)config;
	(void)features;
	open_external(action.request.URL);
	return nil;
}

- (void)webView:(WKWebView *)view
	didFinishNavigation:(WKNavigation *)navigation
{
	(void)view;
	(void)navigation;
	logger::info("page loaded");
}

- (void)webView:(WKWebView *)view
	didFailNavigation:(WKNavigation *)navigation
	withError:(NSError *)error
{
	(void)view;
	(void)navigation;
	logger::error("page load failed: {}", describe(error));
}

- (void)webView:(WKWebView *)view
	didFailProvisionalNavigation:(WKNavigation *)navigation
	withError:(NSError *)error
{
	(void)view;
	(void)navigation;
	logger::error("page load failed: {}", describe(error));
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view
{
	(void)view;
	logger::error("web content process terminated");
	if (self.owner && self.owner->on_process_failed)
		self.owner->on_process_failed();
}

@end

macos_webview_t::~macos_webview_t(void)
{
	/* WebKit may still hold the delegate */
	delegate.owner = nullptr;
}

void macos_webview_t::create(NSWindow *parent, const std::string& assets,
	bool debug)
{
	window = parent;
	delegate = [BPWebViewDelegate new];
	delegate.owner = this;

	WKWebViewConfiguration *config = [WKWebViewConfiguration new];
	[config setURLSchemeHandler:
		[[BPAssets alloc] initWithRoot:@(assets.c_str())]
		forURLScheme:assets_scheme];

	/* A page with a custom scheme sends no Referer. Name the app in the
	 * user agent instead, map tile servers want to know who asks.
	 */
	NSString *version = [NSBundle.mainBundle
		objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
	config.applicationNameForUserAgent =
		[NSString stringWithFormat:@"backpack/%@", version ?: @"0"];

	/* By default WebKit suspends a page that is not visible, and its messages
	 * to Core wait until the window shows up again
	 */
	config.preferences.inactiveSchedulingPolicy =
		WKInactiveSchedulingPolicyNone;

	WKUserContentController *content = config.userContentController;
	[content addScriptMessageHandler:delegate name:msg_event];
	[content addScriptMessageHandler:delegate name:msg_script];
	[content addUserScript:[[WKUserScript alloc] initWithSource:api
		injectionTime:WKUserScriptInjectionTimeAtDocumentStart
		forMainFrameOnly:YES]];

	view = [[BPWebView alloc] initWithFrame:window.contentView.bounds
		configuration:config];
	view.navigationDelegate = delegate;
	view.UIDelegate = delegate;
	view.inspectable = debug;

	/* Transparent, so the window's theme color shows until the page paints.
	 * There is no public API for it on macOS.
	 */
	if ([view respondsToSelector:
			NSSelectorFromString(@"_setDrawsBackground:")])
		[view setValue:@NO forKey:@"drawsBackground"];

	window.contentView = view;
	[window makeFirstResponder:view];
}

void macos_webview_t::navigate(const std::string& url)
{
	NSURL *ns_url = [NSURL URLWithString:@(url.c_str())];
	if (ns_url)
		[view loadRequest:[NSURLRequest requestWithURL:ns_url]];
	else
		logger::error("bad url: {}", url);
}

void macos_webview_t::close(void)
{
	if (closed)
		return;
	closed = true;

	[window orderOut:nil];
	delegate.owner = nullptr;
	[view stopLoading];
	[view.configuration.userContentController
		removeAllScriptMessageHandlers];
	[view removeFromSuperview];
	view = nil;

	if (on_closed)
		on_closed();
}

void macos_webview_t::execute_script(const std::string& script,
	std::function<void(const op_error_t&)> on_error)
{
	if (!view) {
		on_error({ op_error_t::ABORTED, "the webview is closed" });
		return;
	}

	NSString *js = [NSString stringWithUTF8String:script.c_str()];
	if (!js) {
		on_error({ op_error_t::FAILED, "the script is not UTF-8" });
		return;
	}
	BPWebViewDelegate *ref = delegate;
	[view evaluateJavaScript:js completionHandler:^(id, NSError *err) {
		/* after close() nobody waits for the script */
		if (!err || !ref.owner)
			return;
		NSString *exc = err.userInfo[@"WKJavaScriptExceptionMessage"];
		on_error({ op_error_t::FAILED,
			exc ? exc.UTF8String : describe(err) });
	}];
}

const char *macos_webview_t::post_func(void) const noexcept
{
	return "window.webkit.messageHandlers.script.postMessage";
}
