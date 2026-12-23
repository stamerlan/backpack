#include "menu.h"

#import <Cocoa/Cocoa.h>

static NSMenu *add_menu(NSMenu *bar, NSString *title)
{
	NSMenuItem *item = [bar addItemWithTitle:title action:nil
		keyEquivalent:@""];
	item.submenu = [[NSMenu alloc] initWithTitle:title];
	return item.submenu;
}

static void add_item(NSMenu *menu, NSString *title, SEL action, NSString *key,
	NSEventModifierFlags modifiers = NSEventModifierFlagCommand)
{
	NSMenuItem *item = [menu addItemWithTitle:title action:action
		keyEquivalent:key];
	item.keyEquivalentModifierMask = modifiers;
}

static void add_separator(NSMenu *menu)
{
	[menu addItem:NSMenuItem.separatorItem];
}

void install_menu(void)
{
	NSMenu *bar = [NSMenu new];
	constexpr auto cmd = NSEventModifierFlagCommand;

	NSMenu *app = add_menu(bar, @"Backpack");
	add_item(app, @"About Backpack",
		@selector(orderFrontStandardAboutPanel:), @"");
	add_separator(app);
	add_item(app, @"Hide Backpack", @selector(hide:), @"h");
	add_item(app, @"Hide Others", @selector(hideOtherApplications:), @"h",
		cmd | NSEventModifierFlagOption);
	add_item(app, @"Show All", @selector(unhideAllApplications:), @"");
	add_separator(app);
	add_item(app, @"Quit Backpack", @selector(terminate:), @"q");

	NSMenu *edit = add_menu(bar, @"Edit");
	add_item(edit, @"Undo", @selector(undo:), @"z");
	add_item(edit, @"Redo", @selector(redo:), @"z",
		cmd | NSEventModifierFlagShift);
	add_separator(edit);
	add_item(edit, @"Cut", @selector(cut:), @"x");
	add_item(edit, @"Copy", @selector(copy:), @"c");
	add_item(edit, @"Paste", @selector(paste:), @"v");
	add_item(edit, @"Paste and Match Style", @selector(pasteAsPlainText:),
		@"v", cmd | NSEventModifierFlagOption
			| NSEventModifierFlagShift);
	add_item(edit, @"Select All", @selector(selectAll:), @"a");

	/* AppKit adds the full screen item itself */
	NSMenu *window = add_menu(bar, @"Window");
	add_item(window, @"Close", @selector(performClose:), @"w");
	add_item(window, @"Minimize", @selector(performMiniaturize:), @"m");
	add_item(window, @"Zoom", @selector(performZoom:), @"");
	add_separator(window);
	add_item(window, @"Bring All to Front", @selector(arrangeInFront:),
		@"");

	NSApp.mainMenu = bar;
	NSApp.windowsMenu = window;
}
