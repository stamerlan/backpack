#include "error_dialog.h"

#import <Cocoa/Cocoa.h>

#include "logger.h"

/* The details keep the last lines of text, so the dialog fits on screen */
static constexpr NSUInteger max_lines = 25;
static constexpr NSUInteger max_chars = 2000;

static NSString *shorten(NSString *text)
{
	NSArray<NSString *> *lines = [text componentsSeparatedByString:@"\n"];
	NSUInteger first = lines.count > max_lines
		? lines.count - max_lines : 0;
	NSUInteger size = 0;
	for (NSUInteger i = lines.count; i > first; i--) {
		size += lines[i - 1].length + 1;
		if (size > max_chars)
			first = i;
	}
	if (first == 0)
		return text;
	lines = [lines subarrayWithRange:
		NSMakeRange(first, lines.count - first)];
	return [@"... (truncated, see log)\n" stringByAppendingString:
		[lines componentsJoinedByString:@"\n"]];
}

void show_fatal(const std::string& text, std::string_view trace)
{
	if (!trace.empty())
		logger::critical("{}\nstack trace:\n{}", text, trace);
	else
		logger::critical("{}", text);

	@autoreleasepool {
		NSCharacterSet *newlines = NSCharacterSet.newlineCharacterSet;
		NSString *body = [[NSString stringWithUTF8String:text.c_str()]
			stringByTrimmingCharactersInSet:newlines];
		NSRange nl = [body rangeOfString:@"\n"];

		NSAlert *alert = [NSAlert new];
		alert.alertStyle = NSAlertStyleCritical;
		if (!body) {
			alert.messageText = @"Unknown error";
		} else if (nl.location == NSNotFound) {
			alert.messageText = body;
		} else {
			alert.messageText = [body substringToIndex:nl.location];
			alert.informativeText = shorten([[body
				substringFromIndex:nl.location]
				stringByTrimmingCharactersInSet:newlines]);
		}

		[alert addButtonWithTitle:@"Close"];
		NSString *log = @(logger::path().c_str());
		if (log.length != 0)
			[alert addButtonWithTitle:@"Open Log"];
		[NSApp activateIgnoringOtherApps:YES];
		if ([alert runModal] == NSAlertSecondButtonReturn)
			[NSWorkspace.sharedWorkspace
				openURL:[NSURL fileURLWithPath:log]];
	}
}
