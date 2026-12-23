#ifndef DIALOG_H
#define DIALOG_H

#include <string>

#import <Cocoa/Cocoa.h>

#include "window.h"

/* File dialogs, shown as a sheet of the owner window. They return once the user
 * is done, UI events are processed meanwhile.
 */
namespace dialog {

window_t::paths_t open(NSWindow *owner, bool multiple,
	const window_t::filters_t& filters);
window_t::paths_t save(NSWindow *owner, const std::string& filename,
	const window_t::filters_t& filters);

} /* namespace dialog */

#endif /* DIALOG_H */
