#include "dialog.h"

#include <utility>
#include <vector>

#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

/* The file types of a filter spec, ";" separated "*.ext" patterns. Empty, which
 * allows any file, when the spec has a pattern without an extension.
 */
static NSArray<UTType *> *parse_spec(const std::string& spec)
{
	NSMutableArray<UTType *> *types = [NSMutableArray array];
	for (NSString *pattern in [@(spec.c_str())
			componentsSeparatedByString:@";"]) {
		NSString *ext = pattern.pathExtension;
		if (ext.length == 0 || [ext isEqualToString:@"*"])
			return @[];
		UTType *type = [UTType typeWithFilenameExtension:ext];
		if (type)
			[types addObject:type];
	}
	return types;
}

/* Popup with the filters, shown in the panel */
@interface BPFilterView : NSStackView
@end

@implementation BPFilterView {
	__weak NSSavePanel *_panel;
	NSMutableArray<NSArray<UTType *> *> *_types;
}

- (instancetype)initWithPanel:(NSSavePanel *)panel
	filters:(const window_t::filters_t&)filters
{
	self = [super initWithFrame:NSZeroRect];
	if (!self)
		return nil;

	_panel = panel;
	_types = [NSMutableArray array];
	NSPopUpButton *popup = [[NSPopUpButton alloc] initWithFrame:NSZeroRect
		pullsDown:NO];
	for (const auto& [name, spec] : filters) {
		/* unlike addItemWithTitle: keeps items of the same name */
		[popup.menu addItemWithTitle:@(name.c_str()) action:nil
			keyEquivalent:@""];
		[_types addObject:parse_spec(spec)];
	}
	popup.target = self;
	popup.action = @selector(select:);

	self.edgeInsets = NSEdgeInsetsMake(8, 20, 8, 20);
	[self addView:popup inGravity:NSStackViewGravityCenter];
	[self select:popup];
	return self;
}

- (void)select:(NSPopUpButton *)popup
{
	_panel.allowedContentTypes = _types[popup.indexOfSelectedItem];
}

@end

static window_t::paths_t show(NSSavePanel *panel, NSWindow *owner,
	const window_t::filters_t& filters)
{
	if (!filters.empty())
		panel.accessoryView = [[BPFilterView alloc] initWithPanel:panel
			filters:filters];

	[panel beginSheetModalForWindow:owner
		completionHandler:^(NSModalResponse response) {
			[NSApp stopModalWithCode:response];
		}];
	NSModalResponse response = [NSApp runModalForWindow:panel];
	if (response == NSModalResponseAbort) {
		[owner endSheet:panel];
		return std::unexpected(op_error_t{
			op_error_t::ABORTED, "the app shuts down" });
	}
	if (response != NSModalResponseOK)
		return std::unexpected(op_error_t{
			op_error_t::CANCELLED, "dismissed" });

	NSArray<NSURL *> *urls = [panel isKindOfClass:NSOpenPanel.class]
		? static_cast<NSOpenPanel *>(panel).URLs : @[ panel.URL ];
	std::vector<std::string> paths;
	for (NSURL *url in urls)
		paths.emplace_back(url.fileSystemRepresentation);
	return paths;
}

window_t::paths_t dialog::open(NSWindow *owner, bool multiple,
	const window_t::filters_t& filters)
{
	NSOpenPanel *panel = [NSOpenPanel openPanel];
	panel.canChooseFiles = YES;
	panel.canChooseDirectories = NO;
	panel.allowsMultipleSelection = multiple;
	panel.accessoryViewDisclosed = YES;
	return show(panel, owner, filters);
}

window_t::paths_t dialog::save(NSWindow *owner, const std::string& filename,
	const window_t::filters_t& filters)
{
	NSSavePanel *panel = [NSSavePanel savePanel];
	panel.canCreateDirectories = YES;
	panel.extensionHidden = NO;
	if (!filename.empty())
		panel.nameFieldStringValue = @(filename.c_str());
	return show(panel, owner, filters);
}
