#include "macos_window.h"

#include <deque>
#include <mutex>
#include <stdexcept>
#include <utility>

#include "dialog.h"
#include "logger.h"
#include "traced_error.h"

@interface BPWindowDelegate : NSObject <NSWindowDelegate>
@property(nonatomic) macos_window_t *owner;
@end

@implementation BPWindowDelegate

- (BOOL)windowShouldClose:(NSWindow *)sender
{
	(void)sender;
	if (self.owner && self.owner->on_close)
		self.owner->on_close();
	return NO;
}

@end

struct macos_window_t::calls_t {
	std::mutex mut;
	std::deque<std::function<void(void)>> q;
	bool closed = false;
};

/* Fluent colorNeutralBackground1 of light and dark theme, seen until the page
 * paints
 */
static NSColor *background_color(void)
{
	return [NSColor colorWithName:nil
		dynamicProvider:^NSColor *(NSAppearance *appearance) {
			NSAppearanceName name = [appearance
				bestMatchFromAppearancesWithNames:@[
					NSAppearanceNameAqua,
					NSAppearanceNameDarkAqua
				]];
			if ([name isEqualToString:NSAppearanceNameDarkAqua])
				return [NSColor colorWithSRGBRed:0x29 / 255.0
					green:0x29 / 255.0 blue:0x29 / 255.0
					alpha:1];
			return NSColor.whiteColor;
		}];
}

macos_window_t::macos_window_t(void)
	: calls(std::make_shared<calls_t>())
{
	window = [[NSWindow alloc]
		initWithContentRect:NSMakeRect(0, 0, 1200, 800)
		styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable
			| NSWindowStyleMaskMiniaturizable
			| NSWindowStyleMaskResizable
		backing:NSBackingStoreBuffered defer:NO];
	window.releasedWhenClosed = NO;
	window.contentMinSize = NSMakeSize(360, 480);
	window.tabbingMode = NSWindowTabbingModeDisallowed;
	window.backgroundColor = background_color();
	window.title = @"Backpack";

	delegate = [BPWindowDelegate new];
	delegate.owner = this;
	window.delegate = delegate;
	[window center];
}

macos_window_t::~macos_window_t(void)
{
	close();
}

void macos_window_t::close(void)
{
	std::deque<std::function<void(void)>> dropped;
	{
		std::lock_guard lock(calls->mut);
		calls->closed = true;
		calls->q.swap(dropped);
	}
	delegate.owner = nullptr;
	[window close];
}

void macos_window_t::run_calls(calls_t& calls) noexcept
{
	/* Calls added from now on have a wakeup of their own */
	size_t n;
	{
		std::lock_guard lock(calls.mut);
		n = calls.q.size();
	}

	for (; n != 0; n--) @autoreleasepool {
		std::function<void(void)> fn;
		{
			/* a nested event loop may have run the rest */
			std::lock_guard lock(calls.mut);
			if (calls.q.empty())
				return;
			fn = std::move(calls.q.front());
			calls.q.pop_front();
		}

		try {
			fn();
		} catch (const traced_error& e) {
			logger::error("deferred call failed: {}\n"
				"stack trace:\n{}", e.what(), e.trace());
		} catch (const std::exception& e) {
			logger::error("deferred call failed: {}", e.what());
		} catch (...) {
			logger::error(
				"deferred call failed: unknown exception");
		}
	}
}

void macos_window_t::defer(std::function<void(void)> fn)
{
	std::shared_ptr<calls_t> ref = calls;
	{
		std::lock_guard lock(ref->mut);
		if (ref->closed)
			throw std::runtime_error("the window is closed");
		ref->q.push_back(std::move(fn));
	}

	/* The main dispatch queue doesn't run while one of its blocks is in a
	 * nested event loop, which is what a modal dialog does. The run loop
	 * has no such limit.
	 */
	CFRunLoopRef loop = CFRunLoopGetMain();
	CFRunLoopPerformBlock(loop, kCFRunLoopCommonModes, ^{
		run_calls(*ref);
	});
	CFRunLoopWakeUp(loop);
}

void macos_window_t::set_title(const std::string& title)
{
	/* nil when title is not valid UTF-8 */
	NSString *s = [NSString stringWithUTF8String:title.c_str()];
	if (s)
		window.title = s;
}

void macos_window_t::show(void)
{
	[window makeKeyAndOrderFront:nil];
}

void macos_window_t::hide(void)
{
	[window orderOut:nil];
}

void macos_window_t::set_theme(const std::string& mode)
{
	/* without an appearance of its own the window follows the system */
	NSAppearance *appearance = nil;
	if (mode == "dark")
		appearance = [NSAppearance
			appearanceNamed:NSAppearanceNameDarkAqua];
	else if (mode == "light")
		appearance = [NSAppearance
			appearanceNamed:NSAppearanceNameAqua];
	window.appearance = appearance;
}

window_t::paths_t macos_window_t::show_open_dialog(bool multiple,
	const filters_t& filters)
{
	return dialog::open(window, multiple, filters);
}

window_t::paths_t macos_window_t::show_save_dialog(const std::string& filename,
	const filters_t& filters)
{
	return dialog::save(window, filename, filters);
}
